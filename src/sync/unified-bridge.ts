import type { DocumentIdentity } from "../types/identity";
import type { PageRecord } from "../types/stored";
import type { PullRecord } from "../types/pull";
import { MemoryBaselineStore } from "./baseline";
import {
  documentSyncKey,
  pageKeyFromIdentity,
  type DocumentSyncState,
} from "./state";

/** Detect multiple logical documents claiming the same local file. */
export function findLocalPathCollisions(states: Record<string, DocumentSyncState>): string[] {
  const groups = new Map<string, DocumentSyncState[]>();
  for (const state of Object.values(states)) {
    const key = state.localPath.replace(/\\/g, "/").normalize("NFC").toLowerCase();
    const list = groups.get(key) ?? [];
    list.push(state);
    groups.set(key, list);
  }
  const collisions: string[] = [];
  for (const [pathKey, list] of groups) {
    if (list.length < 2) continue;
    const pageKeys = [...new Set(list.map((item) => item.pageKey))];
    if (pageKeys.length > 1) collisions.push(list[0]?.localPath || pathKey);
  }
  return collisions;
}

export function upsertUnifiedAfterPush(input: {
  states: Record<string, DocumentSyncState>;
  baselines?: MemoryBaselineStore;
  siteId: string;
  identity: DocumentIdentity;
  localPath: string;
  remotePath: string;
  remotePageId?: string;
  localHash: string;
  remoteHash: string;
  /** Raw markdown used as the mutual Base when available. */
  baseContent?: string;
  at?: number;
}): DocumentSyncState {
  const locale = input.identity.locale || "en";
  const pageKey = pageKeyFromIdentity(input.identity);
  const key = documentSyncKey(input.siteId, pageKey, locale, input.identity.documentId, input.identity.version);
  const previous = input.states[key];
  let baseSnapshotId = previous?.baseSnapshotId;
  if (input.baselines && input.baseContent != null) {
    const snap = input.baselines.putSuccess({
      siteId: input.siteId,
      documentId: input.identity.documentId,
      pageKey,
      locale,
      versionCode: input.identity.version,
      contentHash: input.remoteHash || input.localHash,
      content: input.baseContent,
      at: input.at,
    });
    baseSnapshotId = snap.id;
  }
  const state: DocumentSyncState = {
    siteId: input.siteId,
    documentId: input.identity.documentId,
    versionCode: input.identity.version,
    locale,
    pageKey,
    localPath: input.localPath,
    remotePath: input.remotePath,
    remotePageId: input.remotePageId,
    baseHash: input.remoteHash || input.localHash,
    localHash: input.localHash,
    remoteHash: input.remoteHash,
    baseSnapshotId,
    lastSyncedAt: input.at ?? Date.now(),
    lastDirection: "push",
    conflictStatus: "none",
    migratedFrom: previous?.migratedFrom,
  };
  input.states[key] = state;
  return state;
}

export function upsertUnifiedAfterPull(input: {
  states: Record<string, DocumentSyncState>;
  baselines?: MemoryBaselineStore;
  siteId: string;
  remotePageId: string;
  remotePath: string;
  locale: string;
  localPath: string;
  localHash: string;
  remoteHash: string;
  baseContent?: string;
  documentId?: string;
  versionCode?: string;
  pageKey?: string;
  at?: number;
}): DocumentSyncState {
  const pageKey = input.pageKey || `pull:${input.remotePageId}`;
  const documentId = input.documentId || input.remotePageId;
  const key = documentSyncKey(input.siteId, pageKey, input.locale, documentId, input.versionCode);
  const previous = input.states[key];
  // Prefer an existing push-side identity on the same local path.
  const existingByPath = Object.values(input.states).find(
    (item) => item.localPath.replace(/\\/g, "/").toLowerCase() === input.localPath.replace(/\\/g, "/").toLowerCase()
      && item.siteId === input.siteId,
  );
  const useKey = existingByPath
    ? documentSyncKey(existingByPath.siteId, existingByPath.pageKey, existingByPath.locale, existingByPath.documentId, existingByPath.versionCode)
    : key;
  const base = existingByPath || previous;
  let baseSnapshotId = base?.baseSnapshotId;
  if (input.baselines && input.baseContent != null) {
    const snap = input.baselines.putSuccess({
      siteId: input.siteId,
      documentId: base?.documentId || documentId,
      pageKey: base?.pageKey || pageKey,
      locale: input.locale,
      versionCode: base?.versionCode || input.versionCode,
      contentHash: input.remoteHash || input.localHash,
      content: input.baseContent,
      at: input.at,
    });
    baseSnapshotId = snap.id;
  }
  const state: DocumentSyncState = {
    siteId: input.siteId,
    documentId: base?.documentId || documentId,
    versionCode: base?.versionCode || input.versionCode,
    locale: input.locale,
    pageKey: base?.pageKey || pageKey,
    localPath: input.localPath,
    remotePath: input.remotePath,
    remotePageId: input.remotePageId,
    baseHash: input.remoteHash || input.localHash,
    localHash: input.localHash,
    remoteHash: input.remoteHash,
    baseSnapshotId,
    lastSyncedAt: input.at ?? Date.now(),
    lastDirection: "pull",
    conflictStatus: "none",
    migratedFrom: base?.migratedFrom === "page-record" || base?.migratedFrom === "both" ? "both" : (base?.migratedFrom || "pull-record"),
  };
  input.states[useKey] = state;
  if (useKey !== key && input.states[key] && useKey !== key) {
    // Drop duplicate pull-only key when folded into push identity.
    if (input.states[key]?.migratedFrom === "pull-record") delete input.states[key];
  }
  return state;
}

export function markUnifiedConflict(states: Record<string, DocumentSyncState>, localPath: string, message?: string): void {
  const needle = localPath.replace(/\\/g, "/").toLowerCase();
  for (const state of Object.values(states)) {
    if (state.localPath.replace(/\\/g, "/").toLowerCase() !== needle) continue;
    state.conflictStatus = "needs-merge";
    if (message) state.lastError = message;
  }
}

export function findUnifiedByLocalPath(states: Record<string, DocumentSyncState>, localPath: string): DocumentSyncState | undefined {
  const needle = localPath.replace(/\\/g, "/").toLowerCase();
  return Object.values(states).find((item) => item.localPath.replace(/\\/g, "/").toLowerCase() === needle);
}
