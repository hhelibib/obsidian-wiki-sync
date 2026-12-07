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
  /** Explicit UX label: this is preview / open single-item flows, not one-click write. */
  modeLabel: string;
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
    modeLabel: "批量预览 / 打开单项处理（不会一键写入远端或覆盖本地）",
    summary: `已选 ${rows.length} 项，其中 ${actionable} 项可进入单项预览；本面板不会自动执行写入`,
  };
}

export interface BatchOpenStepResult {
  localPath: string;
  action: BatchPlanItem["action"];
  status: "opened" | "skipped" | "cancelled" | "failed";
  message?: string;
}

/**
 * Walk actionable preview items and invoke the provided single-item opener.
 * Does not implement a separate write path — callers must reuse existing preview/merge commands.
 */
export async function runBatchOpenSingleItemFlows(input: {
  preview: BatchPlanPreview;
  openItem: (item: BatchPlanItem) => Promise<void>;
  shouldCancel?: () => boolean;
  onProgress?: (done: number, total: number, item: BatchPlanItem) => void;
}): Promise<{ results: BatchOpenStepResult[]; cancelled: boolean }> {
  const actionable = input.preview.items.filter((item) => item.action !== "skip");
  const results: BatchOpenStepResult[] = [];
  let cancelled = false;
  let done = 0;
  for (const item of actionable) {
    if (input.shouldCancel?.()) {
      cancelled = true;
      results.push({ localPath: item.localPath, action: item.action, status: "cancelled" });
      break;
    }
    input.onProgress?.(done, actionable.length, item);
    try {
      await input.openItem(item);
      results.push({ localPath: item.localPath, action: item.action, status: "opened" });
    } catch (error) {
      results.push({
        localPath: item.localPath,
        action: item.action,
        status: "failed",
        message: error instanceof Error ? error.message : String(error),
      });
    }
    done += 1;
  }
  for (const item of input.preview.items) {
    if (item.action === "skip") {
      results.push({ localPath: item.localPath, action: "skip", status: "skipped", message: item.reason });
    }
  }
  return { results, cancelled };
}
