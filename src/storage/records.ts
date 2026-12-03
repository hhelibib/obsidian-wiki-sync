import { legacyDocumentIdentity } from "../types/identity";
import type { DocumentIdentity, PageRecord, PageSyncStatus } from "../types";

/** Same skip rule used in older versions that only compared the local hash. Prefer decideSync. */
export function isUnchangedPage(
  record: PageRecord | undefined,
  siteId: string,
  wikiPath: string,
  contentHash: string,
): boolean {
  return Boolean(
    record &&
      record.siteId === siteId &&
      record.remotePageId &&
      record.lastSyncedLocalHash === contentHash &&
      record.lastSyncedRemoteHash &&
      record.remotePath === wikiPath &&
      record.status === "synced",
  );
}

export function syncedPageRecord(input: {
  previous?: PageRecord;
  identity?: DocumentIdentity;
  localPath: string;
  siteId: string;
  remotePath: string;
  remotePageId: string;
  localHash: string;
  remoteHash: string;
  remoteRevisionId?: string;
  syncedAt: number;
}): PageRecord {
  return {
    identity: input.identity ?? input.previous?.identity ?? legacyDocumentIdentity(input.localPath, input.remotePath),
    localPath: input.localPath,
    siteId: input.siteId,
    remotePath: input.remotePath,
    remotePageId: input.remotePageId,
    lastSyncedLocalHash: input.localHash,
    lastSyncedRemoteHash: input.remoteHash,
    ...(input.remoteRevisionId ? { remoteRevisionId: input.remoteRevisionId } : {}),
    lastSyncedAt: input.syncedAt,
    status: "synced",
  };
}

export function captureRemoteBaseline(input: {
  previous: PageRecord;
  siteId: string;
  remotePath: string;
  remotePageId: string;
  remoteHash: string;
  capturedAt: number;
}): PageRecord {
  return {
    ...input.previous,
    siteId: input.siteId,
    remotePath: input.remotePath,
    remotePageId: input.remotePageId,
    lastSyncedRemoteHash: input.remoteHash,
    lastSyncedAt: input.capturedAt,
    status: "synced",
    lastError: undefined,
  };
}

export function pendingPageRecord(input: {
  previous?: PageRecord;
  identity?: DocumentIdentity;
  localPath: string;
  siteId: string;
  remotePath: string;
  remotePageId?: string;
  /** Observed remote hash for diagnosis only; must not replace the successful baseline. */
  observedRemoteHash?: string;
  status: Extract<PageSyncStatus, "conflict" | "remote-changed" | "local-changed" | "adopt" | "error">;
  message: string;
}): PageRecord {
  const sameSite = input.previous?.siteId === input.siteId;
  const record: PageRecord = {
    identity: input.identity ?? input.previous?.identity ?? legacyDocumentIdentity(input.localPath, input.remotePath),
    localPath: input.localPath,
    siteId: input.siteId,
    remotePath: input.remotePath,
    remotePageId: input.remotePageId ?? (sameSite ? input.previous?.remotePageId : undefined),
    lastSyncedLocalHash: input.previous?.lastSyncedLocalHash ?? "",
    lastSyncedRemoteHash: sameSite ? (input.previous?.lastSyncedRemoteHash ?? "") : "",
    remoteRevisionId: sameSite ? input.previous?.remoteRevisionId : undefined,
    lastSyncedAt: input.previous?.lastSyncedAt ?? 0,
    status: input.status,
    lastError: input.message,
  };
  if (input.observedRemoteHash) record.observedRemoteHash = input.observedRemoteHash;
  return record;
}

export function errorPageRecord(input: {
  previous?: PageRecord;
  identity?: DocumentIdentity;
  localPath: string;
  siteId: string;
  remotePath: string;
  message: string;
}): PageRecord {
  return pendingPageRecord({ ...input, status: "error" });
}
