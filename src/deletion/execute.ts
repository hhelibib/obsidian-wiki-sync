import { WikiHttpError } from "../api/http-client";
import type { DeletionPageProbe, DeletionPlanItem, DeletionRecord, DeletionTombstone } from "./types";

export interface DeletePageClient {
  deletePage(siteId: string, pageId: string): Promise<void>;
  /**
   * Probe remote page. Must distinguish not-found from other errors.
   * Prefer returning DeletionPageProbe; legacy `{id}|null` is accepted only when
   * callers already map non-404 errors to thrown exceptions.
   */
  getPage?(siteId: string, pageId: string): Promise<DeletionPageProbe | { id: string } | null>;
}

export interface DeletionRevalidateSnapshot {
  remotePageId: string;
  remotePath: string;
  locale: string;
  documentId?: string;
  pageKey?: string;
  versionCode?: string | null;
  contentHash: string;
}

/**
 * Execute a confirmed deletion. Idempotent: 404 after a prior delete counts as already-absent.
 * Never deletes the local file.
 *
 * When `revalidate` is provided, GET+compare runs before DELETE (P1-04).
 * Post-DELETE probes must not treat non-404 errors as absence (P1-05).
 */
export async function executeDeletion(input: {
  plan: DeletionPlanItem;
  client: DeletePageClient;
  operatorLabel?: string;
  now?: number;
  previousAttempts?: number;
  /** Fresh observation immediately before DELETE; when omitted, only post-check uses getPage. */
  revalidate?: DeletionRevalidateSnapshot;
}): Promise<DeletionRecord> {
  const now = input.now ?? Date.now();
  const attempts = (input.previousAttempts ?? 0) + 1;
  const id = `del:${input.plan.siteId}:${input.plan.remotePageId}:${now}`;

  if (!input.plan.selected || input.plan.status !== "pending-confirm") {
    return {
      id,
      plan: { ...input.plan, status: input.plan.status === "pending-confirm" ? "failed" : input.plan.status },
      createdAt: now,
      finishedAt: now,
      lastError: input.plan.message || "删除计划未处于可确认状态",
      attempts,
    };
  }

  if (input.revalidate) {
    const blocked = compareRevalidate(input.plan, input.revalidate);
    if (blocked) {
      return {
        id,
        plan: { ...input.plan, status: blocked.status, message: blocked.message, selected: false },
        createdAt: now,
        confirmedAt: now,
        finishedAt: now,
        lastError: blocked.message,
        attempts,
      };
    }
  }

  try {
    await input.client.deletePage(input.plan.siteId, input.plan.remotePageId);
    const tombstone = makeTombstone(input.plan, now, input.operatorLabel, "deleted");
    return {
      id,
      plan: { ...input.plan, status: "deleted", message: "远端页面已删除；本地文件保留" },
      createdAt: now,
      confirmedAt: now,
      finishedAt: now,
      tombstone,
      attempts,
    };
  } catch (error) {
    if (error instanceof WikiHttpError && error.status === 404) {
      const tombstone = makeTombstone(input.plan, now, input.operatorLabel, "already-absent");
      return {
        id,
        plan: { ...input.plan, status: "already-absent", message: "远端页面已不存在，记为幂等成功" },
        createdAt: now,
        confirmedAt: now,
        finishedAt: now,
        tombstone,
        attempts,
      };
    }
    if (input.client.getPage && error instanceof WikiHttpError && (error.status >= 500 || error.status === 0)) {
      const probe = await normalizeProbe(
        input.client.getPage(input.plan.siteId, input.plan.remotePageId),
      );
      if (probe.kind === "not-found") {
        const tombstone = makeTombstone(input.plan, now, input.operatorLabel, "already-absent");
        return {
          id,
          plan: { ...input.plan, status: "already-absent", message: "删除结果不确定，复查后远端已不存在" },
          createdAt: now,
          confirmedAt: now,
          finishedAt: now,
          tombstone,
          attempts,
        };
      }
      if (probe.kind === "exists") {
        return {
          id,
          plan: {
            ...input.plan,
            status: "failed",
            message: "删除请求失败且复查确认远端页面仍存在",
          },
          createdAt: now,
          confirmedAt: now,
          finishedAt: now,
          lastError: error instanceof Error ? error.message : String(error),
          attempts,
        };
      }
      // probe.kind === "error"
      return {
        id,
        plan: {
          ...input.plan,
          status: "outcome-unknown",
          message: `删除结果不确定：复查失败（${probe.message}）`,
        },
        createdAt: now,
        confirmedAt: now,
        finishedAt: now,
        lastError: probe.message,
        attempts,
      };
    }
    return {
      id,
      plan: { ...input.plan, status: "failed", message: error instanceof Error ? error.message : String(error) },
      createdAt: now,
      confirmedAt: now,
      finishedAt: now,
      lastError: error instanceof Error ? error.message : String(error),
      attempts,
    };
  }
}

