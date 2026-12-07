import { hashPullLocal } from "../pull/hash";
import type { DocumentSyncState } from "../sync/state";
import { documentSyncKey } from "../sync/state";
import type { MemoryBaselineStore } from "../sync/baseline";
import {
  applyMergeDecisions,
  mergeMarkdownThreeWay,
  type BlockMergeDecision,
  type ThreeWayMergeResult,
} from "./markdown-blocks";

export interface MergeSessionSnapshot {
  siteId: string;
  localPath: string;
  remotePath: string;
  remotePageId: string;
  locale: string;
  documentId: string;
  pageKey: string;
  versionCode?: string;
  baseSnapshotId?: string;
  baseContent: string;
  localContent: string;
  remoteContent: string;
  baseHash: string;
  localHash: string;
  remoteHash: string;
  merge: ThreeWayMergeResult;
}

export async function buildMergeSession(input: {
  state: DocumentSyncState;
  baselines: MemoryBaselineStore;
  readLocal: () => Promise<string>;
  fetchRemote: () => Promise<{ id: string; path: string; content: string; title?: string }>;
}): Promise<MergeSessionSnapshot> {
  const { state } = input;
  if (!state.remotePageId) throw new Error("缺少远端 pageId，无法三方合并");
  const snapshot = state.baseSnapshotId ? input.baselines.get(state.baseSnapshotId) : undefined;
  const baseContent = snapshot?.content;
  if (!baseContent || !state.baseHash) {
    throw new Error("没有可用的共同 Base 快照，不能假装三方合并。请先认领并建立基线。");
  }
  const localContent = await input.readLocal();
  const remote = await input.fetchRemote();
  if (!remote.content && remote.content !== "") throw new Error("远端页面没有 content，无法合并");
  const localHash = await hashPullLocal(localContent);
  const remoteHash = await hashPullLocal(remote.content);
  const baseHash = await hashPullLocal(baseContent);
  const merge = mergeMarkdownThreeWay({ base: baseContent, local: localContent, remote: remote.content });
  return {
    siteId: state.siteId,
    localPath: state.localPath,
    remotePath: state.remotePath || remote.path,
    remotePageId: String(remote.id || state.remotePageId),
    locale: state.locale,
    documentId: state.documentId,
    pageKey: state.pageKey,
    versionCode: state.versionCode,
    baseSnapshotId: state.baseSnapshotId,
    baseContent,
    localContent,
    remoteContent: remote.content,
    baseHash,
    localHash,
    remoteHash,
    merge,
  };
}

export async function revalidateMergeSession(input: {
  session: MergeSessionSnapshot;
  readLocal: () => Promise<string>;
  fetchRemote: () => Promise<{ id: string; path: string; content: string }>;
}): Promise<{ ok: true } | { ok: false; reason: string }> {
  const localContent = await input.readLocal();
  const localHash = await hashPullLocal(localContent);
  if (localHash !== input.session.localHash) {
    return { ok: false, reason: "预览后本地文件已变化，已阻止写入。请重新打开冲突解决。" };
  }
  const remote = await input.fetchRemote();
  if (String(remote.id) !== input.session.remotePageId) {
    return { ok: false, reason: "预览后远端页面 ID 已变化，已阻止写入。" };
  }
  const remotePath = String(remote.path || "").replace(/^\/+/, "");
  if (remotePath && remotePath !== input.session.remotePath.replace(/^\/+/, "")) {
    return { ok: false, reason: "预览后远端页面路径已变化，已阻止写入。" };
  }
  const remoteHash = await hashPullLocal(remote.content ?? "");
  if (remoteHash !== input.session.remoteHash) {
    return { ok: false, reason: "预览后远端页面内容已变化，已阻止写入。" };
  }
  return { ok: true };
}

export function buildMergedMarkdown(
  merge: ThreeWayMergeResult,
  resolutions: Array<"local" | "remote" | "manual" | "both" | "defer">,
  manuals?: Array<string | undefined>,
): { ok: true; markdown: string } | { ok: false; deferred?: boolean; reason: string } {
  if (merge.clean && merge.merged != null) return { ok: true, markdown: merge.merged };
  const applied = applyMergeDecisions(merge.blocks, resolutions, manuals);
  if (applied.deferred) return { ok: false, deferred: true, reason: "仍有冲突块暂未处理" };
  if (!applied.ok || applied.markdown == null) return { ok: false, reason: "无法应用冲突决议" };
  return { ok: true, markdown: applied.markdown };
}

export function conflictBlockIndexes(blocks: BlockMergeDecision[]): number[] {
  const indexes: number[] = [];
  for (let i = 0; i < blocks.length; i++) {
    if (blocks[i]?.status === "conflict") indexes.push(i);
  }
  return indexes;
}

export { documentSyncKey };
