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

/**
 * Unified sync primary key (P1-07).
 * Includes documentId + versionCode so multi-version pages with the same pageKey do not collide.
 * Legacy 3-part keys (`siteId::pageKey::locale`) are still recognized by {@link migrateDocumentSyncKeyMap}.
 */
export function documentSyncKey(
  siteId: string,
  pageKey: string,
  locale: string,
  documentId?: string,
  versionCode?: string,
): string {
  const doc = (documentId ?? "").trim();
  const ver = (versionCode ?? "").trim();
  return `${siteId}::${doc}::${ver}::${pageKey}::${locale}`;
}

/** True when the key uses the pre-0.8.1 3-segment shape. */
export function isLegacyDocumentSyncKey(key: string): boolean {
  // New keys always have at least 4 "::" separators (5 segments).
  // Legacy: siteId::pageKey::locale → 2 separators, but pageKey itself may contain "/".
  // Detect by counting empty documentId/version slots is unreliable; use segment count with care:
  // We treat keys that do NOT match `*::*::*::*::*` with possibly-empty doc/ver as legacy when
  // they have fewer than 5 segments after split on "::".
  return key.split("::").length < 5;
}

export interface DocumentSyncKeyMigrationReport {
  migrated: number;
  conflicts: Array<{ legacyKey: string; newKey: string; keptKey: string }>;
  states: Record<string, DocumentSyncState>;
}

/**
 * Remap a persisted state map onto the full identity key.
 * On collision of two different records onto one new key, keep both under artificial
 * conflict markers and report — never silent last-writer-wins.
 */
export function migrateDocumentSyncKeyMap(
  states: Record<string, DocumentSyncState>,
): DocumentSyncKeyMigrationReport {
  const out: Record<string, DocumentSyncState> = {};
  const conflicts: DocumentSyncKeyMigrationReport["conflicts"] = [];
  let migrated = 0;

  for (const [oldKey, state] of Object.entries(states)) {
    const newKey = documentSyncKey(
      state.siteId,
      state.pageKey,
      state.locale,
      state.documentId,
      state.versionCode,
    );
    if (oldKey !== newKey) migrated += 1;
    if (!out[newKey]) {
      out[newKey] = state;
      continue;
    }
    // Conflict: two records map to the same full identity key.
    const keptKey = newKey;
    const loserKey = `${newKey}::conflict:${oldKey}`;
    out[loserKey] = {
      ...state,
      conflictStatus: "needs-merge",
      lastError: state.lastError || `sync-key-migration-conflict:${oldKey}`,
    };
    out[keptKey] = {
      ...out[keptKey],
      conflictStatus: "needs-merge",
      lastError: out[keptKey].lastError || `sync-key-migration-conflict:${oldKey}`,
    };
    conflicts.push({ legacyKey: oldKey, newKey, keptKey });
  }

  return { migrated, conflicts, states: out };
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
    const key = documentSyncKey(siteId, pageKey, locale, record.identity.documentId, record.identity.version);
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
    out[documentSyncKey(siteId, pageKey, locale, record.remotePageId, undefined)] = state;
    byLocal.set(localKey, state);
  }

  return out;
}

function normalizePath(path: string): string {
  return path.replace(/\\/g, "/").normalize("NFC").toLowerCase();
}
