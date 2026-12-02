import type { DocumentIdentity, SyncItemResult, SyncPlanItem, SyncResultAction } from "../types";

export function resultActionFor(plan: SyncPlanItem): SyncResultAction {
  switch (plan.action) {
    case "create":
      return "created";
    case "update":
      return "updated";
    case "skip":
      return "skipped";
    case "adopt":
      return "adopted";
    case "conflict":
      return "conflict";
    case "remote-changed":
      return "remote-changed";
    case "error":
      return "error";
  }
}

export function planMessage(plan: SyncPlanItem, extras: string[] = []): string {
  const detail = reasonMessage(plan);
  return [detail, ...extras].filter(Boolean).join("；");
}

export function reasonMessage(plan: SyncPlanItem): string {
  switch (plan.reason) {
    case "unchanged":
      return "本地和远端都没有变化";
    case "legacy-baseline-capture":
      return "已记录远端基线，未覆盖页面";
    case "local-changed":
      return "仅本地有变化";
    case "legacy-local-changed":
      return "升级后首次同步：本地有变化，已发布并开始记录远端基线";
    case "remote-changed":
      return "远端页面已变化，未覆盖 Wiki.js 上的内容";
    case "remote-missing":
      return "远端页面已不存在，未自动重建或覆盖";
    case "remote-hash-unknown":
    case "legacy-remote-hash-unknown":
      return "无法读取远端内容哈希，未覆盖已有页面";
    case "both-changed":
      return "本地和远端都已修改，已阻止覆盖";
    case "unresolved-pending":
      return "上次冲突或远端变更尚未解决，已阻止覆盖";
    case "adopt-existing":
      return "Wiki.js 上已有此路径的页面，且没有可靠同步基线，未覆盖";
    case "create":
      return "将新建页面";
    case "claimed-local":
      return "已确认以本地为准，将推送到 Wiki.js";
    case "missing-local-hash":
      return "无法计算本地内容哈希";
    default:
      return plan.reason ?? "";
  }
}

export function blockedConflictResult(localPath: string, remotePath: string, others: string[]): SyncItemResult {
  const othersText = others.filter((path) => path !== localPath).join("、");
  return {
    localPath,
    wikiPath: remotePath,
    action: "conflict",
    message: `与其他笔记映射到同一站点、路径和语言，已阻止同步${othersText ? `：${othersText}` : ""}`,
  };
}

export function identityForNote(
  identity: DocumentIdentity | null,
  fallback: DocumentIdentity,
): DocumentIdentity {
  return identity ?? fallback;
}
