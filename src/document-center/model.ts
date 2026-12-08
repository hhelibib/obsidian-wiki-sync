import type { DocumentDiagnostic } from "./diagnostics";

export type DocumentCenterPushStatus =
  | "unmapped"
  | "new"
  | "synced"
  | "local-changed"
  | "remote-changed"
  | "conflict"
  | "adopt"
  | "error";

export type DocumentCenterPullStatus =
  | "not-pulled"
  | "pulled"
  | "remote-changed"
  | "local-changed"
  | "conflict"
  | "remote-missing";

export type DocumentCenterReviewStatus =
  | "none"
  | "draft"
  | "pending-review"
  | "approved"
  | "rejected"
  | "stale"
  | "published";

/** View projection only. Not a new persistence source. */
export interface DocumentCenterRow {
  localPath: string;
  title: string;
  siteId?: string;
  remotePath?: string;
  locale?: string;
  mappingSource?: string;
  documentId?: string;
  version?: string;
  versionStatus?: string;
  pageKey?: string;
  pushStatus: DocumentCenterPushStatus;
  pullStatus?: DocumentCenterPullStatus;
  reviewStatus?: DocumentCenterReviewStatus;
  translationStale?: boolean;
  owner?: string;
  lastSyncedAt?: number;
  lastOperator?: string;
  lastPulledAt?: number;
  remotePageId?: string;
  lastError?: string;
  pushLocalHash?: string;
  pushRemoteHash?: string;
  pullLocalHash?: string;
  pullRemoteHash?: string;
  /** ISSUE-090-052 structured diagnostics from core layers. */
  diagnostics?: DocumentDiagnostic[];
  /** Compact codes for table display (non-info). */
  diagnosticsSummary?: string;
}

export type DocumentCenterPrimaryStatus = DocumentCenterPushStatus;

export const PRIMARY_STATUS_PRIORITY: DocumentCenterPrimaryStatus[] = [
  "error",
  "conflict",
  "remote-changed",
  "local-changed",
  "adopt",
  "new",
  "synced",
  "unmapped",
];

export function primaryDocumentStatus(row: DocumentCenterRow): DocumentCenterPrimaryStatus {
  const flags = new Set<DocumentCenterPrimaryStatus>();
  flags.add(row.pushStatus);
  if (row.pullStatus === "conflict") flags.add("conflict");
  if (row.pullStatus === "remote-changed") flags.add("remote-changed");
  if (row.pullStatus === "local-changed") flags.add("local-changed");
  for (const status of PRIMARY_STATUS_PRIORITY) {
    if (flags.has(status)) return status;
  }
  return row.pushStatus;
}

export interface DocumentCenterCounts {
  total: number;
  mapped: number;
  synced: number;
  pendingPush: number;
  remoteChanged: number;
  conflict: number;
  pendingReview: number;
  translationStale: number;
  unmanaged: number;
  /** Rows with warn/error diagnostics. */
  diagnosticIssues: number;
}

export function countDocumentCenterRows(rows: readonly DocumentCenterRow[]): DocumentCenterCounts {
  return {
    total: rows.length,
    mapped: rows.filter((row) => row.pushStatus !== "unmapped" || Boolean(row.remotePath)).length,
    synced: rows.filter((row) => row.pushStatus === "synced").length,
    pendingPush: rows.filter((row) => row.pushStatus === "local-changed" || row.pushStatus === "new").length,
    remoteChanged: rows.filter(
      (row) => row.pushStatus === "remote-changed" || row.pullStatus === "remote-changed",
    ).length,
    conflict: rows.filter((row) => row.pushStatus === "conflict" || row.pullStatus === "conflict" || row.pushStatus === "error").length,
    pendingReview: rows.filter((row) => row.reviewStatus === "pending-review").length,
    translationStale: rows.filter((row) => row.translationStale).length,
    unmanaged: rows.filter((row) => row.pushStatus === "unmapped" && !row.remotePath).length,
    diagnosticIssues: rows.filter((row) =>
      (row.diagnostics ?? []).some((d) => d.severity === "warn" || d.severity === "error"),
    ).length,
  };
}
