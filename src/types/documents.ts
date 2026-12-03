/**
 * Technical document collections and version manifests stored under
 * `.wiki-sync/documents/<id>.yaml`. This is project mapping metadata, not
 * device-private sync state and not Wiki.js page history.
 */

export const VERSION_STATUSES = ["draft", "active", "maintenance", "deprecated", "archived"] as const;
export type VersionStatus = (typeof VERSION_STATUSES)[number];

export const LOCALE_PUBLISH_STATUSES = ["unpublished", "draft", "published", "failed"] as const;
export type LocalePublishStatus = (typeof LOCALE_PUBLISH_STATUSES)[number];

/** One locale of a version-managed page. Translations share `pageKey`. */
export interface VersionPageLocale {
  locale: string;
  localPath: string;
  remotePath: string;
  stale: boolean;
  staleSince?: number;
  sourceLocale?: string;
}

/** A logical page within one technical version. Locales share `pageKey`. */
export interface VersionPage {
  pageKey: string;
  locales: Record<string, VersionPageLocale>;
}

/** Publish snapshot for one locale of a version, shown in the version UI. */
export interface VersionLocaleState {
  locale: string;
  localRoot?: string;
  stale: boolean;
  staleSince?: number;
  sourceLocale?: string;
  publishStatus: LocalePublishStatus;
  publishedAt?: number;
  lastError?: string;
  owner?: string;
}

export interface DocumentVersion {
  id: string;
  status: VersionStatus;
  createdAt: number;
  copiedFrom?: string;
  localRoot?: string;
  remoteRoot?: string;
  releaseNotesPageKey?: string;
  changeRecordRoot?: string;
  breakingChangesPageKey?: string;
  migrationPageKey?: string;
  locales: Record<string, VersionLocaleState>;
  pages: VersionPage[];
}

/**
 * Manifest for one technical document collection.
 * `defaultVersion` is the official version after a successful publish only.
 */
export interface DocumentManifest {
  schemaVersion: number;
  documentId: string;
  title?: string;
  defaultVersion?: string;
  pendingDefaultVersion?: string;
  sourceLocale?: string;
  owner?: string;
  localeOwners?: Record<string, string>;
  locales: string[];
  versions: DocumentVersion[];
}

export const DEFAULT_DOCUMENT_SCHEMA_VERSION = 1;

export const ALLOWED_STATUS_TRANSITIONS: Record<VersionStatus, VersionStatus[]> = {
  draft: ["active", "archived"],
  active: ["maintenance", "deprecated", "archived"],
  maintenance: ["active", "deprecated", "archived"],
  deprecated: ["maintenance", "archived"],
  archived: ["deprecated"],
};
