/**
 * Frontmatter migration preview & apply (ISSUE-090-051).
 * Preview before write; conflicts require confirmation; unknown props preserved;
 * legacy wikiPath/wikiTitle are not deleted by default.
 */
import { stringify } from "yaml";
import { classifyFrontmatter } from "./frontmatter-parser";
import { planPluginPropertyFill, type RemotePluginFillInput } from "./metadata-migration";
import { toWritableWikiObject } from "./wiki-properties";
import type { ClassifiedFrontmatter, PluginPropertyFillResult } from "../types/metadata";
import type { PathMapper } from "../mapping/path-mapper";
import { isMappingError } from "../mapping/path-mapper";

export type MigrationAction =
  | "skip"
  | "migrate"
  | "confirm-required"
  | "blocked";

export interface FrontmatterMigrationItem {
  localPath: string;
  action: MigrationAction;
  mappedRemotePath?: string;
  legacyPath?: string;
  legacyTitle?: string;
  suggestedWiki: PluginPropertyFillResult["wiki"];
  diagnostics: string[];
  requiresConfirmation: boolean;
  /** Diff summary for UI. */
  changes: Array<{ field: string; from?: unknown; to?: unknown }>;
}

export interface FrontmatterMigrationPreview {
  items: FrontmatterMigrationItem[];
  migratable: number;
  confirmRequired: number;
  blocked: number;
}

export function previewFrontmatterMigration(input: {
  files: Array<{ localPath: string; markdown: string }>;
  pathMapper?: PathMapper;
  siteId?: string;
  defaults?: RemotePluginFillInput["defaults"];
}): FrontmatterMigrationPreview {
  const items: FrontmatterMigrationItem[] = [];
  for (const file of input.files) {
    items.push(previewOne(file.localPath, file.markdown, input.pathMapper, input.siteId, input.defaults));
  }
  return {
    items,
    migratable: items.filter((i) => i.action === "migrate").length,
    confirmRequired: items.filter((i) => i.action === "confirm-required").length,
    blocked: items.filter((i) => i.action === "blocked").length,
  };
}

function previewOne(
  localPath: string,
  markdown: string,
  pathMapper?: PathMapper,
  siteId?: string,
  defaults?: RemotePluginFillInput["defaults"],
): FrontmatterMigrationItem {
  const classified = classifyFrontmatter(markdown);
  let mappedRemotePath: string | undefined;
  if (pathMapper) {
    const resolved = pathMapper.resolveLocal(localPath, siteId);
    if (!isMappingError(resolved)) mappedRemotePath = resolved.remotePath;
  }

  const fill = planPluginPropertyFill(classified, {
    mappedRemotePath,
    remote: {},
    defaults,
  });

  const changes: FrontmatterMigrationItem["changes"] = [];
  if (!classified.wiki.documentId && fill.wiki.documentId) {
    changes.push({ field: "wiki.documentId", to: fill.wiki.documentId });
  }
  if (!classified.wiki.locale && fill.wiki.locale) {
    changes.push({ field: "wiki.locale", from: classified.wiki.locale, to: fill.wiki.locale });
  }
  if (!classified.wiki.publishState && fill.wiki.publishState) {
    changes.push({ field: "wiki.publishState", to: fill.wiki.publishState });
  }
  if (fill.flags.legacyPathMismatch) {
    changes.push({
      field: "path",
      from: fill.wiki.legacyPath,
      to: mappedRemotePath,
    });
  }

  const diagnostics = fill.diagnostics.map((d) => d.message);
  if (classified.wikiConflict || fill.flags.wikiNamespaceConflict) {
    return {
      localPath,
      action: "blocked",
      mappedRemotePath,
      legacyPath: fill.wiki.legacyPath,
      legacyTitle: fill.wiki.legacyTitle,
      suggestedWiki: fill.wiki,
      diagnostics,
      requiresConfirmation: true,
      changes,
    };
  }
  if (fill.flags.requiresConfirmation || fill.flags.legacyPathMismatch) {
    return {
      localPath,
      action: "confirm-required",
      mappedRemotePath,
      legacyPath: fill.wiki.legacyPath,
      legacyTitle: fill.wiki.legacyTitle,
      suggestedWiki: fill.wiki,
      diagnostics,
      requiresConfirmation: true,
      changes,
    };
  }
  if (changes.length === 0 && !fill.flags.needsVersionInitialization && classified.wiki.documentId) {
    return {
      localPath,
      action: "skip",
      mappedRemotePath,
      legacyPath: fill.wiki.legacyPath,
      legacyTitle: fill.wiki.legacyTitle,
      suggestedWiki: fill.wiki,
      diagnostics,
      requiresConfirmation: false,
      changes,
    };
  }
  return {
    localPath,
    action: "migrate",
    mappedRemotePath,
    legacyPath: fill.wiki.legacyPath,
    legacyTitle: fill.wiki.legacyTitle,
    suggestedWiki: fill.wiki,
    diagnostics,
    requiresConfirmation: false,
    changes,
  };
}

export interface ApplyFrontmatterMigrationInput {
  markdown: string;
  /** Only apply items that were previewed as migrate, or confirm-required with confirm=true. */
  confirm?: boolean;
  mappedRemotePath?: string;
  defaults?: RemotePluginFillInput["defaults"];
  /** When false (default), keep wikiPath/wikiTitle keys. */
  deleteLegacyFields?: boolean;
}

export function applyFrontmatterMigration(
  input: ApplyFrontmatterMigrationInput,
): { ok: true; markdown: string; classified: ClassifiedFrontmatter } | { ok: false; reason: string } {
  const classified = classifyFrontmatter(input.markdown);
  if (classified.wikiConflict) {
    return { ok: false, reason: "wiki namespace conflict; refusing migration write" };
  }
  const fill = planPluginPropertyFill(classified, {
    mappedRemotePath: input.mappedRemotePath,
    remote: {},
    defaults: input.defaults,
  });
  if (fill.flags.wikiNamespaceConflict) {
    return { ok: false, reason: "wiki namespace conflict" };
  }
  if (fill.flags.requiresConfirmation && !input.confirm) {
    return { ok: false, reason: "confirmation required before applying migration" };
  }

  const writable = { ...fill.wiki };
  if (fill.flags.needsVersionInitialization) {
    delete writable.versionCode;
  }

  const data: Record<string, unknown> = { ...(classified.rawFrontmatter ?? {}) };
  for (const [key, value] of Object.entries(classified.obsidian)) {
    data[key] = value;
  }
  if (input.deleteLegacyFields) {
    for (const key of Object.keys(classified.legacy)) {
      delete data[key];
    }
  } else {
    for (const [key, value] of Object.entries(classified.legacy)) {
      data[key] = value;
    }
  }
  data.wiki = toWritableWikiObject(writable, fill.wikiUnknown, { includeLegacyPathTitle: false });
  const body = classified.body.replace(/^\r?\n/, "");
  return {
    ok: true,
    markdown: `---\n${stringify(data).trim()}\n---\n${body}`,
    classified,
  };
}
