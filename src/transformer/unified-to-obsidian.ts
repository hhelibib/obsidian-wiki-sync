import { stringify } from "yaml";
import { toWritableWikiObject } from "../metadata/wiki-properties";
import type { ObsidianNotePayload, TransformResult, UnifiedMarkdown } from "../types/document";

/**
 * UnifiedMarkdown → Obsidian note markdown (ISSUE-090-033, second half).
 * Writes wiki plugin props + Obsidian user props; does not create a second copy path.
 * Blocks when identityConflict / wikiConflict / mappingFailed.
 */
export function unifiedToObsidian(unified: UnifiedMarkdown): TransformResult<ObsidianNotePayload> {
  if (unified.flags.mappingFailed) {
    return {
      ok: false,
      code: "mapping-failed",
      message: "cannot write Obsidian note without mapping",
      diagnostics: unified.diagnostics,
      partial: unified,
    };
  }
  if (unified.flags.identityConflict) {
    return {
      ok: false,
      code: "identity-conflict",
      message: "identity conflict blocks Obsidian write",
      diagnostics: unified.diagnostics,
      partial: unified,
    };
  }
  if (unified.flags.wikiConflict) {
    return {
      ok: false,
      code: "wiki-conflict",
      message: "wiki conflict blocks Obsidian write",
      diagnostics: unified.diagnostics,
      partial: unified,
    };
  }

  const data: Record<string, unknown> = {
    ...unified.frontmatter.obsidian,
  };

  // Preserve legacy keys if present (do not delete on pull)
  if (unified.frontmatter.legacy) {
    for (const [key, value] of Object.entries(unified.frontmatter.legacy)) {
      data[key] = value;
    }
  }

  const wikiProps = { ...unified.frontmatter.wiki };
  // Never forge versionCode
  if (unified.flags.needsVersionInitialization) {
    delete wikiProps.versionCode;
  }

  data.wiki = toWritableWikiObject(wikiProps, unified.frontmatter.wikiUnknown ?? {}, {
    includeLegacyPathTitle: false,
  });

  // Ensure title from wikiPage if obsidian title missing
  if (data.title == null && unified.wikiPage.title) {
    data.title = unified.wikiPage.title;
  }

  const body = unified.body.replace(/^\r?\n/, "");
  const markdown = `---\n${stringify(data).trim()}\n---\n${body}`;

  return {
    ok: true,
    value: {
      localPath: unified.resolvedPath.localPath,
      markdown,
      siteId: unified.resolvedPath.siteId,
      mappingId: unified.resolvedPath.mappingId,
      pageKey: unified.resolvedPath.pageKey,
    },
    diagnostics: [...unified.diagnostics],
  };
}
