import { PageCatalogApi, type PageCatalogScan } from "../api/page-catalog";
import type { WikiHttpClient } from "../api/http-client";
import type { WikiPage } from "../api/api-types";
import type { PageRecord } from "../types/stored";
import type { PullPlan, PullPlanItem, PullRecord, PullReport, PullRequest, PullResolution } from "../types/pull";
import { hashPullLocal, hashPullRemote } from "./hash";
import { decidePull, isSafeDefaultSelection, remoteMissingItem } from "./planner";
import { executePullItem } from "./executor";
import type { DocumentSyncState } from "../sync/state";
import type { MemoryBaselineStore } from "../sync/baseline";
import { findPullRecord, pendingPullRecord, upsertPullRecord } from "./records";
import { buildPullReport } from "./report";
import { normalizeLocalPathKey, resolvePullPath, UnsafePullPathError } from "./resolver";
import { beginPullRange, pullRangeKey, TaskController, type PullProgressHandler } from "./task";
import type { PullVault } from "./vault";

export interface BuildPullPlanContext {
  client: {
    http: WikiHttpClient;
    getPage(siteId: string, pageId: string, options?: { locale?: string; path?: string }): Promise<WikiPage>;
  };
  vault: PullVault;
  pullRecords: Record<string, PullRecord>;
  pushRecords?: Record<string, PageRecord>;
  request: PullRequest;
  signal?: AbortSignal;
  onProgress?: PullProgressHandler;
  concurrency?: number;
  /** Populated with pageId -> source for later execution. */
  contents?: Map<string, string>;
}

export interface BuiltPullPlan {
  plan: PullPlan;
  contents: Map<string, string>;
  scanComplete: boolean;
}

const contentKey = (locale: string, pageId: string) => `${locale}::${pageId}`;

export async function buildPullPlan(ctx: BuildPullPlanContext): Promise<BuiltPullPlan> {
  const { request } = ctx;
  if (!request.localRoot.trim()) {
    throw new UnsafePullPathError("必须指定本地根目录，不能写入库根目录");
  }
  const locales = request.locales.length > 0 ? request.locales : [];
  if (locales.length === 0) throw new Error("请至少选择一种语言");
  if (request.localeLayout === "single" && locales.length !== 1) {
    throw new Error("single 语言策略只允许选择一种 Locale");
  }

  const catalog = new PageCatalogApi(ctx.client.http);
  const contents = ctx.contents ?? new Map<string, string>();
  const issues: string[] = [];
  const items: PullPlanItem[] = [];
  const seen = new Set<string>();
  let complete = true;

  for (const locale of locales) {
    ctx.onProgress?.({ phase: "scan", message: `正在扫描 ${locale} / ${request.remoteRoot || "/"}` });
    const scan = await catalog.scan(request.siteId, locale, request.remoteRoot, { signal: ctx.signal });
    if (!scan.complete) complete = false;
    issues.push(...scan.issues.map((issue) => `${locale}: ${issue.message}`));
    const fetched = await fetchContents(ctx, scan, contents);
    issues.push(...fetched.issues);
    if (!fetched.complete) complete = false;

    for (const entry of scan.entries) {
      try {
        const resolved = resolvePullPath({
          remotePath: entry.path,
          remoteRoot: request.remoteRoot,
          localRoot: request.localRoot,
          locale: entry.locale,
          localeLayout: request.localeLayout,
        });
        const source = contents.get(contentKey(entry.locale, entry.pageId));
        const remoteReadable = typeof source === "string";
        const remoteHash = remoteReadable
          ? await hashPullRemote({ path: entry.path, locale: entry.locale, title: entry.title, content: source })
          : undefined;
        const localExists = await ctx.vault.exists(resolved.localPath);
        let localHash: string | undefined;
        let localReadable: boolean | undefined;
        if (localExists) {
          try {
            localHash = await hashPullLocal(await ctx.vault.read(resolved.localPath));
            localReadable = true;
          } catch {
            localReadable = false;
          }
        }
        const item = decidePull({
          siteId: request.siteId,
          remotePageId: entry.pageId,
          remotePath: entry.path,
          locale: entry.locale,
          remoteTitle: entry.title,
          remoteHash,
          remoteReadable,
          localPath: resolved.localPath,
          localExists,
          localHash,
          localReadable,
          record: findPullRecord(ctx.pullRecords, {
            siteId: request.siteId,
            remotePageId: entry.pageId,
            locale: entry.locale,
            localPath: resolved.localPath,
          }),
          pushRecord: pushRecordFor(ctx.pushRecords, resolved.localPath),
          assetLinkCount: 0,
        });
        item.plannedLocalExists = localExists;
        item.plannedLocalHash = localHash;
        item.selected = isSafeDefaultSelection(item.action);
        items.push(item);
        seen.add(`${entry.locale}::${entry.pageId}`);
      } catch (error) {
        items.push({
          siteId: request.siteId,
          remotePageId: entry.pageId,
          remotePath: entry.path,
          locale: entry.locale,
          localPath: "",
          action: "error",
          localStatus: "missing",
          remoteStatus: "unreadable",
          strategy: "needs-review",
          reason: error instanceof Error ? error.message : String(error),
          selected: false,
          plannedLocalExists: false,
        });
      }
    }
  }

  const inferDeletion = complete && issues.every((issue) => !/不完整|权限|取消|失败|上限/.test(issue));
  for (const record of Object.values(ctx.pullRecords)) {
    if (record.siteId !== request.siteId) continue;
    if (!locales.includes(record.locale)) continue;
    if (seen.has(`${record.locale}::${record.remotePageId}`)) continue;
    const inScope = isUnderRoot(request.remoteRoot, record.remotePath);
    items.push(remoteMissingItem({ record, inScope, scanComplete: inferDeletion && canInferFromIssues(complete, issues) }));
  }

  markLocalPathCollisions(items);

  const plan: PullPlan = {
    builtAt: Date.now(),
    siteId: request.siteId,
    locales,
    remoteRoot: request.remoteRoot,
    localRoot: request.localRoot,
    localeLayout: request.localeLayout,
    mode: request.mode,
    complete,
    items,
    issues,
  };
  return { plan, contents, scanComplete: complete };
}

