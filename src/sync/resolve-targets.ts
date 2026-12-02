import { MAX_WIKI_PATH_LENGTH } from "../content/paths";
import { MappingResolver, matchesDocumentRoot, matchesMappingRule } from "../mapping/resolver";
import {
  buildDocumentIdentity,
  legacyDocumentIdentity,
  migrateLegacyFrontmatter,
  type MappingConflict,
  type MappingRequest,
  type ResolvedSyncTarget,
  type SyncTargetIssue,
  type WikiMappingConfig,
  type WikiNoteMeta,
} from "../types";

export interface SyncNoteInput {
  localPath: string;
  frontmatter?: Record<string, unknown> | null;
  /** Used when frontmatter has no path, for example a version manifest remotePath. */
  pathHint?: string;
}

export interface ResolveSyncTargetsResult {
  /** In-scope notes that are ready to execute (no mapping/planner issue). */
  targets: ResolvedSyncTarget[];
  /** In-scope notes blocked by a mapping or planner issue. */
  blocked: ResolvedSyncTarget[];
  /** All in-scope targets, including blocked ones, in input order. */
  rows: ResolvedSyncTarget[];
  conflicts: MappingConflict[];
  skippedCount: number;
}

export function isNoteInMappingScope(
  localPath: string,
  meta: WikiNoteMeta,
  config: WikiMappingConfig,
  pathHint?: string,
): boolean {
  if (meta.path?.trim() || pathHint?.trim()) return true;
  const path = localPath.replace(/\\/g, "/");
  if (config.rules.some((rule) => matchesMappingRule(rule.match, path))) return true;
  return config.documents.some((document) => matchesDocumentRoot(document.localRoot, path));
}

export function noteToMappingRequest(note: SyncNoteInput): MappingRequest {
  const meta = migrateLegacyFrontmatter(note.frontmatter);
  const request: MappingRequest = { localPath: note.localPath };
  const path = meta.path || note.pathHint?.trim();
  if (path) request.wikiPath = path;
  if (meta.locale) request.locale = meta.locale;
  if (meta.version) request.version = meta.version;
  return request;
}

/**
 * Resolve vault notes to sync targets using the same rules as mapping preview.
 * Explicit wiki.path / wikiPath wins over rules and document collections.
 */
export function resolveSyncTargets(notes: SyncNoteInput[], config: WikiMappingConfig): ResolveSyncTargetsResult {
  const scoped: SyncNoteInput[] = [];
  let skippedCount = 0;
  for (const note of notes) {
    const meta = migrateLegacyFrontmatter(note.frontmatter);
    if (isNoteInMappingScope(note.localPath, meta, config, note.pathHint)) scoped.push(note);
    else skippedCount += 1;
  }

  const resolver = new MappingResolver(config);
  const batch = resolver.resolveAll(scoped.map(noteToMappingRequest));
  const conflictByPath = new Map<string, MappingConflict>();
  for (const conflict of batch.conflicts) {
    for (const localPath of conflict.localPaths) conflictByPath.set(localPath, conflict);
  }

  const rows: ResolvedSyncTarget[] = scoped.map((note) => targetFromNote(note, resolver, conflictByPath));
  return {
    targets: rows.filter((row) => !row.issue),
    blocked: rows.filter((row) => Boolean(row.issue)),
    rows,
    conflicts: batch.conflicts,
    skippedCount,
  };
}

export function groupTargetsBySite(targets: ResolvedSyncTarget[]): Map<string, ResolvedSyncTarget[]> {
  const groups = new Map<string, ResolvedSyncTarget[]>();
  for (const target of targets) {
    const group = groups.get(target.siteId);
    if (group) group.push(target);
    else groups.set(target.siteId, [target]);
  }
  return groups;
}

export function issueMessage(issue: SyncTargetIssue, extras?: { conflictWith?: string[]; message?: string }): string {
  switch (issue) {
    case "mapping-conflict": {
      const others = (extras?.conflictWith ?? []).join("、");
      return `与其他笔记映射到同一站点、路径和语言，已阻止同步${others ? `：${others}` : ""}`;
    }
    case "missing-path":
      return "没有可用的 Wiki 路径，未同步";
    case "missing-site":
      return "没有可用的站点 ID，未同步";
    case "path-too-long":
      return "wikiPath 超过 255 个字符";
    case "invalid-locale":
      return extras?.message || "语言无效，未同步";
  }
}

function targetFromNote(
  note: SyncNoteInput,
  resolver: MappingResolver,
  conflictByPath: Map<string, MappingConflict>,
): ResolvedSyncTarget {
  const meta = migrateLegacyFrontmatter(note.frontmatter);
  const mapping = resolver.resolve(noteToMappingRequest(note));
  const identity =
    buildDocumentIdentity({
      ...meta,
      path: mapping.remotePath,
      locale: mapping.locale,
      version: meta.version || mapping.version,
    }, mapping.locale) ?? legacyDocumentIdentity(note.localPath, mapping.remotePath);

  const conflict = conflictByPath.get(note.localPath);
  const target: ResolvedSyncTarget = {
    localPath: note.localPath,
    siteId: mapping.siteId,
    remotePath: mapping.remotePath,
    locale: mapping.locale,
    documentId: identity.documentId,
    version: identity.version,
    pageKey: identity.pageKey,
    source: mapping.source,
    strategy: mapping.strategy,
    identity,
  };
  if (meta.title) target.title = meta.title;

  const issue = issueFor(target, conflict);
  if (issue) {
    target.issue = issue;
    if (conflict) {
      target.conflictWith = conflict.localPaths.filter((path) => path !== note.localPath);
    }
    target.message = issueMessage(issue, { conflictWith: target.conflictWith });
  }
  return target;
}

function issueFor(target: ResolvedSyncTarget, conflict: MappingConflict | undefined): SyncTargetIssue | undefined {
  if (conflict) return "mapping-conflict";
  if (!target.remotePath) return "missing-path";
  if (target.remotePath.length > MAX_WIKI_PATH_LENGTH) return "path-too-long";
  if (!target.siteId) return "missing-site";
  return undefined;
}
