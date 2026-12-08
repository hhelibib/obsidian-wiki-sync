/**
 * 0.9.0 document identity types (ISSUE-090-040).
 * documentId is stable identity; paths are location only.
 */

export type IdentityResolutionStatus =
  | "resolved"
  | "unclaimed"
  | "ambiguous"
  | "conflict"
  | "needs-version-initialization";

export interface IdentityBinding {
  siteId: string;
  documentId: string;
  locale: string;
  pageKey?: string;
  localPath?: string;
  remotePath?: string;
  remotePageId?: string;
  versionCode?: string;
}

export interface IdentityCandidate {
  source: "documentId" | "remotePageId" | "binding" | "path";
  binding: IdentityBinding;
}

export interface IdentityResolution {
  status: IdentityResolutionStatus;
  /** Present when status is resolved (and optionally when needs-version-initialization with known documentId). */
  identity?: {
    siteId: string;
    documentId: string;
    locale: string;
    pageKey: string;
    versionCode?: string;
    localPath?: string;
    remotePath?: string;
    remotePageId?: string;
  };
  candidates: IdentityCandidate[];
  message: string;
}
