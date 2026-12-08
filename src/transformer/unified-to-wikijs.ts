import { defaultMetadataCodec } from "../metadata/metadata-codec";
import type { TransformResult, UnifiedMarkdown, WikiJsPagePayload } from "../types/document";

/**
 * UnifiedMarkdown → Wiki.js page payload (ISSUE-090-032).
 * Encodes Obsidian user properties into the machine metadata block.
 * Plugin-private wiki fields are not placed into the user property payload.
 */
export function unifiedToWikiJs(unified: UnifiedMarkdown): TransformResult<WikiJsPagePayload> {
  if (unified.flags.mappingFailed) {
    return {
      ok: false,
      code: "mapping-failed",
      message: "cannot convert to Wiki.js without a resolved mapping",
      diagnostics: unified.diagnostics,
      partial: unified,
    };
  }
  if (unified.flags.wikiConflict) {
    return {
      ok: false,
      code: "wiki-conflict",
      message: "wiki conflict blocks Wiki.js conversion",
      diagnostics: unified.diagnostics,
      partial: unified,
    };
  }

  // User properties only — never embed plugin wiki.* into metadata properties.
  const userProperties = { ...unified.frontmatter.obsidian };
  // title is represented as wikiPage.title; keep in properties for round-trip fidelity
  // (Obsidian title is a user/obsidian field and should survive Pull).

  const body = unified.body.replace(/^\r?\n/, "");
  // Start from body without assuming a prior block; encode then replace for idempotency.
  const withBlock = defaultMetadataCodec.replace(body, userProperties);

  // Ensure single block after replace
  const decoded = defaultMetadataCodec.decode(withBlock);
  if (decoded.status === "duplicated" || decoded.status === "invalid" || decoded.status === "unsupported") {
    return {
      ok: false,
      code: "metadata-block-error",
      message: `metadata block status=${decoded.status}`,
      diagnostics: [
        ...unified.diagnostics,
        ...decoded.diagnostics,
        { code: "metadata-block-error", message: `status=${decoded.status}` },
      ],
      partial: unified,
    };
  }

  const payload: WikiJsPagePayload = {
    title: unified.wikiPage.title,
    path: unified.wikiPage.path || unified.resolvedPath.remotePath,
    locale: unified.wikiPage.locale || unified.resolvedPath.locale,
    ...(unified.wikiPage.tags ? { tags: [...unified.wikiPage.tags] } : {}),
    content: withBlock,
    siteId: unified.resolvedPath.siteId,
    mappingId: unified.resolvedPath.mappingId,
    pageKey: unified.resolvedPath.pageKey,
    ...(unified.wikiPage.pageId ? { pageId: unified.wikiPage.pageId } : {}),
  };

  return { ok: true, value: payload, diagnostics: [...unified.diagnostics] };
}
