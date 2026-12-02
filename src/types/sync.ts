import type { SyncOperator } from "./collaboration";

import type { DocumentIdentity } from "./identity";

/**
 * Hashes recorded the last time a page was known to match on both sides.
 * A baseline is reliable only when both hashes and `remotePageId` are set.
 * `lastSyncedRemoteHash` is the hash of the remote page, never a copy of the local hash.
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

/** Outcome strings shown by the live engine and the sync panel. */
export type SyncResultAction =
  | "created"
  | "updated"
  | "skipped"
  | "error"
  | "conflict"
  | "remote-changed"
  | "adopted";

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
  conflicts: number;
  remoteChanged: number;
  adopted: number;
  items: SyncItemResult[];
  operator?: SyncOperator;
}

export interface SyncHistoryEntry {
  at: number;
  localPath: string;
  action: string;
  message?: string;
  operator?: SyncOperator;
}

export function buildSyncReport(startedAt: number, ignored: number, items: SyncItemResult[]): SyncReport {
  return {
    startedAt,
    finishedAt: Date.now(),
    created: count(items, "created"),
    updated: count(items, "updated"),
    skipped: count(items, "skipped"),
    ignored,
    failed: count(items, "error"),
    conflicts: count(items, "conflict"),
    remoteChanged: count(items, "remote-changed"),
    adopted: count(items, "adopted"),
    items,
  };
}

function count(items: SyncItemResult[], action: SyncResultAction): number {
  return items.filter((item) => item.action === action).length;
}
