/** Operator recorded on sync history. Never includes a token or other secret. */
export interface SyncOperator {
  name: string;
  userId?: string;
  email?: string;
}

export const REVIEW_STATUSES = ["draft", "pending-review", "approved", "rejected", "published"] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];

export const ALLOWED_REVIEW_TRANSITIONS: Record<ReviewStatus, ReviewStatus[]> = {
  draft: ["pending-review"],
  "pending-review": ["approved", "rejected"],
  approved: ["published", "pending-review"],
  rejected: ["pending-review", "draft"],
  published: ["pending-review", "draft"],
};

export interface PageOwnership {
  pageOwner?: string;
  languageOwner?: string;
  localeOwners?: Record<string, string>;
}

export interface ReviewItem {
  localPath: string;
  pageKey?: string;
  locale?: string;
  reviewStatus: ReviewStatus;
  owner?: string;
  languageOwner?: string;
  /** Canonical content hash recorded when the batch was submitted. */
  submittedHash?: string;
  /** Hash that a reviewer approved. Publishing is blocked if the file no longer matches. */
  approvedHash?: string;
  stale?: boolean;
  staleReason?: string;
}

export type ReviewBatchStatus = "pending-review" | "approved" | "rejected" | "published";

export interface ReviewBatch {
  id: string;
  documentId?: string;
  versionId?: string;
  locales?: string[];
  items: ReviewItem[];
  status: ReviewBatchStatus;
  requestedBy?: SyncOperator;
  reviewedBy?: SyncOperator;
  requestedAt: number;
  /** Same instant as requestedAt for a new batch; kept explicit for the review lock. */
  submittedAt?: number;
  reviewedAt?: number;
  comment?: string;
  /** Hash of the version page list (paths, locales, page keys) at submit time. */
  manifestRevision?: string;
  stale?: boolean;
  staleReason?: string;
}

/**
 * Optional Git branch/PR extension point. Publishing does not require Git
 * unless a caller explicitly enables `requireForPublish`.
 */
export interface GitWorkflowHook {
  enabled: boolean;
  requireForPublish?: boolean;
  createBranch?: (input: { branch: string; message?: string }) => Promise<void> | void;
  openPullRequest?: (input: { branch: string; title: string; body?: string }) => Promise<void> | void;
}

export const reservedGitWorkflow: GitWorkflowHook = { enabled: false };

export const RECOMMENDED_PUBLISH_FLOW = ["local-preview", "wiki-draft", "review", "published"] as const;
export type CollaborationStage = (typeof RECOMMENDED_PUBLISH_FLOW)[number];
