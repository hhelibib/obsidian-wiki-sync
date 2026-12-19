import type { WikiPageFields, WikiPluginProperties } from "../types/metadata";

/**
 * Unified Base snapshot model (ISSUE-090-042 / design 07).
 * Push and Pull share this shape. Only advanced after a successful commit.
 */
export interface SyncBaseSnapshot {
  siteId: string;
  documentId: string;
  mappingId?: string;
  pageKey: string;
  locale: string;
  versionCode?: string;
  contentHash: string;
  /** Normalized content used to compute contentHash. */
  normalizedContent: string;
  pluginProperties: WikiPluginProperties;
  obsidianProperties: Record<string, unknown>;
  wikiPageFields: WikiPageFields;
  remoteRevisionId?: string;
  remotePageId?: string;
  localPath?: string;
  remotePath?: string;
  capturedAt: number;
  /** False for legacy snapshots whose property baselines were not recorded. */
  propertyBaselineKnown?: boolean;
  /** Opaque id when persisted in a store. */
  id?: string;
}

export function syncBaseSnapshotKey(snapshot: Pick<SyncBaseSnapshot, "siteId" | "documentId" | "pageKey" | "locale" | "versionCode">): string {
  return `${snapshot.siteId}::${snapshot.documentId}::${snapshot.versionCode ?? ""}::${snapshot.pageKey}::${snapshot.locale}`;
}