/**
 * After the full plan is built, any final localPath shared by more than one
 * remote page is blocked for every colliding entry. No implicit first-wins.
 */
export function markLocalPathCollisions(items: PullPlanItem[]): void {
  const groups = new Map<string, PullPlanItem[]>();
  for (const item of items) {
    if (!item.localPath) continue;
    if (item.action === "remote-missing" || item.action === "unknown") continue;
    const key = normalizeLocalPathKey(item.localPath);
    const list = groups.get(key) ?? [];
    list.push(item);
    groups.set(key, list);
  }
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const paths = [...new Set(group.map((item) => `${item.locale}:${item.remotePath}`))].join(", ");
    for (const item of group) {
      item.action = "error";
      item.strategy = "needs-review";
      item.reason = "local-path-collision";
      item.selected = false;
      item.message = `冲突路径来自：${paths}`;
    }
  }
}

export interface ExecutePullPlanInput {
  plan: PullPlan;
  contents: Map<string, string>;
  vault: PullVault;
  pullRecords: Record<string, PullRecord>;
  resolutions?: Record<string, { resolution: PullResolution; confirmOverwriteLocal?: boolean }>;
  signal?: AbortSignal;
  onProgress?: PullProgressHandler;
  at?: Date;
  /**
   * When provided, each selected write re-fetches the remote page and compares
   * identity + content hash to the preview snapshot before writing.
   */
  client?: {
    getPage(siteId: string, pageId: string, options?: { locale?: string; path?: string }): Promise<WikiPage>;
  };
  /** P1-02: shared unified sync states updated on successful local writes. */
  documentSyncStates?: Record<string, DocumentSyncState>;
  /** P1-02: Base snapshot store updated on successful local writes. */
  baselineStore?: MemoryBaselineStore;
}

