import type { DocumentSyncState } from "../sync/state";
import { evaluatePushVersionGate } from "../documents/version-code";
import type { DeletionPlanItem, DeletionStatus } from "./types";

export interface BuildDeletionPlanInput {
  state: DocumentSyncState;
  /** Fresh remote hash observed right before planning. */
  observedRemoteHash?: string | null;
  /** Remote versionCode parsed from remote content metadata, if any. */
  remoteVersionCode?: string | null;
  claimed: boolean;
}

export function buildDeletionPlanItem(input: BuildDeletionPlanInput): DeletionPlanItem {
  const { state } = input;
  const base: Omit<DeletionPlanItem, "status" | "message" | "selected"> = {
    siteId: state.siteId,
    localPath: state.localPath,
    remotePath: state.remotePath,
    remotePageId: state.remotePageId || "",
    locale: state.locale,
    documentId: state.documentId,
    pageKey: state.pageKey,
    versionCode: state.versionCode,
    baselineRemoteHash: state.remoteHash || state.baseHash,
    observedRemoteHash: input.observedRemoteHash ?? undefined,
  };

  if (!input.claimed || !state.remotePageId) {
    return finish(base, "blocked-unclaimed", "只能删除插件已认领并明确映射的远端页面", false);
  }
  if (!state.remotePageId.trim()) {
    return finish(base, "blocked-missing-remote", "缺少远端 Page ID，拒绝按路径模糊删除", false);
  }

  const baseline = (state.remoteHash || state.baseHash || "").trim();
  const observed = (input.observedRemoteHash ?? "").trim();
  if (!baseline) {
    return finish(base, "blocked-missing-hash", "缺少可靠基线 Hash，禁止删除", false);
  }
  if (!observed) {
    return finish(base, "blocked-missing-hash", "未能读取本次远端 Hash，禁止删除", false);
  }
  if (observed !== baseline) {
    return finish(base, "blocked-hash-mismatch", "远端内容与基线不一致，禁止自动删除，请人工复核", false);
  }

  if (state.versionCode || input.remoteVersionCode) {
    const gate = evaluatePushVersionGate({
      localVersion: state.versionCode,
      remoteVersion: input.remoteVersionCode ?? state.versionCode,
      scope: {
        siteId: state.siteId,
        documentId: state.documentId,
        pageKey: state.pageKey,
        locale: state.locale,
      },
    });
    if (!gate.ok && (gate.code === "downgrade-blocked" || gate.code === "invalid-local")) {
      return finish(base, "blocked-version", gate.message, false);
    }
  }

  return finish(base, "pending-confirm", "已生成删除预览，等待用户确认", true);
}

function finish(
  base: Omit<DeletionPlanItem, "status" | "message" | "selected">,
  status: DeletionStatus,
  message: string,
  selected: boolean,
): DeletionPlanItem {
  return { ...base, status, message, selected };
}
