import { parseYaml, type App, type FrontMatterCache, type TFile } from "obsidian";
import { marked } from "marked";
import { WikiHttpError, WikiJsClient, type PageWrite, type WikiPage, type WikiSite } from "../api/wiki-client";
import { publicPagePath, resolveWikiLocale } from "../content/locale";
import { normalizeVersionCode } from "../documents/version-code";
import { guardPushVersion, normalizeSyncCoreMode, pathMapperFromV1Config, prepareV2PushContent, useV2SyncCore } from "./core-bridge";
import { listMappedMarkdownFiles, loadLivePathMapper, pushOneViaOrchestrator, shouldUseLiveOrchestrator } from "./live-v2-sync";
import type { MemoryBaseSnapshotStore } from "../storage/base-snapshot-store";
import { isMappingError } from "../types/mapping-v2";
import { isDropRequested, readPluginPublishState } from "../documents/publish-state";
import { extractRemoteVersionCode, extractRemoteIdentityMeta, embedVersionMetadata } from "../deletion";
import { publishBlockedReason, transformMarkdown } from "../content/markdown";
import {
  MAX_WIKI_PATH_LENGTH,
  readPublishState,
  readTags,
  sha256Bytes,
  truncate,
} from "../content/paths";
import { applyMappingDefaults } from "../mapping/vault";
import { MAX_ASSET_BYTES, type LinkContext, resolveMarkdownLink, resolveWikiLink } from "./links";
import { captureRemoteBaseline, errorPageRecord, pendingPageRecord, syncedPageRecord } from "../storage/records";
import {
  DEFAULT_MAPPING_CONFIG,
  migrateLegacyFrontmatter,
  type ResolvedSyncTarget,
  type WikiMappingConfig,
  type WikiNoteMeta,
} from "../types";
import type { AssetRecord, DocumentIdentity, PageRecord, SyncItemResult, SyncReport, WikiSyncSettings } from "../types";
import { buildSyncReport } from "../types";
import { excerptForClaim, type ClaimProposal } from "./claim";
import { hashLocalSyncContent } from "./content-hash";
import { planMessage } from "./executor";
import { baselineFromRecord, decideSync } from "./planner";
import { findRecordForNote, relocateRecord } from "./record-lookup";
import { hashRemoteSnapshot, remoteSnapshotFromPage, remoteSnapshotFromWrite } from "./remote-hash";
import { groupTargetsBySite, issueMessage, resolveSyncTargets } from "./resolve-targets";
import { preWriteBlockMessage, revalidateRemoteForWrite } from "./write-guard";
import { withPageWriteLock } from "./write-lock";
import { upsertUnifiedAfterPush, markUnifiedConflict } from "./unified-bridge";
import type { DocumentSyncState } from "./state";
import type { MemoryBaselineStore } from "./baseline";

marked.use({ gfm: true, breaks: false });

export interface SyncStore {
  records: Record<string, PageRecord>;
  assets: Record<string, AssetRecord>;
  persist(): Promise<void>;
  documentSyncStates?: Record<string, DocumentSyncState>;
  baselineStore?: MemoryBaselineStore;
  /** 0.9 unified Base store for SyncOrchestrator live path. */
  v2BaseStore?: MemoryBaseSnapshotStore;
}

export interface SyncFilesOptions {
  mappingConfig?: WikiMappingConfig;
  /** Fallback remote paths when frontmatter has no path, such as version manifest entries. */
  pathHints?: Record<string, string>;
  /** User-confirmed claim writes that may push after adopt/conflict, using the hash shown at confirm time. */
  claimWrites?: Record<string, { confirm: true; plannedRemoteHash?: string | null }>;
  /** When set, stop scheduling further writes after the first error. */
  failFast?: boolean;
  /** Approved review hashes that must still match immediately before PATCH. */
  publishSnapshot?: {
    hashes: Record<string, string>;
    rehash: (localPath: string) => Promise<string>;
  };
}

