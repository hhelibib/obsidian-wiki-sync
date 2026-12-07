export type DeletionStatus =
  | "pending-confirm"
  | "blocked-hash-mismatch"
  | "blocked-version"
  | "blocked-unclaimed"
  | "blocked-missing-remote"
  | "in-flight"
  | "deleted"
  | "failed"
  | "already-absent";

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
