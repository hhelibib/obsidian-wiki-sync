import type { DocumentIdentity } from "./identity";

/**
 * Hashes recorded the last time a page was known to match on both sides.
 * A baseline is reliable only when both hashes and `remotePageId` are set.
 * The live sync engine does not populate `lastSyncedRemoteHash` yet.
 */
export interface SyncBaseline {
  lastSyncedLocalHash: string;
  lastSyncedRemoteHash: string;
  lastSyncedAt: number;
  remotePageId: string;
  remoteRevisionId?: string;
}

/**
 * Offline sync decision. `remote-changed` is included so a remote-only edit
 * is not reported as `skip` (nothing changed) or `update` (safe to write).
 * Past-tense results of the live engine stay on `SyncResultAction`.
 */
export type SyncAction = "create" | "update" | "skip" | "conflict" | "adopt" | "error" | "remote-changed";

export interface SyncPlanItem {
  identity: DocumentIdentity;
  localPath: string;
  remotePath: string;
  action: SyncAction;
  localHash?: string;
  remoteHash?: string;
  reason?: string;
}

/** Outcome strings the current sync engine and panel already show. */
export type SyncResultAction = "created" | "updated" | "skipped" | "error";

export interface SyncItemResult {
  localPath: string;
  wikiPath?: string;
  action: SyncResultAction;
  message?: string;
}

export interface SyncReport {
  startedAt: number;
  finishedAt: number;
  created: number;
  updated: number;
  skipped: number;
  ignored: number;
  failed: number;
  items: SyncItemResult[];
}

export interface SyncHistoryEntry {
  at: number;
  localPath: string;
  action: string;
  message?: string;
}
