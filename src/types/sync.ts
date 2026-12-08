import type { SyncErrorCode } from "./error-codes";
import type { SyncOperator } from "./collaboration";

import type { DocumentIdentity } from "./identity";
import type { MappingSource, MappingStrategy } from "./mapping";


/** Why a mapped note cannot be written in this run. */
export type SyncTargetIssue = "mapping-conflict" | "missing-path" | "missing-site" | "invalid-locale" | "path-too-long";

/**
 * Unified sync target produced by the mapping resolver.
 * Ordinary sync, the active-note command, and version publish all consume this shape.
 */
export interface ResolvedSyncTarget {
  localPath: string;
  siteId: string;
  remotePath: string;
  locale: string;
  documentId: string;
  version: string;
  pageKey: string;
  source: MappingSource;
  strategy: MappingStrategy;
  identity: DocumentIdentity;
  title?: string;
  issue?: SyncTargetIssue;
  message?: string;
  conflictWith?: string[];
}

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
  /** 07 §11 structured code on v2 failure paths (message kept for UI). */
  code?: SyncErrorCode;
}

export type OperatorSource = "whoami" | "none";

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
  /** Present only when this run's whoami call succeeded. */
  operator?: SyncOperator;
  operatorVerified?: boolean;
  operatorSource?: OperatorSource;
}

export interface SyncHistoryEntry {
  at: number;
  localPath: string;
  action: string;
  message?: string;
  operator?: SyncOperator;
  operatorVerified?: boolean;
  operatorSource?: OperatorSource;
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
