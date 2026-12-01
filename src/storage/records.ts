import { legacyDocumentIdentity } from "../types/identity";
import type { PageRecord } from "../types";

/** Same skip rule the live engine uses after a record has been migrated. */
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
      record.remotePath === wikiPath &&
      record.status === "synced",
  );
}

export function syncedPageRecord(input: {
  previous?: PageRecord;
  localPath: string;
  siteId: string;
  remotePath: string;
  remotePageId: string;
  localHash: string;
  syncedAt: number;
}): PageRecord {
  return {
    identity: input.previous?.identity ?? legacyDocumentIdentity(input.localPath, input.remotePath),
    localPath: input.localPath,
    siteId: input.siteId,
    remotePath: input.remotePath,
    remotePageId: input.remotePageId,
    lastSyncedLocalHash: input.localHash,
    // Live sync does not receive a remote content hash, so this stays empty.
    lastSyncedRemoteHash: "",
    lastSyncedAt: input.syncedAt,
    status: "synced",
  };
}

export function errorPageRecord(input: {
  previous?: PageRecord;
  localPath: string;
  siteId: string;
  remotePath: string;
  message: string;
}): PageRecord {
  const sameSite = input.previous?.siteId === input.siteId;
  return {
    identity: input.previous?.identity ?? legacyDocumentIdentity(input.localPath, input.remotePath),
    localPath: input.localPath,
    siteId: input.siteId,
    remotePath: input.remotePath,
    remotePageId: sameSite ? input.previous?.remotePageId : undefined,
    lastSyncedLocalHash: input.previous?.lastSyncedLocalHash ?? "",
    lastSyncedRemoteHash: sameSite ? (input.previous?.lastSyncedRemoteHash ?? "") : "",
    remoteRevisionId: sameSite ? input.previous?.remoteRevisionId : undefined,
    lastSyncedAt: input.previous?.lastSyncedAt ?? 0,
    status: "error",
    lastError: input.message,
  };
}
