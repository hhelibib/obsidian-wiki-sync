import type { DocumentCenterRow } from "./model";

export interface ConflictTodoItem {
  localPath: string;
  title: string;
  documentId?: string;
  version?: string;
  source: "push" | "pull" | "both";
  message?: string;
}

export function listConflictTodos(rows: readonly DocumentCenterRow[]): ConflictTodoItem[] {
  return rows
    .filter((row) => row.pushStatus === "conflict" || row.pullStatus === "conflict")
    .map((row) => {
      const push = row.pushStatus === "conflict";
      const pull = row.pullStatus === "conflict";
      return {
        localPath: row.localPath,
        title: row.title,
        documentId: row.documentId,
        version: row.version,
        source: (push && pull ? "both" : push ? "push" : "pull") as ConflictTodoItem["source"],
        message: row.lastError,
      };
    })
    .sort((a, b) => a.localPath.localeCompare(b.localPath));
}

export function listFailedTasks(rows: readonly DocumentCenterRow[]): DocumentCenterRow[] {
  return rows
    .filter((row) => row.pushStatus === "error" || Boolean(row.lastError))
    .slice()
    .sort((a, b) => a.localPath.localeCompare(b.localPath));
}