export async function syncFiles(
  app: App,
  settings: WikiSyncSettings,
  store: SyncStore,
  files: TFile[],
  options?: SyncFilesOptions,
): Promise<SyncReport> {
  const startedAt = Date.now();
  const config = options?.mappingConfig ?? applyMappingDefaults(DEFAULT_MAPPING_CONFIG, {
    siteId: settings.siteId,
    locale: settings.locale,
  });
  const items: SyncItemResult[] = [];

  // Default production path (0.9.0): SyncOrchestrator + PathMapper + unified Base/Conflict.
  if (shouldUseLiveOrchestrator(settings) && store.v2BaseStore) {
    const mapperLoad = await loadLivePathMapper(app, settings);
    if ("error" in mapperLoad) {
      items.push({ localPath: "", action: "error", message: `PathMapper: ${mapperLoad.error}` });
      return buildSyncReport(startedAt, 0, items);
    }
    const siteId = (settings.siteId || "current").trim() || "current";
    const client = new WikiJsClient(settings.baseUrl, settings.apiToken);
    const host = {
      app,
      settings,
      persist: () => store.persist(),
      v2BaseStore: store.v2BaseStore,
      assets: store.assets,
      records: store.records,
    };
    const candidates = files.length ? files : listMappedMarkdownFiles(app, mapperLoad.mapper, siteId);
    const mapped = candidates.filter((f) => !isMappingError(mapperLoad.mapper.resolveLocal(f.path, siteId)));
    for (const file of mapped) {
      items.push(
        await pushOneViaOrchestrator({
          host,
          file,
          mapper: mapperLoad.mapper,
          client,
          siteId,
        }),
      );
      if (options?.failFast && items[items.length - 1]?.action === "error") break;
    }
    const ignored = Math.max(0, candidates.length - mapped.length);
    return buildSyncReport(startedAt, ignored, items);
  }

  const notes: Array<{
    file: TFile;
    frontmatter: FrontMatterCache | undefined;
    meta: WikiNoteMeta;
  }> = [];
  for (const file of files) {
    const frontmatter = await readFrontmatter(app, file);
    const meta = migrateLegacyFrontmatter(frontmatter as Record<string, unknown> | undefined);
    notes.push({ file, frontmatter, meta });
  }

  const resolved = resolveSyncTargets(
    notes.map((note) => ({
      localPath: note.file.path,
      frontmatter: note.frontmatter as Record<string, unknown> | undefined,
      pathHint: options?.pathHints?.[note.file.path],
    })),
    config,
  );
  const fileByPath = new Map(notes.map((note) => [note.file.path, note] as const));
  const ignored = resolved.skippedCount;

  for (const target of resolved.blocked) {
    items.push(await recordBlockedTarget(store, target));
  }

  const client = new WikiJsClient(settings.baseUrl, settings.apiToken);
  const sites = new Map<string, WikiSite | Error>();
  for (const siteId of groupTargetsBySite(resolved.targets).keys()) {
    try {
      sites.set(siteId, await client.getSite(siteId.trim() || "current"));
    } catch (error) {
      sites.set(siteId, error instanceof Error ? error : new Error(String(error)));
    }
  }

  for (const target of resolved.targets) {
    const note = fileByPath.get(target.localPath);
    if (!note) continue;
    const loaded = sites.get(target.siteId);
    if (!loaded || loaded instanceof Error) {
      const message = loaded instanceof Error ? loaded.message : "无法解析目标站点";
      items.push(await recordBlockedTarget(store, {
        ...target,
        issue: "missing-site",
        message,
      }));
      continue;
    }
    items.push(await syncOne(app, client, settings, store, loaded, config, {
      file: note.file,
      frontmatter: note.frontmatter,
      meta: note.meta,
      target,
      occupiedPaths: files.map((item) => item.path),
      claimWrite: options?.claimWrites?.[note.file.path],
      publishSnapshot: options?.publishSnapshot,
    }));
    if (options?.failFast && items[items.length - 1]?.action === "error") break;
  }

  return buildSyncReport(startedAt, ignored, items);
}

