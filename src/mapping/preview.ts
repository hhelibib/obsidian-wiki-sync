import {
  buildDocumentIdentity,
  migrateLegacyFrontmatter,
  type MappingConflict,
  type MappingRequest,
  type MappingSource,
  type MappingStrategy,
  type WikiMappingConfig,
  type WikiNoteMeta,
} from "../types";
import { MappingResolver, matchesDocumentRoot, matchesMappingRule } from "./resolver";

export interface PreviewNoteInput {
  localPath: string;
  frontmatter?: Record<string, unknown> | null;
}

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
  status: "mapped" | "conflict";
  conflictWith?: string[];
}

export interface MappingPreviewResult {
  /** In-scope notes that do not share a remote target with another note. */
  items: MappingPreviewRow[];
  conflicts: MappingConflict[];
  /** All in-scope rows, including conflicts, in input order. */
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

export function isNoteInMappingScope(localPath: string, meta: WikiNoteMeta, config: WikiMappingConfig): boolean {
  if (meta.path?.trim()) return true;
  const path = localPath.replace(/\\/g, "/");
  if (config.rules.some((rule) => matchesMappingRule(rule.match, path))) return true;
  return config.documents.some((document) => matchesDocumentRoot(document.localRoot, path));
}

export function noteToMappingRequest(note: PreviewNoteInput): MappingRequest {
  const meta = migrateLegacyFrontmatter(note.frontmatter);
  const request: MappingRequest = { localPath: note.localPath };
  if (meta.path) request.wikiPath = meta.path;
  if (meta.locale) request.locale = meta.locale;
  if (meta.version) request.version = meta.version;
  return request;
}

/**
 * Compute a read-only mapping preview from notes and project config.
 * Does not contact Wiki.js and does not write files.
 */
export function buildMappingPreview(notes: PreviewNoteInput[], config: WikiMappingConfig): MappingPreviewResult {
  const scoped: PreviewNoteInput[] = [];
  let skippedCount = 0;
  for (const note of notes) {
    const meta = migrateLegacyFrontmatter(note.frontmatter);
    if (isNoteInMappingScope(note.localPath, meta, config)) scoped.push(note);
    else skippedCount += 1;
  }

  const resolver = new MappingResolver(config);
  const batch = resolver.resolveAll(scoped.map(noteToMappingRequest));
  const conflictByPath = new Map<string, MappingConflict>();
  for (const conflict of batch.conflicts) {
    for (const localPath of conflict.localPaths) conflictByPath.set(localPath, conflict);
  }

  const rows: MappingPreviewRow[] = scoped.map((note) => {
    const meta = migrateLegacyFrontmatter(note.frontmatter);
    const mapping = resolver.resolve(noteToMappingRequest(note));
    const identity = buildDocumentIdentity({
      ...meta,
      path: mapping.remotePath,
      locale: mapping.locale,
      version: meta.version || mapping.version,
    });
    const conflict = conflictByPath.get(note.localPath);
    const row: MappingPreviewRow = {
      localPath: note.localPath,
      remotePath: mapping.remotePath,
      siteId: mapping.siteId,
      locale: mapping.locale,
      version: identity?.version ?? mapping.version,
      documentId: identity?.documentId ?? "",
      pageKey: identity?.pageKey ?? "",
      strategy: mapping.strategy,
      source: mapping.source,
      status: conflict ? "conflict" : "mapped",
    };
    if (meta.title) row.title = meta.title;
    if (conflict) row.conflictWith = conflict.localPaths.filter((path) => path !== note.localPath);
    return row;
  });

  return {
    items: rows.filter((row) => row.status === "mapped"),
    conflicts: batch.conflicts,
    rows,
    scopedCount: scoped.length,
    skippedCount,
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
