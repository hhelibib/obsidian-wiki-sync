import {
  ALLOWED_REVIEW_TRANSITIONS,
  REVIEW_STATUSES,
  type GitWorkflowHook,
  type ReviewBatch,
  type ReviewItem,
  type ReviewStatus,
  type SyncOperator,
} from "../types/collaboration";
import { gitIsRequiredToPublish } from "./git-hooks";

export function canTransitionReview(from: ReviewStatus, to: ReviewStatus): boolean {
  if (from === to) return true;
  return ALLOWED_REVIEW_TRANSITIONS[from].includes(to);
}

export function parseReviewStatus(value: unknown, fallback: ReviewStatus = "draft"): ReviewStatus {
  const text = typeof value === "string" ? value.trim() : "";
  if ((REVIEW_STATUSES as readonly string[]).includes(text)) return text as ReviewStatus;
  return fallback;
}

/**
 * Gate a publish against optional review and an optional Git hook.
 * Git is never required unless a hook explicitly sets requireForPublish.
 * Existing notes with requireReview=false can still publish.
 */
export function canPublishWithReview(input: {
  requireReview?: boolean;
  reviewStatus?: ReviewStatus;
  batch?: ReviewBatch;
  gitHook?: GitWorkflowHook;
}): { allowed: boolean; reason: string } {
  if (gitIsRequiredToPublish(input.gitHook)) {
    return { allowed: false, reason: "git-required" };
  }
  if (!input.requireReview) {
    return { allowed: true, reason: "review-not-required" };
  }
  if (input.batch) {
    if (input.batch.stale) return { allowed: false, reason: "batch-stale" };
    if (input.batch.status === "approved") {
      const missingHash = input.batch.items.some((item) => !item.approvedHash && !item.submittedHash);
      if (missingHash) return { allowed: false, reason: "batch-missing-hash" };
      return { allowed: true, reason: "batch-approved" };
    }
    if (input.batch.status === "published") return { allowed: true, reason: "batch-already-published" };
    return { allowed: false, reason: `batch-${input.batch.status}` };
  }
  if (input.reviewStatus === "approved") return { allowed: true, reason: "item-approved" };
  return { allowed: false, reason: `item-${input.reviewStatus ?? "draft"}` };
}

export function createReviewBatch(input: {
  id: string;
  documentId?: string;
  versionId?: string;
  locales?: string[];
  items: Array<Omit<ReviewItem, "reviewStatus"> & { reviewStatus?: ReviewStatus }>;
  requestedBy?: SyncOperator;
  at?: number;
  manifestRevision?: string;
}): ReviewBatch {
  if (!input.id.trim()) throw new Error("审核批次 id 不能为空");
  if (input.items.length === 0) throw new Error("审核批次没有页面");
  const requestedAt = input.at ?? Date.now();
  const batch: ReviewBatch = {
    id: input.id.trim(),
    items: input.items.map((item) => ({
      ...item,
      reviewStatus: item.reviewStatus ?? "pending-review",
    })),
    status: "pending-review",
    requestedAt,
    submittedAt: requestedAt,
  };
  if (input.documentId) batch.documentId = input.documentId;
  if (input.versionId) batch.versionId = input.versionId;
  if (input.locales && input.locales.length > 0) batch.locales = input.locales;
  if (input.requestedBy) batch.requestedBy = input.requestedBy;
  if (input.manifestRevision) batch.manifestRevision = input.manifestRevision;
  return batch;
}

export function decideReviewBatch(
  batch: ReviewBatch,
  decision: "approved" | "rejected",
  reviewer: SyncOperator,
  comment?: string,
  at?: number,
): ReviewBatch {
  if (batch.status !== "pending-review") {
    throw new Error(`批次 ${batch.id} 当前是 ${batch.status}，不能再审核`);
  }
  return {
    ...batch,
    status: decision,
    reviewedBy: reviewer,
    reviewedAt: at ?? Date.now(),
    stale: false,
    ...(comment ? { comment } : {}),
    items: batch.items.map((item) => {
      const next: ReviewItem = {
        ...item,
        reviewStatus: decision,
        stale: false,
      };
      delete next.staleReason;
      if (decision === "approved" && item.submittedHash) next.approvedHash = item.submittedHash;
      return next;
    }),
  };
}

/** A failed publish leaves the batch approved so it can be retried without a new review. */
export function completeReviewedPublish(batch: ReviewBatch, succeeded: boolean, at?: number): ReviewBatch {
  if (batch.status !== "approved" && batch.status !== "published") {
    throw new Error(`批次 ${batch.id} 尚未批准，不能标记为已发布`);
  }
  if (batch.stale) {
    throw new Error(`批次 ${batch.id} 的内容已过期，不能标记为已发布，请重新提交审核`);
  }
  if (!succeeded) return { ...batch, status: "approved" };
  return {
    ...batch,
    status: "published",
    reviewedAt: batch.reviewedAt ?? at ?? Date.now(),
    items: batch.items.map((item) => ({ ...item, reviewStatus: "published" })),
  };
}
