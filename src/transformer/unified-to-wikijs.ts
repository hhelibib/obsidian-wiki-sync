import { defaultMetadataCodec } from "../metadata/metadata-codec";
import { upsertMetadataDisplay } from "../metadata/metadata-display";
import type { TransformResult, UnifiedMarkdown, WikiJsPagePayload } from "../types/document";
import { convertObsidianSyntaxForWikiJs } from "./obsidian-syntax";

/**
 * UnifiedMarkdown → Wiki.js page payload (ISSUE-090-032 + 090-034).
 * Encodes Obsidian user properties into the machine metadata block.
 * Converts Obsidian wiki-links/embeds before metadata encoding.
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

  const body = unified.body.replace(/^\r?\n/, "");
  const syntax = convertObsidianSyntaxForWikiJs(body);
  const withBlock = defaultMetadataCodec.replace(syntax.content, userProperties);
  // Friendly display is derived from the same machine payload (07 §6.4); not a second data source.
  const withDisplay = upsertMetadataDisplay(withBlock, userProperties);

  // Ensure single block after replace
  const decoded = defaultMetadataCodec.decode(withDisplay);
  if (decoded.status === "duplicated" || decoded.status === "invalid" || decoded.status === "unsupported") {
    return {
      ok: false,
      code: "metadata-block-error",
      message: `metadata block status=${decoded.status}`,
      diagnostics: [
        ...unified.diagnostics,
        ...syntax.diagnostics,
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
    content: withDisplay,
    siteId: unified.resolvedPath.siteId,
    mappingId: unified.resolvedPath.mappingId,
    pageKey: unified.resolvedPath.pageKey,
    ...(unified.wikiPage.pageId ? { pageId: unified.wikiPage.pageId } : {}),
  };

  return {
    ok: true,
    value: payload,
    diagnostics: [...unified.diagnostics, ...syntax.diagnostics],
  };
}