export async function executePullPlan(input: ExecutePullPlanInput): Promise<PullReport> {
  const startedAt = Date.now();
  const selected = input.plan.items.filter((item) => item.selected || Boolean(input.resolutions?.[itemKey(item)]));
  const results = [];
  let index = 0;
  for (const item of selected) {
    if (input.signal?.aborted) break;
    input.onProgress?.({ phase: "write", total: selected.length, completed: index, message: item.localPath || item.remotePath });

    if (item.action === "error" && item.reason === "local-path-collision") {
      results.push({
        localPath: item.localPath,
        remotePath: item.remotePath,
        action: "error" as const,
        message: "多个远端页面映射到同一本地路径，已阻止写入。请调整映射后重新扫描。",
      });
      index += 1;
      continue;
    }

    const needsContent =
      item.action === "create-local" ||
      item.action === "update-local" ||
      ((item.action === "conflict" || item.action === "adopt-conflict") &&
        (input.resolutions?.[itemKey(item)]?.resolution === "overwrite-local" ||
          input.resolutions?.[itemKey(item)]?.resolution === "save-remote-copy"));

    let source = input.contents.get(contentKey(item.locale, item.remotePageId)) ?? "";
    if (needsContent && input.client) {
      const remoteCheck = await revalidateRemoteContent(input, item);
      if (remoteCheck.error) {
        results.push(remoteCheck.error);
        index += 1;
        continue;
      }
      source = remoteCheck.content!;
      input.contents.set(contentKey(item.locale, item.remotePageId), source);
    } else if (needsContent && !source && item.action !== "error") {
      results.push({
        localPath: item.localPath,
        remotePath: item.remotePath,
        action: "error" as const,
        message: "找不到预览时缓存的远端正文，请重新扫描并预览。",
      });
      index += 1;
      continue;
    }

    const resolution = input.resolutions?.[itemKey(item)];
    results.push(await executePullItem({
      item,
      remoteContent: source,
      vault: input.vault,
      records: input.pullRecords,
      resolution: resolution?.resolution,
      confirmOverwriteLocal: resolution?.confirmOverwriteLocal,
      at: input.at,
      documentSyncStates: input.documentSyncStates,
      baselineStore: input.baselineStore,
    }));
    index += 1;
  }
  input.onProgress?.({ phase: input.signal?.aborted ? "cancelled" : "done", total: selected.length, completed: results.length });
  return buildPullReport(startedAt, !input.plan.complete || Boolean(input.signal?.aborted), results);
}

async function revalidateRemoteContent(
  input: ExecutePullPlanInput,
  item: PullPlanItem,
): Promise<{ content?: string; error?: { localPath: string; remotePath?: string; action: "error"; message: string } }> {
  const client = input.client!;
  const previous = findPullRecord(input.pullRecords, {
    siteId: item.siteId,
    remotePageId: item.remotePageId,
    locale: item.locale,
    localPath: item.localPath,
  });
  try {
    const page = await client.getPage(item.siteId, item.remotePageId, { locale: item.locale, path: item.remotePath });
    const pageId = String(page.id ?? "");
    const pagePath = String(page.path ?? "").replace(/^\/+/, "");
    const pageLocale = String(page.locale ?? item.locale);
    if (pageId && pageId !== item.remotePageId) {
      return staleRemote(input, item, previous, "预览后远端页面 ID 已变化，已阻止写入。请重新扫描并预览。");
    }
    if (pagePath && pagePath !== item.remotePath.replace(/^\/+/, "")) {
      return staleRemote(input, item, previous, "预览后远端页面路径已变化，已阻止写入。请重新扫描并预览。");
    }
    if (page.locale && pageLocale !== item.locale) {
      return staleRemote(input, item, previous, "预览后远端页面语言已变化，已阻止写入。请重新扫描并预览。");
    }
    if (typeof page.content !== "string") {
      return staleRemote(input, item, previous, "重新获取远端页面时没有 content，已阻止写入。请重新扫描并预览。");
    }
    const remoteHash = await hashPullRemote({
      path: item.remotePath,
      locale: item.locale,
      title: item.remoteTitle ?? page.title,
      content: page.content,
    });
    if (item.remoteHash && remoteHash !== item.remoteHash) {
      return staleRemote(input, item, previous, "预览后远端页面内容已变化，已阻止写入。请重新扫描并预览。");
    }
    return { content: page.content };
  } catch (error) {
    const message = `重新校验远端页面失败：${error instanceof Error ? error.message : String(error)}`;
    return staleRemote(input, item, previous, message);
  }
}

