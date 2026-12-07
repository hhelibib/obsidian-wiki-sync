import { marked } from "marked";
import type { WikiJsClient } from "../api/wiki-client";
import { hashPullLocal } from "../pull/hash";
import type { MemoryBaselineStore } from "../sync/baseline";
import { documentSyncKey, type DocumentSyncState } from "../sync/state";
import { revalidateMergeSession, type MergeSessionSnapshot } from "./session";

marked.use({ gfm: true, breaks: false });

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
}

/**
 * Re-check local/remote, write both sides to the merged content, then refresh Base + unified state.
 */
export async function applyConfirmedMerge(ctx: ApplyMergeContext): Promise<{ localHash: string; remoteHash: string }> {
  const check = await revalidateMergeSession({
    session: ctx.session,
    readLocal: ctx.readLocal,
    fetchRemote: ctx.fetchRemote,
  });
  if (!check.ok) throw new Error(check.reason);

  const markdown = ctx.finalMarkdown.replace(/\r\n/g, "\n");
  await ctx.writeLocal(markdown);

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

  const localHash = await hashPullLocal(markdown);
  const remoteHash = localHash; // both sides now hold the same markdown body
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

  const key = documentSyncKey(ctx.session.siteId, ctx.session.pageKey, ctx.session.locale);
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
  return { localHash, remoteHash };
}
