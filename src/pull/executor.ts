import type { PullItemResult, PullPlanItem, PullRecord, PullResolution } from "../types/pull";
import { hashPullLocal } from "./hash";
import { mergePulledMarkdown, PullFrontmatterError } from "./markdown";
import { findPullRecord, pendingPullRecord, pulledRecord, upsertPullRecord } from "./records";
import { remoteCopyPath, uniquePath, type PullVault } from "./vault";
import { parse as parseYaml } from "yaml";
import { normalizeVersionCode } from "../documents/version-code";
import { guardPullVersion, normalizeSyncCoreMode } from "../sync/core-bridge";
import { extractRemoteVersionCode, extractRemoteIdentityMeta } from "../deletion";
import { upsertUnifiedAfterPull } from "../sync/unified-bridge";
import type { DocumentSyncState } from "../sync/state";
import type { MemoryBaselineStore } from "../sync/baseline";
import { migrateLegacyFrontmatter } from "../types/identity";

export interface ExecutePullItemInput {
  item: PullPlanItem;
  remoteContent: string;
  vault: PullVault;
  records: Record<string, PullRecord>;
  resolution?: PullResolution;
  confirmOverwriteLocal?: boolean;
  at?: Date;
  /** P1-02: unified sync state map shared with push. */
  documentSyncStates?: Record<string, DocumentSyncState>;
  /** P1-02: Base snapshot store. */
  baselineStore?: MemoryBaselineStore;
  syncCoreMode?: "v2" | "legacy";
}

export async function executePullItem(input: ExecutePullItemInput): Promise<PullItemResult> {
  const { item, vault, records } = input;
  const previous = findPullRecord(records, {
    siteId: item.siteId,
    remotePageId: item.remotePageId,
    locale: item.locale,
    localPath: item.localPath,
  });

  if (item.action === "skip" || item.action === "unknown") {
    return { localPath: item.localPath, remotePath: item.remotePath, action: "skipped", message: item.reason };
  }
  if (item.action === "keep-local") {
    upsertPullRecord(records, pendingPullRecord({
      previous,
      siteId: item.siteId,
      remotePageId: item.remotePageId,
      remotePath: item.remotePath,
      locale: item.locale,
      localPath: item.localPath,
      status: "local-changed",
      observedRemoteHash: item.remoteHash,
      message: "本地有未推送修改，未用远端覆盖",
    }));
    return { localPath: item.localPath, remotePath: item.remotePath, action: "kept", message: "已保留本地修改，未覆盖" };
  }
  if (item.action === "remote-missing") {
    upsertPullRecord(records, pendingPullRecord({
      previous,
      siteId: item.siteId,
      remotePageId: item.remotePageId,
      remotePath: item.remotePath,
      locale: item.locale,
      localPath: item.localPath,
      status: "remote-missing",
      message: "完整扫描中未找到该远端页面，未删除本地文件",
    }));
    return { localPath: item.localPath, remotePath: item.remotePath, action: "remote-missing", message: "远端页面缺失，本地文件已保留" };
  }
  if (item.action === "error") {
    return { localPath: item.localPath, remotePath: item.remotePath, action: "error", message: reasonMessage(item.reason) };
  }

  const resolution = input.resolution ?? defaultResolution(item.action);
  if (item.action === "conflict" || item.action === "adopt-conflict") {
    if (resolution === "defer" || resolution === "keep-local") {
      upsertPullRecord(records, pendingPullRecord({
        previous,
        siteId: item.siteId,
        remotePageId: item.remotePageId,
        remotePath: item.remotePath,
        locale: item.locale,
        localPath: item.localPath,
        status: "conflict",
        observedRemoteHash: item.remoteHash,
        message: "冲突尚未处理",
      }));
      return { localPath: item.localPath, remotePath: item.remotePath, action: resolution === "keep-local" ? "kept" : "conflict", message: resolution === "keep-local" ? "已保留本地" : "已暂不处理，保持冲突" };
    }
    if (resolution === "save-remote-copy") {
      return writeRemoteCopy(input, previous);
    }
    if (resolution === "overwrite-local") {
      if (!input.confirmOverwriteLocal) {
        return { localPath: item.localPath, remotePath: item.remotePath, action: "error", message: "用远端覆盖本地需要二次确认" };
      }
      const stale = await assertLocalStillMatchesPlan(input);
      if (stale) return stale;
      return writeLocal(input, previous, "updated");
    }
  }

  if (item.action === "create-local" || item.action === "update-local") {
    const stale = await assertLocalStillMatchesPlan(input);
    if (stale) return stale;
    const existed = await vault.exists(item.localPath);
    return writeLocal(input, previous, existed ? "updated" : "created");
  }

  return { localPath: item.localPath, remotePath: item.remotePath, action: "skipped", message: item.reason };
}

