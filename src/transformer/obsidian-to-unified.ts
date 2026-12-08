import { classifyFrontmatter } from "../metadata/frontmatter-parser";
import { planPluginPropertyFill } from "../metadata/metadata-migration";
import { isMappingError, type PathMapper } from "../mapping/path-mapper";
import type { TransformResult, UnifiedMarkdown } from "../types/document";
import { createUnifiedMarkdown, derivePageTitle } from "./unified-markdown";

export interface ObsidianToUnifiedInput {
  markdown: string;
  /** Vault-relative local path of the note. */
  localPath: string;
  pathMapper: PathMapper;
  siteId?: string;
  /** Optional locale override (else mapping / wiki / default). */
  locale?: string;
}

/**
 * Obsidian note → UnifiedMarkdown (ISSUE-090-031).
 * Does not call Wiki.js. Mapping failure → ok:false (no push).
 */
export function obsidianToUnified(input: ObsidianToUnifiedInput): TransformResult<UnifiedMarkdown> {
  const classified = classifyFrontmatter(input.markdown);
  const mapped = input.pathMapper.resolveLocal(input.localPath, input.siteId);

  if (isMappingError(mapped)) {
    const code = mapped.code === "ambiguous" ? "mapping-ambiguous" : "mapping-failed";
    return {
      ok: false,
      code,
      message: mapped.message,
      diagnostics: [
        ...classified.diagnostics,
        { code, message: mapped.message },
      ],
      partial: undefined,
    };
  }

  const fill = planPluginPropertyFill(classified, {
    mappedRemotePath: mapped.remotePath,
    remote: {},
    defaults: {
      locale: input.locale || mapped.locale || classified.wiki.locale,
      publishState: classified.wiki.publishState ?? "published",
    },
  });

  const locale =
    fill.wiki.locale ||
    input.locale ||
    mapped.locale ||
    "";

  const title = derivePageTitle(
    classified.obsidian,
    mapped.localPath,
    fill.wiki.legacyTitle,
  );

  // tags in obsidian stay as user props; wikiPage.tags only if explicitly array of strings later
  const wikiPageTags = Array.isArray(classified.obsidian.tags)
    ? classified.obsidian.tags.filter((t): t is string => typeof t === "string")
    : undefined;

  const diagnostics = [
    ...classified.diagnostics,
    ...fill.diagnostics,
  ];

  const unified = createUnifiedMarkdown({
    wiki: fill.wiki,
    wikiUnknown: fill.wikiUnknown,
    obsidian: classified.obsidian,
    legacy: classified.legacy,
    body: classified.body.replace(/^\r?\n/, ""),
    wikiPage: {
      title,
      path: mapped.remotePath,
      locale,
      ...(wikiPageTags && wikiPageTags.length > 0 ? { tags: wikiPageTags } : {}),
    },
    resolvedPath: { ...mapped, locale: locale || mapped.locale },
    sourceFormat: "obsidian",
    diagnostics,
    flags: {
      needsVersionInitialization: fill.flags.needsVersionInitialization,
      needsDocumentId: fill.flags.needsDocumentId,
      legacyPathMismatch: fill.flags.legacyPathMismatch,
      wikiConflict: fill.flags.wikiNamespaceConflict || classified.wikiConflict,
      mappingFailed: false,
      identityConflict: false,
    },
  });

  if (unified.flags.wikiConflict) {
    return {
      ok: false,
      code: "wiki-conflict",
      message: "wiki namespace conflict; refusing to prepare push",
      diagnostics: unified.diagnostics,
      partial: unified,
    };
  }

  if (unified.flags.legacyPathMismatch) {
    return {
      ok: false,
      code: "write-blocked",
      message: "legacy path does not match mapped path; confirmation required",
      diagnostics: unified.diagnostics,
      partial: unified,
    };
  }

  return { ok: true, value: unified, diagnostics: unified.diagnostics };
}
