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
 * Pure sync decision used by tests. `syncFiles()` does not call this.
 *
 * - no reliable baseline + remote missing → create
 * - no reliable baseline + remote exists → adopt (never a silent overwrite)
 * - both unchanged → skip
 * - local changed, remote unchanged → update
 * - local unchanged, remote changed → remote-changed
 * - both changed → conflict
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

function isReliableBaseline(baseline: SyncBaseline | null | undefined): baseline is SyncBaseline {
  if (!baseline) return false;
  return baseline.lastSyncedLocalHash.trim() !== "" && baseline.lastSyncedRemoteHash.trim() !== "" && baseline.remotePageId.trim() !== "";
}
