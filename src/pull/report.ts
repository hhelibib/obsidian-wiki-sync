import type { PullItemResult, PullReport } from "../types/pull";

export function buildPullReport(startedAt: number, incomplete: boolean, items: PullItemResult[]): PullReport {
  return {
    startedAt,
    finishedAt: Date.now(),
    created: count(items, "created"),
    updated: count(items, "updated"),
    skipped: count(items, "skipped"),
    kept: count(items, "kept"),
    conflicts: count(items, "conflict"),
    copied: count(items, "copied"),
    remoteMissing: count(items, "remote-missing"),
    failed: count(items, "error"),
    incomplete,
    items,
  };
}

function count(items: PullItemResult[], action: PullItemResult["action"]): number {
  return items.filter((item) => item.action === action).length;
}