function compareRevalidate(
  plan: DeletionPlanItem,
  snap: DeletionRevalidateSnapshot,
): { status: DeletionPlanItem["status"]; message: string } | null {
  if (!snap.contentHash || !snap.contentHash.trim()) {
    return { status: "blocked-missing-hash", message: "确认前复查未能读取远端 Hash，已中止删除" };
  }
  if (snap.remotePageId !== plan.remotePageId) {
    return { status: "blocked-identity-changed", message: "确认前远端 Page ID 已变化，请重新预览" };
  }
  if (snap.remotePath !== plan.remotePath) {
    return { status: "blocked-identity-changed", message: "确认前远端路径已变化，请重新预览" };
  }
  if (snap.locale !== plan.locale) {
    return { status: "blocked-identity-changed", message: "确认前远端 Locale 已变化，请重新预览" };
  }
  if (snap.documentId != null && plan.documentId && snap.documentId !== plan.documentId) {
    return { status: "blocked-identity-changed", message: "确认前远端 documentId 已变化，请重新预览" };
  }
  if (snap.pageKey != null && plan.pageKey && snap.pageKey !== plan.pageKey) {
    return { status: "blocked-identity-changed", message: "确认前远端 pageKey 已变化，请重新预览" };
  }
  if (
    snap.versionCode != null &&
    plan.versionCode &&
    String(snap.versionCode).trim() !== "" &&
    String(snap.versionCode) !== plan.versionCode
  ) {
    return { status: "blocked-identity-changed", message: "确认前远端 versionCode 已变化，请重新预览" };
  }
  const expected = (plan.observedRemoteHash || plan.baselineRemoteHash || "").trim();
  if (expected && snap.contentHash !== expected) {
    return { status: "blocked-hash-mismatch", message: "确认前远端正文 Hash 已变化，已中止删除，请重新预览" };
  }
  return null;
}

async function normalizeProbe(
  pending: Promise<DeletionPageProbe | { id: string } | null>,
): Promise<DeletionPageProbe> {
  try {
    const value = await pending;
    if (value == null) return { kind: "not-found" };
    if ("kind" in value) return value;
    return { kind: "exists", id: value.id };
  } catch (error) {
    if (error instanceof WikiHttpError && error.status === 404) {
      return { kind: "not-found" };
    }
    return {
      kind: "error",
      message: error instanceof Error ? error.message : String(error),
      status: error instanceof WikiHttpError ? error.status : undefined,
    };
  }
}

function makeTombstone(
  plan: DeletionPlanItem,
  deletedAt: number,
  operatorLabel: string | undefined,
  result: "deleted" | "already-absent",
): DeletionTombstone {
  return {
    siteId: plan.siteId,
    remotePageId: plan.remotePageId,
    remotePath: plan.remotePath,
    locale: plan.locale,
    documentId: plan.documentId,
    pageKey: plan.pageKey,
    versionCode: plan.versionCode,
    deletedAt,
    operatorLabel,
    result,
    localPath: plan.localPath,
  };
}

export function tombstoneKey(siteId: string, remotePageId: string): string {
  return `${siteId}::${remotePageId}`;
}
