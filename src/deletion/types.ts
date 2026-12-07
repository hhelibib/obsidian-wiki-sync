export type DeletionStatus =
  | "pending-confirm"
  | "blocked-hash-mismatch"
  | "blocked-version"
  | "blocked-unclaimed"
  | "blocked-missing-remote"
  | "blocked-missing-hash"
  | "blocked-identity-changed"
  | "in-flight"
  | "deleted"
  | "failed"
  | "already-absent"
  | "outcome-unknown";

export interface DeletionPlanItem {
  siteId: string;
  localPath: string;
  remotePath: string;
  remotePageId: string;
  locale: string;
  documentId: string;
  pageKey: string;
  versionCode?: string;
  baselineRemoteHash?: string;
  observedRemoteHash?: string;
  status: DeletionStatus;
  message?: string;
  selected: boolean;
}

export interface DeletionTombstone {
  siteId: string;
  remotePageId: string;
  remotePath: string;
  locale: string;
  documentId: string;
  pageKey: string;
  versionCode?: string;
  deletedAt: number;
  operatorLabel?: string;
  result: "deleted" | "already-absent";
  localPath: string;
}

export interface DeletionRecord {
  id: string;
  plan: DeletionPlanItem;
  createdAt: number;
  confirmedAt?: number;
  finishedAt?: number;
  tombstone?: DeletionTombstone;
  lastError?: string;
  attempts: number;
}

/** Result of a getPage probe used for deletion revalidation / post-DELETE check. */
export type DeletionPageProbe =
  | {
      kind: "exists";
      id: string;
      path?: string;
      locale?: string;
      content?: string;
      documentId?: string;
      pageKey?: string;
      versionCode?: string | null;
      contentHash?: string;
    }
  | { kind: "not-found" }
  | { kind: "error"; message: string; status?: number };
