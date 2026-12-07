import { marked } from "marked";
import type { WikiJsClient } from "../api/wiki-client";
import { hashPullLocal } from "../pull/hash";
import type { MemoryBaselineStore } from "../sync/baseline";
import { documentSyncKey, type DocumentSyncState } from "../sync/state";
import { revalidateMergeSession, type MergeSessionSnapshot } from "./session";

marked.use({ gfm: true, breaks: false });

export type MergeApplyPhase =
  | "revalidated"
  | "local-written"
  | "remote-written"
  | "remote-verified"
  | "committed"
  | "partial-apply"
  | "rolled-back-local";

export interface MergeApplyJournal {
  sessionId: string;
  siteId: string;
  localPath: string;
  remotePageId: string;
  phase: MergeApplyPhase;
  preMergeLocalMarkdown: string;
  expectedMarkdown: string;
  expectedHash: string;
  actualRemoteHash?: string;
  error?: string;
  createdAt: number;
  updatedAt: number;
}

export interface ApplyMergeContext {
  session: MergeSessionSnapshot;
  finalMarkdown: string;
  states: Record<string, DocumentSyncState>;
  baselines: MemoryBaselineStore;
  client: WikiJsClient;
  readLocal: () => Promise<string>;
  writeLocal: (markdown: string) => Promise<void>;
  fetchRemote: () => Promise<{ id: string; path: string; content: string }>;
  publishState?: "published" | "draft";
  title?: string;
  description?: string;
  /** Optional sink for partial-apply recovery journals (P1-06). */
  onJournal?: (journal: MergeApplyJournal) => void;
}

export interface ApplyMergeResult {
  localHash: string;
  remoteHash: string;
  journal: MergeApplyJournal;
}

/**
 * Re-check local/remote, write both sides to the merged content, then refresh Base + unified state.
 *
 * P1-06: keeps a journal, restores local on remote failure when possible, and only updates Base
 * after a successful remote write whose re-read hash matches the expected merged content.
 */
