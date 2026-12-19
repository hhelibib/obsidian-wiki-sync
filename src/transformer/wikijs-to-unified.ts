import { defaultMetadataCodec } from "../metadata/metadata-codec";
import { stripMetadataDisplay } from "../metadata/metadata-display";
import { findMetadataBlocks } from "../metadata/metadata-block";
import { planPluginPropertyFill } from "../metadata/metadata-migration";
import { classifyFrontmatter } from "../metadata/frontmatter-parser";
import { isMappingError, type PathMapper } from "../mapping/path-mapper";
import type { ClassifiedFrontmatter } from "../types/metadata";
import type { TransformResult, TransformerDiagnostic, UnifiedMarkdown } from "../types/document";
import type { WikiPluginProperties } from "../types/metadata";
import { createUnifiedMarkdown, stripLeadingNoise } from "./unified-markdown";

export interface WikiJsToUnifiedInput {
  content: string;
  remotePath: string;
  siteId: string;
  pathMapper: PathMapper;
  title?: string;
  locale?: string;
  pageId?: string;
  tags?: string[];
  remoteWiki?: Partial<WikiPluginProperties> & { documentId?: string; versionCode?: string };
  existingLocalMarkdown?: string;
}

/**
 * Wiki.js page → UnifiedMarkdown (ISSUE-090-033, first half).
 */
export function wikiJsToUnified(input: WikiJsToUnifiedInput): TransformResult<UnifiedMarkdown> {
  const mapped = input.pathMapper.resolveRemote(input.remotePath, input.siteId);
  if (isMappingError(mapped)) {
    const code = mapped.code === "ambiguous" ? "mapping-ambiguous" : "mapping-failed";
    return {
      ok: false,
      code,
      message: mapped.message,
      diagnostics: [{ code, message: mapped.message }],
    };
  }

  // Display layer is never a property source (07 §6.4).
  const withoutDisplay = stripMetadataDisplay(input.content).content;
  const meta = defaultMetadataCodec.decode(withoutDisplay);
  const diagnostics: TransformerDiagnostic[] = [...meta.diagnostics];

  let obsidian: Record<string, unknown> = {};
  let body = withoutDisplay;

  if (meta.status === "ok") {
    obsidian = { ...(meta.properties ?? {}) };
    const blocks = findMetadataBlocks(withoutDisplay);
    if (blocks.length === 1) {
      body = `${withoutDisplay.slice(0, blocks[0].start)}${withoutDisplay.slice(blocks[0].end)}`;
    }
    body = stripLeadingNoise(body).replace(/^\r?\n/, "");
  } else if (meta.status === "missing") {
    body = stripLeadingNoise(withoutDisplay);
  } else {
    return {
      ok: false,
      code: "metadata-block-error",
      message: `metadata block status=${meta.status}; refusing to pull-overwrite attributes`,
      diagnostics: [
        ...diagnostics,
        { code: "metadata-block-error", message: `status=${meta.status}` },
      ],
    };
  }

  const pageTitle =
    (input.title && input.title.trim()) ||
    (typeof obsidian.title === "string" ? obsidian.title : "") ||
    mapped.localPath.split("/").pop()?.replace(/\.md$/i, "") ||
    mapped.remotePath;

  if (input.title?.trim() && typeof obsidian.title !== "string") {
    obsidian = { ...obsidian, title: pageTitle };
  }

  const remoteWiki = input.remoteWiki ?? {};
  const declaredLocale = remoteWiki.locale?.trim();
  const expectedLocale = (input.locale || mapped.locale || "").trim();
  if (declaredLocale && expectedLocale && declaredLocale.toLowerCase() !== expectedLocale.toLowerCase()) {
    return {
      ok: false,
      code: "identity-conflict",
      message: `remote locale ${declaredLocale} does not match mapped locale ${expectedLocale}; refusing to pull across locale scope`,
      diagnostics: [...diagnostics, { code: "identity-conflict", message: "remote locale does not match mapping scope" }],
    };
  }
  const seedWiki: WikiPluginProperties = {
    ...(remoteWiki.documentId ? { documentId: remoteWiki.documentId } : {}),
    ...(remoteWiki.versionCode ? { versionCode: remoteWiki.versionCode } : {}),
    ...(remoteWiki.locale ? { locale: remoteWiki.locale } : {}),
    ...(remoteWiki.publishState ? { publishState: remoteWiki.publishState } : {}),
  };

  const classified: ClassifiedFrontmatter = {
    hasFrontmatter: true,
    wiki: seedWiki,
    wikiUnknown: {},
    obsidian: {},
    legacy: {},
    body: "",
    rawFrontmatter: { wiki: { ...seedWiki } },
    diagnostics: [],
    wikiConflict: false,
  };

  const fill = planPluginPropertyFill(classified, {
    mappedRemotePath: mapped.remotePath,
    remote: {
      documentId: remoteWiki.documentId,
      versionCode: remoteWiki.versionCode,
      locale: remoteWiki.locale || input.locale || mapped.locale,
      publishState: remoteWiki.publishState,
    },
    defaults: {
      locale: input.locale || mapped.locale,
      publishState: "published",
    },
  });
  diagnostics.push(...fill.diagnostics);

  let identityConflict = false;
  if (input.existingLocalMarkdown) {
    const existing = classifyFrontmatter(input.existingLocalMarkdown);
    const existingId = existing.wiki.documentId;
    const incomingId = fill.wiki.documentId;
    if (existingId && incomingId && existingId !== incomingId) {
      identityConflict = true;
      diagnostics.push({
        code: "identity-conflict",
        message: `local documentId=${existingId} conflicts with incoming documentId=${incomingId}`,
        path: mapped.localPath,
      });
    } else if (existingId && !incomingId) {
      identityConflict = true;
      diagnostics.push({
        code: "identity-conflict",
        message: `local documentId=${existingId} present but incoming documentId is missing`,
        path: mapped.localPath,
      });
    }
  }

  const locale = fill.wiki.locale || input.locale || mapped.locale || "";
  const unified = createUnifiedMarkdown({
    wiki: fill.wiki,
    wikiUnknown: fill.wikiUnknown,
    obsidian,
    body,
    wikiPage: {
      title: pageTitle,
      path: mapped.remotePath,
      locale,
      ...(input.pageId ? { pageId: input.pageId } : {}),
      ...(input.tags && input.tags.length > 0 ? { tags: [...input.tags] } : {}),
    },
    resolvedPath: { ...mapped, locale: locale || mapped.locale },
    sourceFormat: "wikijs",
    diagnostics,
    flags: {
      needsVersionInitialization: fill.flags.needsVersionInitialization,
      needsDocumentId: fill.flags.needsDocumentId,
      legacyPathMismatch: fill.flags.legacyPathMismatch,
      wikiConflict: fill.flags.wikiNamespaceConflict,
      mappingFailed: false,
      identityConflict,
    },
  });

  if (identityConflict) {
    return {
      ok: false,
      code: "identity-conflict",
      message: "local path identity conflict; refusing overwrite or copy",
      diagnostics: unified.diagnostics,
      partial: unified,
    };
  }

  return { ok: true, value: unified, diagnostics: unified.diagnostics };
}

