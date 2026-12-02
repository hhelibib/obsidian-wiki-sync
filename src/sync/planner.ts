import type { SyncAction, SyncBaseline, SyncPlanItem } from "../types";

export interface DecideSyncInput {
  identity: SyncPlanItem["identity"];
  localPath: string;
  remotePath: string;
  localHash?: string;
  /** Null or omitted when the remote hash is not available. */
  remoteHash?: string | null;
  remoteExists: boolean;
  baseline?: SyncBaseline | null;
}

/**
 * Pure sync decision used by the live engine and by tests.
 *
 * - no reliable baseline + remote missing → create
 * - no reliable baseline + remote exists → adopt (never a silent overwrite)
 * - both unchanged → skip
 * - local changed, remote unchanged → update
 * - local unchanged, remote changed → remote-changed
 * - both changed → conflict
 *
 * A pre-0.1.8 record may have a local hash and remote page id but no remote
 * hash. If the local side is unchanged, the engine can capture the remote
 * hash and skip. If the local side changed, this still allows a one-time
 * update so existing wikiPath notes can publish after the upgrade; after
 * that, both hashes are stored and conflict protection is fully on.
 */
export function decideSync(input: DecideSyncInput): SyncPlanItem {
  const base = {
    identity: input.identity,
    localPath: input.localPath,
    remotePath: input.remotePath,
    localHash: input.localHash,
    remoteHash: input.remoteHash ?? undefined,
  };

  if (!input.localHash) {
    return { ...base, action: "error", reason: "missing-local-hash" };
  }

  const baseline = input.baseline;
  if (baseline && isLegacyLocalBaseline(baseline)) {
    const localHash = baseline.lastSyncedLocalHash;
    if (!input.remoteExists) {
      return {
        ...base,
        action: input.localHash === localHash ? "remote-changed" : "conflict",
        reason: "remote-missing",
      };
    }
    if (input.remoteHash == null) {
      return { ...base, action: "adopt", reason: "legacy-remote-hash-unknown" };
    }
    if (input.localHash === localHash) {
      return { ...base, action: "skip", reason: "legacy-baseline-capture" };
    }
    return { ...base, action: "update", reason: "legacy-local-changed" };
  }

  if (!isReliableBaseline(baseline)) {
    if (!input.remoteExists) return { ...base, action: "create", reason: "create" };
    return { ...base, action: "adopt", reason: "adopt-existing" };
  }

  const localChanged = input.localHash !== baseline.lastSyncedLocalHash;
  const remoteChanged = !input.remoteExists || input.remoteHash == null || input.remoteHash !== baseline.lastSyncedRemoteHash;
  const action: SyncAction = !localChanged && !remoteChanged
    ? "skip"
    : localChanged && !remoteChanged
      ? "update"
      : !localChanged && remoteChanged
        ? "remote-changed"
        : "conflict";

  const reason = action === "skip"
    ? "unchanged"
    : action === "update"
      ? "local-changed"
      : action === "conflict"
        ? "both-changed"
        : !input.remoteExists
          ? "remote-missing"
          : input.remoteHash == null
            ? "remote-hash-unknown"
            : "remote-changed";

  return { ...base, action, reason };
}

export function isReliableBaseline(baseline: SyncBaseline | null | undefined): baseline is SyncBaseline {
  if (!baseline) return false;
  return baseline.lastSyncedLocalHash.trim() !== "" && baseline.lastSyncedRemoteHash.trim() !== "" && baseline.remotePageId.trim() !== "";
}

/** A migrated record that was synced before remote hashes were stored. */
export function isLegacyLocalBaseline(baseline: SyncBaseline | null | undefined): boolean {
  if (!baseline) return false;
  return baseline.lastSyncedLocalHash.trim() !== "" && baseline.remotePageId.trim() !== "" && baseline.lastSyncedRemoteHash.trim() === "";
}

export function baselineFromRecord(
  record: { siteId?: string; lastSyncedLocalHash: string; lastSyncedRemoteHash: string; lastSyncedAt: number; remotePageId?: string; remoteRevisionId?: string } | undefined,
  siteId: string,
): SyncBaseline | null {
  if (!record || record.siteId !== siteId || !record.remotePageId) return null;
  return {
    lastSyncedLocalHash: record.lastSyncedLocalHash,
    lastSyncedRemoteHash: record.lastSyncedRemoteHash,
    lastSyncedAt: record.lastSyncedAt,
    remotePageId: record.remotePageId,
    ...(record.remoteRevisionId ? { remoteRevisionId: record.remoteRevisionId } : {}),
  };
}