export async function applyConfirmedMerge(ctx: ApplyMergeContext): Promise<ApplyMergeResult> {
  const check = await revalidateMergeSession({
    session: ctx.session,
    readLocal: ctx.readLocal,
    fetchRemote: ctx.fetchRemote,
  });
  if (!check.ok) throw new Error(check.reason);

  const markdown = ctx.finalMarkdown.replace(/\r\n/g, "\n");
  const expectedHash = await hashPullLocal(markdown);
  const preMergeLocalMarkdown = await ctx.readLocal();
  const now = Date.now();
  const journal: MergeApplyJournal = {
    sessionId: ctx.session.siteId + "::" + ctx.session.remotePageId + "::" + ctx.session.localPath,
    siteId: ctx.session.siteId,
    localPath: ctx.session.localPath,
    remotePageId: ctx.session.remotePageId,
    phase: "revalidated",
    preMergeLocalMarkdown,
    expectedMarkdown: markdown,
    expectedHash,
    createdAt: now,
    updatedAt: now,
  };
  emit(ctx, journal);

  try {
    await ctx.writeLocal(markdown);
    journal.phase = "local-written";
    journal.updatedAt = Date.now();
    emit(ctx, journal);
  } catch (error) {
    journal.phase = "partial-apply";
    journal.error = error instanceof Error ? error.message : String(error);
    journal.updatedAt = Date.now();
    emit(ctx, journal);
    markPartial(ctx, journal.error);
    throw error;
  }

  try {
    const html = await marked.parse(markdown);
    await ctx.client.updatePage(ctx.session.siteId, ctx.session.remotePageId, {
      path: ctx.session.remotePath,
      title: ctx.title || ctx.session.localPath.split("/").pop()?.replace(/\.md$/i, "") || ctx.session.remotePath,
      editor: "markdown",
      content: markdown,
      render: typeof html === "string" ? html : String(html),
      description: ctx.description,
      locale: ctx.session.locale,
      publishState: ctx.publishState ?? "published",
    });
    journal.phase = "remote-written";
    journal.updatedAt = Date.now();
    emit(ctx, journal);
  } catch (error) {
    let restored = false;
    try {
      await ctx.writeLocal(preMergeLocalMarkdown);
      restored = true;
      journal.phase = "rolled-back-local";
    } catch (rollbackError) {
      journal.phase = "partial-apply";
      journal.error =
        "远端写入失败且本地回滚失败：" +
        (error instanceof Error ? error.message : String(error)) +
        " / " +
        (rollbackError instanceof Error ? rollbackError.message : String(rollbackError));
    }
    if (restored) {
      journal.error = error instanceof Error ? error.message : String(error);
    }
    journal.updatedAt = Date.now();
    emit(ctx, journal);
    markPartial(ctx, journal.error || "merge-partial-apply");
    throw new Error(
      restored
        ? "合并远端写入失败，已回滚本地内容：" + journal.error
        : journal.error || "合并部分完成",
    );
  }

  let actualRemoteHash: string;
  try {
    const remote = await ctx.fetchRemote();
    actualRemoteHash = await hashPullLocal((remote.content || "").replace(/\r\n/g, "\n"));
    journal.actualRemoteHash = actualRemoteHash;
    journal.phase = "remote-verified";
    journal.updatedAt = Date.now();
    emit(ctx, journal);
  } catch (error) {
    journal.phase = "partial-apply";
    journal.error = "远端已写入但回读失败：" + (error instanceof Error ? error.message : String(error));
    journal.updatedAt = Date.now();
    emit(ctx, journal);
    markPartial(ctx, journal.error);
    throw new Error(journal.error);
  }

  if (actualRemoteHash !== expectedHash) {
    journal.phase = "partial-apply";
    journal.error = "远端实际保存内容与合并结果不一致，未更新 Base";
    journal.updatedAt = Date.now();
    emit(ctx, journal);
    markPartial(ctx, journal.error);
    throw new Error(journal.error);
  }

  const localHash = expectedHash;
  const remoteHash = actualRemoteHash;
  const snap = ctx.baselines.putSuccess({
    siteId: ctx.session.siteId,
    documentId: ctx.session.documentId,
    pageKey: ctx.session.pageKey,
    locale: ctx.session.locale,
    versionCode: ctx.session.versionCode,
    contentHash: remoteHash,
    content: markdown,
  });
  if (ctx.session.baseSnapshotId) ctx.baselines.unfreeze(ctx.session.baseSnapshotId);

  const key = documentSyncKey(
    ctx.session.siteId,
    ctx.session.pageKey,
    ctx.session.locale,
    ctx.session.documentId,
    ctx.session.versionCode,
  );
  ctx.states[key] = {
    siteId: ctx.session.siteId,
    documentId: ctx.session.documentId,
    versionCode: ctx.session.versionCode,
    locale: ctx.session.locale,
    pageKey: ctx.session.pageKey,
    localPath: ctx.session.localPath,
    remotePath: ctx.session.remotePath,
    remotePageId: ctx.session.remotePageId,
    baseHash: remoteHash,
    localHash,
    remoteHash,
    baseSnapshotId: snap.id,
    lastSyncedAt: Date.now(),
    lastDirection: "merge",
    conflictStatus: "none",
  };

  journal.phase = "committed";
  journal.updatedAt = Date.now();
  emit(ctx, journal);
  return { localHash, remoteHash, journal };
}

function emit(ctx: ApplyMergeContext, journal: MergeApplyJournal): void {
  ctx.onJournal?.(journal);
}

function markPartial(ctx: ApplyMergeContext, message: string): void {
  const key = documentSyncKey(
    ctx.session.siteId,
    ctx.session.pageKey,
    ctx.session.locale,
    ctx.session.documentId,
    ctx.session.versionCode,
  );
  const current = ctx.states[key];
  if (current) {
    current.conflictStatus = "resolved-pending-write";
    current.lastError = message;
    current.lastDirection = "merge";
    current.lastSyncedAt = Date.now();
  } else {
    ctx.states[key] = {
      siteId: ctx.session.siteId,
      documentId: ctx.session.documentId,
      versionCode: ctx.session.versionCode,
      locale: ctx.session.locale,
      pageKey: ctx.session.pageKey,
      localPath: ctx.session.localPath,
      remotePath: ctx.session.remotePath,
      remotePageId: ctx.session.remotePageId,
      baseHash: ctx.session.baseHash || "",
      lastSyncedAt: Date.now(),
      lastDirection: "merge",
      conflictStatus: "resolved-pending-write",
      lastError: message,
    };
  }
}
