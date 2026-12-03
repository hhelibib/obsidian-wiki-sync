import { baselineFromRecord, decideSync } from "./planner";
import { findRecordForNote } from "./record-lookup";
import type { DocumentIdentity, PageRecord, PageSyncStatus, ResolvedSyncTarget, SyncPlanItem } from "../types";

export interface SyncPlanLocalState {
  localPath: string;
  localHash?: string;
  identity: DocumentIdentity;
  remotePath: string;
  siteId: string;
  previousStatus?: PageSyncStatus;
  remotePageIdHint?: string;
}

export interface SyncPlanRemoteState {
  exists: boolean;
  remoteHash?: string | null;
  inspected: boolean;
}

export interface BuildSyncPlanInput {
  locals: SyncPlanLocalState[];
  remotes: Record<string, SyncPlanRemoteState>;
  records: Record<string, PageRecord>;
  builtAt?: number;
}

export interface SyncPlan {
  builtAt: number;
  items: SyncPlanItem[];
  /** True when at least one page was not checked against Wiki.js. */
  remoteUnchecked: number;
}

export function planItemKey(siteId: string, localPath: string): string {
  return `${siteId}::${localPath.replace(/\\/g, "/")}`;
}

/**
 * Pure, read-only sync plan. Preview and execution must call this with the
 * same targets, hashes, remote snapshots and baselines.
 */
export function buildSyncPlan(input: BuildSyncPlanInput): SyncPlan {
  const items: SyncPlanItem[] = [];
  let remoteUnchecked = 0;
  const occupiedPaths = input.locals.map((item) => item.localPath);
  for (const local of input.locals) {
    const found = findRecordForNote(input.records, {
      localPath: local.localPath,
      siteId: local.siteId,
      identity: local.identity,
      remotePath: local.remotePath,
      remotePageId: local.remotePageIdHint,
      occupiedPaths,
    });
    const record = found?.record ?? input.records[local.localPath];
    const remote = input.remotes[planItemKey(local.siteId, local.localPath)];
    if (!remote || !remote.inspected) {
      remoteUnchecked += 1;
      items.push({
        identity: local.identity,
        localPath: local.localPath,
        remotePath: local.remotePath,
        action: "error",
        localHash: local.localHash,
        reason: "remote-unchecked",
      });
      continue;
    }
    items.push(
      decideSync({
        identity: local.identity,
        localPath: local.localPath,
        remotePath: local.remotePath,
        localHash: local.localHash,
        remoteHash: remote.remoteHash,
        remoteExists: remote.exists,
        baseline: baselineFromRecord(record, local.siteId),
        previousStatus: local.previousStatus ?? record?.status,
      }),
    );
  }
  return { builtAt: input.builtAt ?? Date.now(), items, remoteUnchecked };
}

export function describeSyncPlanItem(item: SyncPlanItem): string {
  switch (item.action) {
    case "create":
      return "将新建远端页面";
    case "update":
      return "将更新远端页面";
    case "skip":
      return "跳过（两端相对基线未变化）";
    case "conflict":
      return "冲突，已阻止覆盖";
    case "adopt":
      return "远端已有页面但缺少可靠基线，需认领";
    case "remote-changed":
      return "远端已变化，已阻止覆盖";
    case "error":
      return item.reason === "remote-unchecked" ? "未检查远端，不能当作可发布" : (item.reason ?? "规划失败");
    default:
      return item.action;
  }
}

export function targetsToPlanLocals(targets: ResolvedSyncTarget[], hashes: Record<string, string>, records: Record<string, PageRecord>): SyncPlanLocalState[] {
  return targets.map((target) => ({
    localPath: target.localPath,
    localHash: hashes[target.localPath],
    identity: target.identity,
    remotePath: target.remotePath,
    siteId: target.siteId,
    previousStatus: records[target.localPath]?.status,
    remotePageIdHint: records[target.localPath]?.remotePageId,
  }));
}
