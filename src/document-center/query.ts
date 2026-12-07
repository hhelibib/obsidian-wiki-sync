import type { DocumentCenterRow } from "./model";

export interface DocumentCenterFilter {
  query?: string;
  siteId?: string;
  documentId?: string;
  version?: string;
  locale?: string;
  pushStatus?: string;
  pullStatus?: string;
  reviewStatus?: string;
  owner?: string;
  /** When true, only rows with push error or lastError. */
  failedOnly?: boolean;
  /** When true, only conflict rows. */
  conflictOnly?: boolean;
}

export type DocumentCenterSortKey = "localPath" | "title" | "pushStatus" | "lastSyncedAt";

function includesNormalized(haystack: string | undefined, needle: string): boolean {
  return (haystack ?? "").toLowerCase().includes(needle);
}

/** Search and filters never mutate the source rows and never touch the network. */
export function filterDocumentCenterRows(
  rows: readonly DocumentCenterRow[],
  filter: DocumentCenterFilter = {},
): DocumentCenterRow[] {
  const query = filter.query?.trim().toLowerCase();
  return rows.filter((row) => {
    if (query) {
      const hit =
        includesNormalized(row.title, query) ||
        includesNormalized(row.localPath, query) ||
        includesNormalized(row.documentId, query) ||
        includesNormalized(row.pageKey, query) ||
        includesNormalized(row.remotePath, query);
      if (!hit) return false;
    }
    if (filter.siteId && row.siteId !== filter.siteId) return false;
    if (filter.documentId && row.documentId !== filter.documentId) return false;
    if (filter.version && row.version !== filter.version) return false;
    if (filter.locale && row.locale !== filter.locale) return false;
    if (filter.pushStatus && row.pushStatus !== filter.pushStatus) return false;
    if (filter.pullStatus && (row.pullStatus ?? "not-pulled") !== filter.pullStatus) return false;
    if (filter.reviewStatus && (row.reviewStatus ?? "none") !== filter.reviewStatus) return false;
    if (filter.owner && row.owner !== filter.owner) return false;
    if (filter.failedOnly && !(row.pushStatus === "error" || Boolean(row.lastError))) return false;
    if (filter.conflictOnly && !(row.pushStatus === "conflict" || row.pullStatus === "conflict")) return false;
    return true;
  });
}

export function sortDocumentCenterRows(
  rows: readonly DocumentCenterRow[],
  key: DocumentCenterSortKey = "localPath",
): DocumentCenterRow[] {
  const copy = [...rows];
  copy.sort((left, right) => {
    if (key === "lastSyncedAt") {
      return (right.lastSyncedAt ?? 0) - (left.lastSyncedAt ?? 0) || left.localPath.localeCompare(right.localPath);
    }
    const a = String(left[key] ?? "");
    const b = String(right[key] ?? "");
    return a.localeCompare(b) || left.localPath.localeCompare(right.localPath);
  });
  return copy;
}
