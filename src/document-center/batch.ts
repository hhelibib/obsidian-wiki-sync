import type { DocumentCenterRow } from "./model";

export interface BatchPlanItem {
  localPath: string;
  title: string;
  action: "push-preview" | "pull-preview" | "open-merge" | "skip";
  reason: string;
}

export interface BatchPlanPreview {
  selected: number;
  items: BatchPlanItem[];
  summary: string;
}

/** Build a local-only batch plan preview. Does not touch network or write files. */
export function buildBatchPlanPreview(rows: readonly DocumentCenterRow[]): BatchPlanPreview {
  const items: BatchPlanItem[] = rows.map((row) => {
    if (row.pushStatus === "conflict" || row.pullStatus === "conflict") {
      return {
        localPath: row.localPath,
        title: row.title,
        action: "open-merge",
        reason: "存在冲突，需先三方合并",
      };
    }
    if (row.pushStatus === "error") {
      return {
        localPath: row.localPath,
        title: row.title,
        action: "skip",
        reason: row.lastError || "上次失败，需单独恢复/重试",
      };
    }
    if (row.pushStatus === "local-changed" || row.pushStatus === "new") {
      return {
        localPath: row.localPath,
        title: row.title,
        action: "push-preview",
        reason: "本地有待推送变更",
      };
    }
    if (row.pullStatus === "remote-changed") {
      return {
        localPath: row.localPath,
        title: row.title,
        action: "pull-preview",
        reason: "远端有待拉取变更",
      };
    }
    return {
      localPath: row.localPath,
      title: row.title,
      action: "skip",
      reason: `当前状态 ${row.pushStatus}/${row.pullStatus ?? "not-pulled"}，无需批量写入`,
    };
  });
  const actionable = items.filter((item) => item.action !== "skip").length;
  return {
    selected: rows.length,
    items,
    summary: `已选 ${rows.length} 项，其中 ${actionable} 项可进入计划预览（不会自动执行写入）`,
  };
}
