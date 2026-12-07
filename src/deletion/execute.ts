import { WikiHttpError } from "../api/http-client";
import type { DeletionPlanItem, DeletionRecord, DeletionTombstone } from "./types";

export interface DeletePageClient {
  deletePage(siteId: string, pageId: string): Promise<void>;
  getPage?(siteId: string, pageId: string): Promise<{ id: string } | null>;
}

/**
 * Execute a confirmed deletion. Idempotent: 404 after a prior delete counts as already-absent.
 * Never deletes the local file.
 */
export async function executeDeletion(input: {
  plan: DeletionPlanItem;
  client: DeletePageClient;
  operatorLabel?: string;
  now?: number;
  previousAttempts?: number;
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
      try {
        const stillThere = await input.client.getPage(input.plan.siteId, input.plan.remotePageId);
        if (!stillThere) {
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
      } catch {
        // fall through
      }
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