async function recordBlockedTarget(store: SyncStore, target: ResolvedSyncTarget): Promise<SyncItemResult> {
  const message = target.message ?? (target.issue ? issueMessage(target.issue, { conflictWith: target.conflictWith, message: target.message }) : "未同步");
  const result: SyncItemResult = {
    localPath: target.localPath,
    wikiPath: target.remotePath || undefined,
    action: target.issue === "mapping-conflict" ? "conflict" : "error",
    message,
  };
  if (target.issue === "mapping-conflict") {
    store.records[target.localPath] = pendingPageRecord({
      previous: store.records[target.localPath],
      identity: target.identity,
      localPath: target.localPath,
      siteId: target.siteId,
      remotePath: target.remotePath,
      status: "conflict",
      message,
    });
  } else {
    store.records[target.localPath] = errorPageRecord({
      previous: store.records[target.localPath],
      identity: target.identity,
      localPath: target.localPath,
      siteId: target.siteId || "unknown",
      remotePath: target.remotePath,
      message,
    });
  }
  await store.persist();
  return result;
}

function withResolvedLocale(target: ResolvedSyncTarget, locale: string): ResolvedSyncTarget {
  const previous = target.identity;
  const autoKey = `${previous.documentId}/${previous.version}/${previous.locale}`;
  const identity: DocumentIdentity = {
    ...previous,
    locale,
    pageKey: previous.pageKey === autoKey ? `${previous.documentId}/${previous.version}/${locale}` : previous.pageKey,
  };
  return {
    ...target,
    locale,
    identity,
    documentId: identity.documentId,
    version: identity.version,
    pageKey: identity.pageKey,
  };
}

