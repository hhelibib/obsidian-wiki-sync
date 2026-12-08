import type { ResolvedPath } from "../types/mapping-v2";
import type { WikiPageFields, WikiPluginProperties } from "../types/metadata";
import type { TransformerDiagnostic, UnifiedMarkdown, UnifiedSourceFormat } from "../types/document";

export function emptyUnifiedFlags(): UnifiedMarkdown["flags"] {
  return {
    needsVersionInitialization: false,
    needsDocumentId: false,
    legacyPathMismatch: false,
    wikiConflict: false,
    mappingFailed: false,
    identityConflict: false,
  };
}

export function createUnifiedMarkdown(input: {
  wiki: WikiPluginProperties;
  wikiUnknown?: Record<string, unknown>;
  obsidian: Record<string, unknown>;
  legacy?: Record<string, unknown>;
  body: string;
  wikiPage: WikiPageFields;
  resolvedPath: ResolvedPath;
  sourceFormat: UnifiedSourceFormat;
  diagnostics?: TransformerDiagnostic[];
  flags?: Partial<UnifiedMarkdown["flags"]>;
}): UnifiedMarkdown {
  const flags = { ...emptyUnifiedFlags(), ...input.flags };
  if (!input.wiki.versionCode) flags.needsVersionInitialization = true;
  if (!input.wiki.documentId) flags.needsDocumentId = true;
  return {
    frontmatter: {
      wiki: { ...input.wiki },
      ...(input.wikiUnknown ? { wikiUnknown: { ...input.wikiUnknown } } : {}),
      obsidian: { ...input.obsidian },
      ...(input.legacy && Object.keys(input.legacy).length > 0 ? { legacy: { ...input.legacy } } : {}),
    },
    body: input.body,
    wikiPage: { ...input.wikiPage, ...(input.wikiPage.tags ? { tags: [...input.wikiPage.tags] } : {}) },
    resolvedPath: { ...input.resolvedPath },
    sourceFormat: input.sourceFormat,
    diagnostics: [...(input.diagnostics ?? [])],
    flags,
  };
}

/** Title for Wiki.js page: explicit Obsidian title, else file stem. */
export function derivePageTitle(
  obsidian: Record<string, unknown>,
  localPath: string,
  legacyTitle?: string,
): string {
  if (typeof obsidian.title === "string" && obsidian.title.trim()) return obsidian.title.trim();
  if (legacyTitle?.trim()) return legacyTitle.trim();
  const base = localPath.replace(/\\/g, "/").split("/").pop() || localPath;
  return base.replace(/\.md$/i, "") || base;
}

/** Strip a leading metadata machine block from Wiki.js content for Obsidian body. */
export function stripLeadingNoise(body: string): string {
  return body.replace(/^\uFEFF/, "").replace(/^\s+/, "");
}

export function cloneObsidianProperties(value: Record<string, unknown>): Record<string, unknown> {
  return structuredCloneSafe(value);
}

function structuredCloneSafe<T>(value: T): T {
  if (typeof structuredClone === "function") return structuredClone(value);
  return JSON.parse(JSON.stringify(value)) as T;
}
