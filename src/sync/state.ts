import type { PageRecord } from "../types/stored";
import type { PullRecord } from "../types/pull";
import type { DocumentIdentity } from "../types/identity";

/** Unified publish status for sync state (0.6.0+; drop arrives in 0.7.0). */
export type UnifiedPublishState = "published" | "draft" | "drop";

export type UnifiedConflictStatus = "none" | "needs-merge" | "deferred" | "resolved-pending-write";

export type UnifiedSyncDirection = "push" | "pull" | "merge" | "none";

/**
 * Unified document sync state (design 05 §3.2).
 * Push and pull gradually share this baseline instead of independent records.
 */
export interface DocumentSyncState {
  siteId: string;
  documentId: string;
  versionCode?: string;
  locale: string;
  pageKey: string;
  localPath: string;
  remotePath: string;
  remotePageId?: string;
  /** Hash of the last mutually confirmed Base content. */
  baseHash: string;
  localHash?: string;
  remoteHash?: string;
  /** Opaque id pointing at a stored Base snapshot body. */
  baseSnapshotId?: string;
  remoteRevisionId?: string;
  lastSyncedAt: number;
  lastDirection: UnifiedSyncDirection;
  conflictStatus: UnifiedConflictStatus;
  publishState?: UnifiedPublishState;
  lastError?: string;
  /** Provenance while migrating from 0.5.x dual records. */
  migratedFrom?: "page-record" | "pull-record" | "both";
}

export function documentSyncKey(siteId: string, pageKey: string, locale: string): string {
  return `${siteId}::${pageKey}::${locale}`;
}

export function pageKeyFromIdentity(identity: DocumentIdentity): string {
  return identity.pageKey || `${identity.documentId}/${identity.version}/${identity.locale}`;
}

/**
 * Build a unified sync map from existing push PageRecords and pull PullRecords.
 * Does not discard old data: callers keep both until later cleanup.
 * When both claim the same localPath, mark conflictStatus needs-merge and keep push identity.
 */
export function migrateToDocumentSyncStates(input: {
  pageRecords: Record<string, PageRecord>;
  pullRecords: Record<string, PullRecord>;
}): Record<string, DocumentSyncState> {
  const byLocal = new Map<string, DocumentSyncState>();
  const out: Record<string, DocumentSyncState> = {};

  for (const record of Object.values(input.pageRecords)) {
    const locale = record.identity.locale || "en";
    const pageKey = pageKeyFromIdentity(record.identity);
    const siteId = record.siteId || "";
    const state: DocumentSyncState = {
      siteId,
      documentId: record.identity.documentId,
      versionCode: record.identity.version,
      locale,
      pageKey,
      localPath: record.localPath,
      remotePath: record.remotePath,
      remotePageId: record.remotePageId,
      baseHash: record.lastSyncedRemoteHash || record.lastSyncedLocalHash || "",
      localHash: record.lastSyncedLocalHash,
      remoteHash: record.observedRemoteHash || record.lastSyncedRemoteHash,
      remoteRevisionId: record.remoteRevisionId,
      lastSyncedAt: record.lastSyncedAt,
      lastDirection: "push",
      conflictStatus: record.status === "conflict" ? "needs-merge" : "none",
      lastError: record.lastError,
      migratedFrom: "page-record",
    };
    const key = documentSyncKey(siteId, pageKey, locale);
    out[key] = state;
    byLocal.set(normalizePath(record.localPath), state);
  }

  for (const record of Object.values(input.pullRecords)) {
    const siteId = record.siteId;
    const locale = record.locale;
    const pageKey = `pull:${record.remotePageId}`;
    const localKey = normalizePath(record.localPath);
    const existing = byLocal.get(localKey);
    if (existing) {
      existing.migratedFrom = "both";
      if (!existing.remotePageId) existing.remotePageId = record.remotePageId;
      if (!existing.baseHash) {
        existing.baseHash = record.lastPulledRemoteHash || record.lastPulledLocalHash || "";
      }
      if (record.status === "conflict" || existing.conflictStatus === "needs-merge") {
        existing.conflictStatus = "needs-merge";
      }
      // Dual baselines on one file: force review rather than silent pick.
      if (
        existing.baseHash &&
        record.lastPulledRemoteHash &&
        existing.baseHash !== record.lastPulledRemoteHash
      ) {
        existing.conflictStatus = "needs-merge";
        existing.lastError = existing.lastError || "push-pull-baseline-mismatch";
      }
      continue;
    }
    const state: DocumentSyncState = {
      siteId,
      documentId: record.remotePageId,
      locale,
      pageKey,
      localPath: record.localPath,
      remotePath: record.remotePath,
      remotePageId: record.remotePageId,
      baseHash: record.lastPulledRemoteHash || "",
      localHash: record.lastPulledLocalHash,
      remoteHash: record.observedRemoteHash || record.lastPulledRemoteHash,
      lastSyncedAt: record.lastPulledAt,
      lastDirection: "pull",
      conflictStatus: record.status === "conflict" ? "needs-merge" : "none",
      lastError: record.lastError,
      migratedFrom: "pull-record",
    };
    out[documentSyncKey(siteId, pageKey, locale)] = state;
    byLocal.set(localKey, state);
  }

  return out;
}

function normalizePath(path: string): string {
  return path.replace(/\\/g, "/").normalize("NFC").toLowerCase();
}