function staleRemote(
  input: ExecutePullPlanInput,
  item: PullPlanItem,
  previous: PullRecord | undefined,
  message: string,
) {
  upsertPullRecord(input.pullRecords, pendingPullRecord({
    previous,
    siteId: item.siteId,
    remotePageId: item.remotePageId,
    remotePath: item.remotePath,
    locale: item.locale,
    localPath: item.localPath,
    status: "error",
    observedRemoteHash: item.remoteHash,
    message,
  }));
  return {
    error: {
      localPath: item.localPath,
      remotePath: item.remotePath,
      action: "error" as const,
      message,
    },
  };
}

export async function runPull(ctx: BuildPullPlanContext & { resolutions?: ExecutePullPlanInput["resolutions"] }): Promise<{ plan: PullPlan; report: PullReport }> {
  const key = pullRangeKey(ctx.request.siteId, ctx.request.remoteRoot, ctx.request.locales);
  const stop = beginPullRange(key);
  try {
    const built = await buildPullPlan(ctx);
    const report = await executePullPlan({
      plan: built.plan,
      contents: built.contents,
      vault: ctx.vault,
      pullRecords: ctx.pullRecords,
      resolutions: ctx.resolutions,
      signal: ctx.signal,
      onProgress: ctx.onProgress,
      client: ctx.client,
    });
    return { plan: built.plan, report };
  } finally {
    stop();
  }
}

export function itemKey(item: Pick<PullPlanItem, "locale" | "remotePageId" | "localPath">): string {
  return `${item.locale}::${item.remotePageId}::${item.localPath}`;
}

async function fetchContents(
  ctx: BuildPullPlanContext,
  scan: PageCatalogScan,
  contents: Map<string, string>,
): Promise<{ complete: boolean; issues: string[] }> {
  const issues: string[] = [];
  let complete = true;
  const queue = [...scan.entries];
  const workers = Math.max(1, Math.min(ctx.concurrency ?? 3, 8));
  const runWorker = async () => {
    while (queue.length > 0) {
      if (ctx.signal?.aborted) {
        complete = false;
        issues.push("读取页面时任务已取消");
        return;
      }
      const entry = queue.shift();
      if (!entry) return;
      ctx.onProgress?.({ phase: "read", message: entry.path, total: scan.entries.length, completed: contents.size });
      try {
        const page = await ctx.client.getPage(ctx.request.siteId, entry.pageId, { locale: entry.locale, path: entry.path });
        if (typeof page.content === "string") {
          contents.set(contentKey(entry.locale, entry.pageId), page.content);
        } else {
          complete = false;
          issues.push(`${entry.path}: 页面响应没有 content，无法作为源码拉取`);
        }
      } catch (error) {
        complete = false;
        issues.push(`${entry.path}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  };
  await Promise.all(Array.from({ length: workers }, () => runWorker()));
  return { complete, issues };
}

function pushRecordFor(records: Record<string, PageRecord> | undefined, localPath: string): PageRecord | undefined {
  if (!records) return undefined;
  const key = normalizeLocalPathKey(localPath);
  return records[localPath] ?? Object.values(records).find((record) => normalizeLocalPathKey(record.localPath) === key);
}

function isUnderRoot(root: string, path: string): boolean {
  const remoteRoot = root.replace(/\\/g, "/").replace(/^\/+/, "").replace(/\/+$/, "");
  const remotePath = path.replace(/\\/g, "/").replace(/^\/+/, "").replace(/\/+$/, "");
  if (!remoteRoot) return true;
  return remotePath === remoteRoot || remotePath.startsWith(`${remoteRoot}/`);
}

function canInferFromIssues(complete: boolean, issues: string[]): boolean {
  return complete && issues.length === 0;
}

export { TaskController, beginPullRange, pullRangeKey };
