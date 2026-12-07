import type { DeletionRecord, DeletionTombstone } from "../deletion";
import type { DocumentCenterRow } from "./model";

export type RecycleBinStatus =
  | "pending-drop"
  | "pending-confirm"
  | "deleted-local-kept"
  | "delete-failed"
  | "remote-changed-blocked"
  | "blocked";

export interface RecycleBinRow {
  id: string;
  localPath: string;
  remotePath?: string;
  remotePageId?: string;
  documentId?: string;
  versionCode?: string;
  locale?: string;
  status: RecycleBinStatus;
  message?: string;
  updatedAt?: number;
}

export function buildRecycleBinRows(input: {
  rows?: readonly DocumentCenterRow[];
  deletionRecords?: Record<string, DeletionRecord>;
  tombstones?: Record<string, DeletionTombstone>;
}): RecycleBinRow[] {
  const out: RecycleBinRow[] = [];
  const seenLocal = new Set<string>();

  for (const record of Object.values(input.deletionRecords ?? {})) {
    const plan = record.plan;
    let status: RecycleBinStatus = "pending-confirm";
    if (plan.status === "deleted" || plan.status === "already-absent") status = "deleted-local-kept";
    else if (plan.status === "failed") status = "delete-failed";
    else if (plan.status === "blocked-hash-mismatch") status = "remote-changed-blocked";
    else if (plan.status.startsWith("blocked-")) status = "blocked";
    else if (plan.status === "pending-confirm") status = "pending-confirm";
    out.push({
      id: record.id,
      localPath: plan.localPath,
      remotePath: plan.remotePath,
      remotePageId: plan.remotePageId,
      documentId: plan.documentId,
      versionCode: plan.versionCode,
      locale: plan.locale,
      status,
      message: record.lastError || plan.message,
      updatedAt: record.finishedAt ?? record.confirmedAt ?? record.createdAt,
    });
    seenLocal.add(plan.localPath);
  }

  for (const stone of Object.values(input.tombstones ?? {})) {
    if (seenLocal.has(stone.localPath)) continue;
    out.push({
      id: `tomb:${stone.siteId}:${stone.remotePageId}`,
      localPath: stone.localPath,
      remotePath: stone.remotePath,
      remotePageId: stone.remotePageId,
      documentId: stone.documentId,
      versionCode: stone.versionCode,
      locale: stone.locale,
      status: "deleted-local-kept",
      message: stone.result === "already-absent" ? "远端已不存在（幂等）" : "远端已删除，本地保留",
      updatedAt: stone.deletedAt,
    });
    seenLocal.add(stone.localPath);
  }

  for (const row of input.rows ?? []) {
    // Rows marked drop in frontmatter projection via pushStatus alone are not enough;
    // callers can pass prefiltered drop candidates via rows with lastError hint.
    if (seenLocal.has(row.localPath)) continue;
    if (row.lastError && /drop|回收|删除/.test(row.lastError)) {
      out.push({
        id: `hint:${row.localPath}`,
        localPath: row.localPath,
        remotePath: row.remotePath,
        remotePageId: row.remotePageId,
        documentId: row.documentId,
        versionCode: row.version,
        locale: row.locale,
        status: "pending-drop",
        message: row.lastError,
        updatedAt: row.lastSyncedAt,
      });
    }
  }

  return out.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0) || a.localPath.localeCompare(b.localPath));
}
