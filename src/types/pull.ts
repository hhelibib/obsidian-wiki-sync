import type { SyncErrorCode } from "./error-codes";
export type LocaleLayout = "folder" | "suffix" | "single";

export type PullRecordStatus = "pulled" | "local-changed" | "remote-changed" | "conflict" | "remote-missing" | "error";

export interface PullRecord {
  siteId: string;
  remotePageId: string;
  remotePath: string;
  locale: string;
  localPath: string;
  lastPulledRemoteHash: string;
  lastPulledLocalHash: string;
  lastPulledAt: number;
  observedRemoteHash?: string;
  status: PullRecordStatus;
  lastError?: string;
}

export type PullAction =
  | "create-local"
  | "update-local"
  | "keep-local"
  | "skip"
  | "conflict"
  | "adopt-conflict"
  | "remote-missing"
  | "unknown"
  | "error";

export type PullResolution = "keep-local" | "overwrite-local" | "save-remote-copy" | "defer";

export interface PullPlanItem {
  siteId: string;
  remotePageId: string;
  remotePath: string;
  locale: string;
  remoteTitle?: string;
  remoteHash?: string;
  localPath: string;
  action: PullAction;
  localStatus: "missing" | "unchanged" | "local-changed" | "no-baseline" | "unreadable";
  remoteStatus: "new" | "changed" | "unchanged" | "unreadable" | "missing";
  strategy: "create-file" | "update-file" | "keep-local" | "needs-review" | "skip" | "mark-missing" | "unknown";
  reason?: string;
  /** Human-readable detail for UI (e.g. colliding remote paths). */
  message?: string;
  selected?: boolean;
  assetLinkCount?: number;
  /**
   * Snapshot of local existence at plan/preview time.
   * Executor re-checks before write; mismatch blocks the item.
   */
  plannedLocalExists?: boolean;
  /** Snapshot of local content hash at plan/preview time (when the file existed). */
  plannedLocalHash?: string;
}

export interface PullPlan {
  builtAt: number;
  siteId: string;
  locales: string[];
  remoteRoot: string;
  localRoot: string;
  localeLayout: LocaleLayout;
  mode: "folder" | "full";
  complete: boolean;
  items: PullPlanItem[];
  issues: string[];
}

export interface PullItemResult {
  localPath: string;
  remotePath?: string;
  action: "created" | "updated" | "skipped" | "conflict" | "kept" | "copied" | "remote-missing" | "error";
  message?: string;
  /** 07 §11 structured code on v2 failure paths. */
  code?: SyncErrorCode;
}

export interface PullReport {
  startedAt: number;
  finishedAt: number;
  created: number;
  updated: number;
  skipped: number;
  kept: number;
  conflicts: number;
  copied: number;
  remoteMissing: number;
  failed: number;
  incomplete: boolean;
  items: PullItemResult[];
}

export interface PullRequest {
  siteId: string;
  locales: string[];
  mode: "folder" | "full";
  remoteRoot: string;
  localRoot: string;
  localeLayout: LocaleLayout;
}