async function syncOne(
  app: App,
  client: WikiJsClient,
  settings: WikiSyncSettings,
  store: SyncStore,
  site: WikiSite,
  mappingConfig: WikiMappingConfig,
  job: {
    file: TFile;
    frontmatter: FrontMatterCache | undefined;
    meta: WikiNoteMeta;
    target: ResolvedSyncTarget;
    occupiedPaths: string[];
    claimWrite?: { confirm: true; plannedRemoteHash?: string | null };
    publishSnapshot?: {
      hashes: Record<string, string>;
      rehash: (localPath: string) => Promise<string>;
    };
  },
): Promise<SyncItemResult> {
  const { file, meta } = job;
  let target = job.target;
  let remappedFrom: string | undefined;
  try {
    const resolvedLocale = resolveWikiLocale(target.locale, site.locales);
    if (resolvedLocale.locale !== target.locale) {
      remappedFrom = resolvedLocale.remappedFrom ?? target.locale;
      target = withResolvedLocale(target, resolvedLocale.locale);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return recordBlockedTarget(store, {
      ...target,
      issue: "invalid-locale",
      message,
    });
  }
  const wikiPath = target.remotePath;
  const locale = target.locale;
  const siteId = site.id;
  const identity = target.identity;
  try {
    if (wikiPath.length > MAX_WIKI_PATH_LENGTH) {
      throw new Error("wikiPath 超过 255 个字符");
    }

    const source = await app.vault.read(file);
    const body = stripFrontmatter(source, app, file);
    const title = truncate(meta.title || file.basename, 255);
    const description = truncate(meta.description || "", 255);
    const tags = readTags(meta.tags);
    const publishState = readPublishState(meta.publishState, undefined, settings.publishState);
    const assetHashes = await hashReferencedAssets(app, file);
    const warnings: string[] = [];
    const contentHash = await hashLocalSyncContent({
      wikiPath,
      title,
      description,
      locale,
      publishState,
      tags: tags?.tags ?? null,
      body,
      assetHashes,
    });

    const found = findRecordForNote(store.records, {
      localPath: file.path,
      siteId,
      identity,
      remotePath: wikiPath,
      occupiedPaths: job.occupiedPaths,
    });
    const existing = found ? relocateRecord(store.records, found, file.path) : store.records[file.path];
    if (found?.migratedFrom) {
      warnings.push(`同步记录已从 ${found.migratedFrom} 迁移到 ${file.path}`);
      await store.persist();
    }
    const baseline = baselineFromRecord(existing, siteId);
    const remote = await loadRemotePage(client, siteId, existing, wikiPath, locale);
    const remoteSnapshot = remote ? remoteSnapshotFromPage(remote) : null;
    const remoteHash = remoteSnapshot ? await hashRemoteSnapshot(remoteSnapshot) : null;

    const cache = app.metadataCache.getFileCache(file);
    const fm = (cache?.frontmatter ?? {}) as Record<string, unknown>;
    const pluginPublish = readPluginPublishState(fm);
    if (pluginPublish.conflict) {
      return {
        localPath: file.path,
        wikiPath,
        action: "error",
        message: pluginPublish.message || "发布状态字段冲突",
      };
    }
    if (isDropRequested(pluginPublish.state)) {
      return {
        localPath: file.path,
        wikiPath,
        action: "skipped",
        message: "本地已标记 drop：请使用回收删除预览确认后删除远端页面（不会删除本地文件）",
      };
    }

    let plan = decideSync({
      identity,
      localPath: file.path,
      remotePath: wikiPath,
      localHash: contentHash,
      remoteHash,
      remoteExists: Boolean(remote),
      baseline,
      previousStatus: existing?.status,
    });

    if (remappedFrom) {
      warnings.push(`语言 ${remappedFrom} 未在站点启用，已改写成 ${locale}。网站只显示已启用的语言`);
    }
    if (tags?.rejected.length) {
      warnings.push(`已忽略不符合 Wiki.js 规则的标签：${tags.rejected.join("、")}`);
    }

    if (plan.action === "skip") {
      if (plan.reason === "legacy-baseline-capture" && existing && remote && remoteHash) {
        store.records[file.path] = captureRemoteBaseline({
          previous: existing,
          siteId,
          remotePath: remote.path || wikiPath,
          remotePageId: remote.id,
          remoteHash,
          capturedAt: Date.now(),
        });
        await store.persist();
      }
      return {
        localPath: file.path,
        wikiPath,
        action: "skipped",
        message: planMessage(plan, warnings),
      };
    }

    let action = plan.action;
    if (job.claimWrite?.confirm && (action === "remote-changed" || action === "conflict" || action === "adopt")) {
      action = remote ? "update" : "create";
      plan = { ...plan, action, reason: "claimed-local" };
      warnings.push("已确认以本地为准，将推送到 Wiki.js");
    }

    if (action === "remote-changed" || action === "conflict" || action === "adopt") {
      const message = planMessage(plan, warnings);
      store.records[file.path] = pendingPageRecord({
        previous: existing,
        identity,
        localPath: file.path,
        siteId,
        remotePath: wikiPath,
        remotePageId: remote?.id,
        observedRemoteHash: remoteHash ?? undefined,
        status: plan.action === "remote-changed" ? "remote-changed" : "conflict",
        message,
      });
      await store.persist();
      return {
        localPath: file.path,
        wikiPath,
        action: action === "adopt" ? "adopted" : action,
        message,
      };
    }

    if (plan.action === "error") {
      throw new Error(planMessage(plan, warnings) || "同步决策失败");
    }

    const linkCtx: LinkContext = {
      app,
      client,
      settings,
      store,
      siteId,
      locale,
      allowUpload: true,
    };
    const transformed = await transformMarkdown(
      body,
      (target, heading, embed) => resolveWikiLink(linkCtx, file, target, heading, embed),
      (href, embed) => resolveMarkdownLink(linkCtx, file, href, embed),
    );
    warnings.push(...transformed.warnings);
    const blocked = publishBlockedReason(transformed);
    if (blocked) throw new Error(blocked);

    let pageMarkdownContent = transformed.markdown;
    if (useV2SyncCore(settings)) {
      const sourceMarkdown = await app.vault.read(file);
      const v2mapper = pathMapperFromV1Config(mappingConfig, { baseUrl: settings.baseUrl })?.mapper;
      const prepared = prepareV2PushContent({
        markdown: sourceMarkdown,
        localPath: file.path,
        siteId,
        transformedBody: transformed.markdown,
        pathMapper: v2mapper,
        locale,
      });
      if (!prepared.ok) {
        return { localPath: file.path, wikiPath, action: "error", message: prepared.message };
      }
      pageMarkdownContent = prepared.content;
      warnings.push(...prepared.diagnostics);
    }

    const localVersionCode =
      normalizeVersionCode(meta.versionCode) ||
      normalizeVersionCode(meta.version) ||
      normalizeVersionCode(identity.version);
    const remoteIdentity = extractRemoteIdentityMeta(remote?.content);
    const remoteVersionCode = remoteIdentity.versionCode;
    if (remote) {
      const remoteScope =
        remoteIdentity.documentId || remoteIdentity.pageKey || remoteIdentity.locale
          ? {
              siteId,
              documentId: remoteIdentity.documentId || identity.documentId,
              pageKey: remoteIdentity.pageKey || identity.pageKey,
              locale: remoteIdentity.locale || locale,
            }
          : undefined;
      const gate = guardPushVersion({
        mode: normalizeSyncCoreMode(settings.syncCoreMode),
        localVersion: localVersionCode,
        remoteVersion: remoteVersionCode,
        remoteExists: true,
        scope: {
          siteId,
          documentId: identity.documentId,
          pageKey: identity.pageKey,
          locale,
        },
        remoteScope,
      });
      if (!gate.ok) {
        store.records[file.path] = pendingPageRecord({
          previous: existing,
          identity,
          localPath: file.path,
          siteId,
          remotePath: wikiPath,
          remotePageId: remote.id,
          observedRemoteHash: remoteHash ?? undefined,
          status: "error",
          message: gate.message,
        });
        await store.persist();
        return {
          localPath: file.path,
          wikiPath,
          action: "error",
          message: gate.message,
        };
      }
    } else if (localVersionCode) {
      const gate = guardPushVersion({
        mode: normalizeSyncCoreMode(settings.syncCoreMode),
        localVersion: localVersionCode,
        remoteVersion: null,
        remoteExists: false,
        scope: {
          siteId,
          documentId: identity.documentId,
          pageKey: identity.pageKey,
          locale,
        },
      });
      if (!gate.ok) {
        return {
          localPath: file.path,
          wikiPath,
          action: "error",
          message: gate.message,
        };
      }
    }

    const contentWithMeta = embedVersionMetadata(pageMarkdownContent, {
      documentId: identity.documentId,
      versionCode: localVersionCode || undefined,
      pageKey: identity.pageKey,
      locale,
    });
    const html = await marked.parse(contentWithMeta);
    const page: PageWrite = {
      path: wikiPath,
      title,
      editor: "markdown",
      content: contentWithMeta,
      render: typeof html === "string" ? html : String(html),
      description,
      locale,
      publishState,
    };
    if (tags) page.tags = tags.tags;

    if (job.publishSnapshot?.hashes[file.path]) {
      const expected = job.publishSnapshot.hashes[file.path];
      const current = await job.publishSnapshot.rehash(file.path);
      if (current !== expected) {
        throw new Error(`发布前校验失败：${file.path} 与审核批准哈希不一致，已阻止写入`);
      }
    }

    const lockId = remote?.id ?? `path:${wikiPath}:${locale}`;
    const writeResult = await withPageWriteLock(siteId, lockId, async () => {
      const check = await revalidateRemoteForWrite({
        action: plan.action === "update" ? "update" : "create",
        plannedRemoteHash: job.claimWrite?.plannedRemoteHash ?? remoteHash,
        loadRemote: () => loadRemotePage(client, siteId, existing, wikiPath, locale),
        hashRemote: hashLoadedPage,
      });
      if (!check.allow) return { blocked: check };
      const writeAction = plan.action === "update" ? "update" : "create";
      return { saved: await executeWrite(client, siteId, writeAction, check.page ?? remote, page, wikiPath, locale) };
    });
    if ("blocked" in writeResult && writeResult.blocked) {
      const check = writeResult.blocked;
      const message = [preWriteBlockMessage(check.reason), ...warnings].filter(Boolean).join("；");
      store.records[file.path] = pendingPageRecord({
        previous: existing,
        identity,
        localPath: file.path,
        siteId,
        remotePath: wikiPath,
        remotePageId: check.page?.id ?? remote?.id,
        observedRemoteHash: check.remoteHash ?? undefined,
        status: "conflict",
        message,
      });
      if (store.documentSyncStates) markUnifiedConflict(store.documentSyncStates, file.path, message);
      await store.persist();
      return { localPath: file.path, wikiPath, action: "conflict", message };
    }
    const saved = writeResult.saved;
    if (settings.queueServerRender) {
      try {
        await client.queueRender(siteId, saved.page.id);
      } catch (error) {
        if (!(error instanceof WikiHttpError) || error.status !== 503) {
          warnings.push(`服务器重新渲染未排队：${errorMessage(error)}`);
        }
      }
    }

    const writtenHash = await hashRemoteSnapshot(remoteSnapshotFromWrite(page, saved.page.path || wikiPath));
    store.records[file.path] = syncedPageRecord({
      previous: existing,
      identity,
      localPath: file.path,
      siteId,
      remotePath: saved.page.path || wikiPath,
      remotePageId: saved.page.id,
      localHash: contentHash,
      remoteHash: writtenHash,
      syncedAt: Date.now(),
    });
    // P1-01: establish Base from the exact markdown that was written, then persist unified state.
    if (store.documentSyncStates) {
      upsertUnifiedAfterPush({
        states: store.documentSyncStates,
        baselines: store.baselineStore,
        siteId,
        identity,
        localPath: file.path,
        remotePath: saved.page.path || wikiPath,
        remotePageId: saved.page.id,
        localHash: contentHash,
        remoteHash: writtenHash,
        baseContent: contentWithMeta,
      });
    }
    await store.persist();

    return {
      localPath: file.path,
      wikiPath: saved.page.path || wikiPath,
      action: saved.created ? "created" : "updated",
      message: [`网站地址 ${publicPagePath(saved.page.path || wikiPath, locale, site.locales)}`, planMessage(plan), ...warnings].filter(Boolean).join("；"),
    };
  } catch (error) {
    const message = errorMessage(error);
    const previous = store.records[file.path];
    store.records[file.path] = errorPageRecord({
      previous,
      identity,
      localPath: file.path,
      siteId,
      remotePath: wikiPath,
      message,
    });
    await store.persist();
    return { localPath: file.path, wikiPath, action: "error", message };
  }
}

async function hashLoadedPage(page: WikiPage): Promise<string | null> {
  const snapshot = remoteSnapshotFromPage(page);
  return snapshot ? hashRemoteSnapshot(snapshot) : null;
}


export async function inspectClaimTarget(
  app: App,
  settings: WikiSyncSettings,
  store: SyncStore,
  file: TFile,
  target: ResolvedSyncTarget,
  client: WikiJsClient,
  site: WikiSite,
): Promise<ClaimProposal> {
  const wikiPath = target.remotePath;
  const locale = target.locale;
  const siteId = site.id;
  const source = await app.vault.read(file);
  const body = stripFrontmatter(source, app, file);
  const frontmatter = await readFrontmatter(app, file);
  const meta = migrateLegacyFrontmatter(frontmatter as Record<string, unknown> | undefined);
  const title = truncate(meta.title || file.basename, 255);
  const description = truncate(meta.description || "", 255);
  const tags = readTags(meta.tags);
  const publishState = readPublishState(meta.publishState, undefined, settings.publishState);
  const assetHashes = await hashReferencedAssets(app, file);
  const localHash = await hashLocalSyncContent({
    wikiPath,
    title,
    description,
    locale,
    publishState,
    tags: tags?.tags ?? null,
    body,
    assetHashes,
  });
  const found = findRecordForNote(store.records, {
    localPath: file.path,
    siteId,
    identity: target.identity,
    remotePath: wikiPath,
  });
  const previous = found ? found.record : store.records[file.path];
  const remote = await loadRemotePage(client, siteId, previous, wikiPath, locale);
  const remoteHash = remote ? await hashLoadedPage(remote) : null;
  const proposal: ClaimProposal = {
    localPath: file.path,
    siteId,
    remotePath: remote?.path || wikiPath,
    locale: remote?.locale || locale,
    localHash,
    identity: target.identity,
    previous,
  };
  if (remote?.id) proposal.remotePageId = remote.id;
  if (remoteHash) proposal.remoteHash = remoteHash;
  if (remote?.title) proposal.remoteTitle = remote.title;
  if (remote && typeof remote.content === "string") {
    proposal.remoteContent = remote.content;
  }
  proposal.localExcerpt = excerptForClaim(body);
  proposal.remoteExcerpt = excerptForClaim(proposal.remoteContent);
  return proposal;
}

async function loadRemotePage(
  client: WikiJsClient,
  siteId: string,
  existing: PageRecord | undefined,
  wikiPath: string,
  locale: string,
): Promise<WikiPage | null> {
  const storedId = existing?.siteId === siteId ? existing.remotePageId : undefined;
  if (storedId) {
    try {
      return await client.getPage(siteId, storedId, { locale, path: wikiPath });
    } catch (error) {
      if (!(error instanceof WikiHttpError) || error.status !== 404) throw error;
    }
  }

  const found = await client.findPage(siteId, wikiPath, locale);
  if (!found) return null;
  try {
    return await client.getPage(siteId, found.id, { locale, path: wikiPath });
  } catch (error) {
    if (error instanceof WikiHttpError && error.status === 404) return found;
    throw error;
  }
}

async function executeWrite(
  client: WikiJsClient,
  siteId: string,
  action: "create" | "update",
  remote: WikiPage | null,
  page: PageWrite,
  wikiPath: string,
  locale: string,
): Promise<{ page: WikiPage; created: boolean }> {
  if (action === "update") {
    const pageId = remote?.id;
    if (!pageId) throw new Error("没有可更新的远端页面，已取消写入");
    return { page: await client.updatePage(siteId, pageId, page), created: false };
  }

  try {
    return { page: await client.createPage(siteId, page), created: true };
  } catch (error) {
    if (!(error instanceof WikiHttpError) || (error.status !== 409 && error.status !== 400)) throw error;
    const again = await client.findPage(siteId, wikiPath, locale);
    if (again) {
      throw new Error("Wiki.js 上已有此路径的页面，且没有可靠同步基线，未覆盖");
    }
    throw error;
  }
}

async function hashReferencedAssets(app: App, source: TFile): Promise<Record<string, string>> {
  const hashes: Record<string, string> = {};
  const cache = app.metadataCache.getFileCache(source);
  const links = [...(cache?.embeds ?? []), ...(cache?.links ?? [])];
  for (const link of links) {
    const dest = app.metadataCache.getFirstLinkpathDest(link.link.split("#")[0], source.path);
    if (!dest || dest.extension === "md" || dest.stat.size > MAX_ASSET_BYTES) continue;
    if (hashes[dest.path]) continue;
    hashes[dest.path] = await sha256Bytes(await app.vault.readBinary(dest));
  }
  return hashes;
}

function stripFrontmatter(source: string, app: App, file: TFile): string {
  const position = app.metadataCache.getFileCache(file)?.frontmatterPosition;
  if (position) return source.slice(position.end.offset).replace(/^\r?\n/, "");
  return source.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "");
}

async function readFrontmatter(app: App, file: TFile): Promise<FrontMatterCache | undefined> {
  const cached = app.metadataCache.getFileCache(file)?.frontmatter;
  if (cached) return cached;
  const source = await app.vault.read(file);
  const match = source.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) return undefined;
  try {
    const parsed = parseYaml(match[1]);
    if (parsed && typeof parsed === "object") return parsed as FrontMatterCache;
  } catch {
    return undefined;
  }
  return undefined;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
