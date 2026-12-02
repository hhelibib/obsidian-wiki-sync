import {
  type MappingConflict,
  type MappingSource,
  type MappingStrategy,
  type SyncTargetIssue,
  type WikiMappingConfig,
} from "../types";
import {
  isNoteInMappingScope,
  noteToMappingRequest,
  resolveSyncTargets,
  type SyncNoteInput,
} from "../sync/resolve-targets";

export type { SyncNoteInput };
export { isNoteInMappingScope, noteToMappingRequest };

export interface PreviewNoteInput extends SyncNoteInput {}

export interface MappingPreviewRow {
  localPath: string;
  remotePath: string;
  siteId: string;
  locale: string;
  version: string;
  documentId: string;
  pageKey: string;
  strategy: MappingStrategy;
  source: MappingSource;
  title?: string;
  status: "mapped" | "conflict" | "invalid";
  issue?: SyncTargetIssue;
  message?: string;
  conflictWith?: string[];
}

export interface MappingPreviewResult {
  /** In-scope notes that do not share a remote target with another note and have no planner issue. */
  items: MappingPreviewRow[];
  conflicts: MappingConflict[];
  /** All in-scope rows, including conflicts and invalid targets, in input order. */
  rows: MappingPreviewRow[];
  scopedCount: number;
  skippedCount: number;
}

export interface VaultMappingPreview extends MappingPreviewResult {
  config: WikiMappingConfig;
  configPath: string | null;
  configFound: boolean;
  configError?: string;
}

/**
 * Compute a read-only mapping preview from notes and project config.
 * Uses the same resolver as live sync. Does not contact Wiki.js and does not write files.
 */
export function buildMappingPreview(notes: PreviewNoteInput[], config: WikiMappingConfig): MappingPreviewResult {
  const resolved = resolveSyncTargets(notes, config);
  const rows: MappingPreviewRow[] = resolved.rows.map((target) => {
    const row: MappingPreviewRow = {
      localPath: target.localPath,
      remotePath: target.remotePath,
      siteId: target.siteId,
      locale: target.locale,
      version: target.version,
      documentId: target.documentId,
      pageKey: target.pageKey,
      strategy: target.strategy,
      source: target.source,
      status: target.issue === "mapping-conflict" ? "conflict" : target.issue ? "invalid" : "mapped",
    };
    if (target.title) row.title = target.title;
    if (target.conflictWith) row.conflictWith = target.conflictWith;
    if (target.issue) row.issue = target.issue;
    if (target.message) row.message = target.message;
    return row;
  });

  return {
    items: rows.filter((row) => row.status === "mapped"),
    conflicts: resolved.conflicts,
    rows,
    scopedCount: resolved.rows.length,
    skippedCount: resolved.skippedCount,
  };
}

export function mappingSourceLabel(source: MappingSource): string {
  switch (source) {
    case "explicit-path":
      return "显式路径";
    case "rule":
      return "页面规则";
    case "collection":
      return "目录映射";
    case "default":
      return "默认规则";
  }
}