/**
 * Re-check local existence/hash against the plan snapshot. Never silent-overwrite
 * changes made after preview; require a fresh scan instead.
 */
export async function assertLocalStillMatchesPlan(input: ExecutePullItemInput): Promise<PullItemResult | null> {
  const { item, vault, records } = input;
  const previous = findPullRecord(records, {
    siteId: item.siteId,
    remotePageId: item.remotePageId,
    locale: item.locale,
    localPath: item.localPath,
  });
  const plannedExists = item.plannedLocalExists ?? item.localStatus !== "missing";
  const exists = await vault.exists(item.localPath);

  if (item.action === "create-local") {
    if (exists) {
      const message = "预览后本地已出现目标文件，已阻止写入。请重新扫描并预览。";
      upsertPullRecord(records, pendingPullRecord({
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
      return { localPath: item.localPath, remotePath: item.remotePath, action: "error", message };
    }
    return null;
  }

  // update-local and overwrite-local expect the planned file state to be unchanged.
  if (!plannedExists && exists) {
    const message = "预览后本地文件状态已变化（计划中不存在），已阻止写入。请重新扫描并预览。";
    upsertPullRecord(records, pendingPullRecord({
      previous,
      siteId: item.siteId,
      remotePageId: item.remotePageId,
      remotePath: item.remotePath,
      locale: item.locale,
      localPath: item.localPath,
      status: "conflict",
      observedRemoteHash: item.remoteHash,
      message,
    }));
    return { localPath: item.localPath, remotePath: item.remotePath, action: "error", message };
  }
  if (plannedExists && !exists) {
    const message = "预览后本地目标文件已消失，已阻止写入。请重新扫描并预览。";
    upsertPullRecord(records, pendingPullRecord({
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
    return { localPath: item.localPath, remotePath: item.remotePath, action: "error", message };
  }
  if (plannedExists && exists) {
    let currentHash: string;
    try {
      currentHash = await hashPullLocal(await vault.read(item.localPath));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { localPath: item.localPath, remotePath: item.remotePath, action: "error", message: `本地文件无法读取：${message}` };
    }
    if (item.plannedLocalHash && currentHash !== item.plannedLocalHash) {
      const message = "预览后本地文件内容已变化，已阻止覆盖。请重新扫描并预览。";
      upsertPullRecord(records, pendingPullRecord({
        previous,
        siteId: item.siteId,
        remotePageId: item.remotePageId,
        remotePath: item.remotePath,
        locale: item.locale,
        localPath: item.localPath,
        status: "conflict",
        observedRemoteHash: item.remoteHash,
        message,
      }));
      return { localPath: item.localPath, remotePath: item.remotePath, action: "error", message };
    }
  }
  return null;
}

async function writeLocal(input: ExecutePullItemInput, previous: PullRecord | undefined, action: "created" | "updated"): Promise<PullItemResult> {
  const { item, vault, records } = input;
  try {
    const existing = (await vault.exists(item.localPath)) ? await vault.read(item.localPath) : undefined;
    if (existing) {
      // Prefer parsing YAML frontmatter from existing markdown via simple extract
      const fmMatch = /^---\r?\n([\s\S]*?)\r?\n---/.exec(existing);
      let fm: Record<string, unknown> = {};
      if (fmMatch) {
        try {
          const parsed = parseYaml(fmMatch[1]);
          if (parsed && typeof parsed === "object") fm = parsed as Record<string, unknown>;
        } catch { /* ignore */ }
      }
      const meta = migrateLegacyFrontmatter(fm);
      const localVersion = normalizeVersionCode(meta.versionCode) || normalizeVersionCode(meta.version);
      const remoteVersion = extractRemoteVersionCode(input.remoteContent);
      const documentId = meta.documentId || (`path:` + item.remotePath);
      const pageKey = meta.pageKey || (documentId + "/" + (localVersion || "1.0.0") + "/" + item.locale);
      // P1-03: always evaluate the gate for existing local files (including missing versions).
      const remoteIdentity = extractRemoteIdentityMeta(input.remoteContent);
      const remoteScope =
        remoteIdentity.documentId || remoteIdentity.pageKey || remoteIdentity.locale
          ? {
              siteId: item.siteId,
              documentId: remoteIdentity.documentId || documentId,
              pageKey: remoteIdentity.pageKey || pageKey,
              locale: remoteIdentity.locale || item.locale,
            }
          : undefined;
      const gate = guardPullVersion({
        mode: normalizeSyncCoreMode(input.syncCoreMode),
        localVersion,
        remoteVersion: remoteIdentity.versionCode ?? remoteVersion,
        localFileExists: true,
        scope: {
          siteId: item.siteId,
          documentId,
          pageKey,
          locale: item.locale,
        },
        remoteScope,
      });
      if (!gate.ok) {
        upsertPullRecord(records, pendingPullRecord({
          previous,
          siteId: item.siteId,
          remotePageId: item.remotePageId,
          remotePath: item.remotePath,
          locale: item.locale,
          localPath: item.localPath,
          status: "conflict",
          observedRemoteHash: item.remoteHash,
          message: gate.message,
        }));
        return { localPath: item.localPath, remotePath: item.remotePath, action: "error", message: gate.message };
      }
    }
    const merged = mergePulledMarkdown({
      remoteContent: input.remoteContent,
      existingMarkdown: existing,
      remotePath: item.remotePath,
      locale: item.locale,
      remotePageId: item.remotePageId,
      siteId: item.siteId,
      title: item.remoteTitle,
    });
    await vault.write(item.localPath, merged.markdown);
    const localHash = await hashPullLocal(merged.markdown);
    // P1-02: persist unified state + Base from the content actually written locally.
    if (input.documentSyncStates) {
      const remoteIdentity = extractRemoteIdentityMeta(input.remoteContent);
      upsertUnifiedAfterPull({
        states: input.documentSyncStates,
        baselines: input.baselineStore,
        siteId: item.siteId,
        remotePageId: item.remotePageId,
        remotePath: item.remotePath,
        locale: item.locale,
        localPath: item.localPath,
        localHash,
        remoteHash: item.remoteHash ?? "",
        baseContent: merged.markdown,
        documentId: remoteIdentity.documentId,
        versionCode: remoteIdentity.versionCode ?? undefined,
        pageKey: remoteIdentity.pageKey,
      });
    }
    upsertPullRecord(records, pulledRecord({
      previous,
      siteId: item.siteId,
      remotePageId: item.remotePageId,
      remotePath: item.remotePath,
      locale: item.locale,
      localPath: item.localPath,
      remoteHash: item.remoteHash ?? "",
      localHash,
      at: (input.at ?? new Date()).getTime(),
    }));
    return {
      localPath: item.localPath,
      remotePath: item.remotePath,
      action,
      message: `${action === "created" ? "已新建" : "已更新"} ${item.localPath}${merged.assetLinkCount ? `，保留 ${merged.assetLinkCount} 个外链附件` : ""}`,
    };
  } catch (error) {
    const message = error instanceof PullFrontmatterError ? error.message : (error instanceof Error ? error.message : String(error));
    upsertPullRecord(records, pendingPullRecord({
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
    return { localPath: item.localPath, remotePath: item.remotePath, action: "error", message };
  }
}

async function writeRemoteCopy(input: ExecutePullItemInput, previous: PullRecord | undefined): Promise<PullItemResult> {
  const { item, vault, records } = input;
  const desired = remoteCopyPath(item.localPath, input.at ?? new Date());
  const dest = await uniquePath(vault, desired);
  const merged = mergePulledMarkdown({
    remoteContent: input.remoteContent,
    remotePath: item.remotePath,
    locale: item.locale,
    remotePageId: item.remotePageId,
    siteId: item.siteId,
    title: item.remoteTitle,
  });
  await vault.write(dest, merged.markdown);
  upsertPullRecord(records, pendingPullRecord({
    previous,
    siteId: item.siteId,
    remotePageId: item.remotePageId,
    remotePath: item.remotePath,
    locale: item.locale,
    localPath: item.localPath,
    status: "conflict",
    observedRemoteHash: item.remoteHash,
    message: `已另存远端副本 ${dest}，原文件未改`,
  }));
  return { localPath: dest, remotePath: item.remotePath, action: "copied", message: `已另存远端副本 ${dest}，原文件未改` };
}

function defaultResolution(action: PullPlanItem["action"]): PullResolution {
  if (action === "conflict" || action === "adopt-conflict") return "defer";
  return "overwrite-local";
}

function reasonMessage(reason?: string): string {
  switch (reason) {
    case "push-pull-overlap":
      return "该本地路径已由推送映射管理，第一阶段禁止与拉取重叠";
    case "remote-content-unreadable":
      return "无法读取远端正文源码，未写入本地";
    case "local-unreadable":
      return "本地文件无法读取，未覆盖";
    case "local-path-collision":
      return "多个远端页面映射到同一本地路径，已阻止写入。请调整映射后重新扫描。";
    case "preview-stale-local":
      return "预览后本地文件状态已变化，已阻止写入。请重新扫描并预览。";
    case "preview-stale-remote":
      return "预览后远端页面内容或身份已变化，已阻止写入。请重新扫描并预览。";
    default:
      return reason ?? "拉取失败";
  }
}
