import type { MetadataDiagnostic, WikiPluginProperties } from "../types/metadata";

const PUBLISH_STATES = new Set(["published", "drop", "draft", "scheduled"]);

export const LEGACY_FRONTMATTER_KEYS = [
  "wikiPath",
  "wikiTitle",
  "wikiLocale",
  "wikiDescription",
  "wikiPublishState",
  "wikiStatus",
  "wikiPublished",
  "wikiTags",
  "wikiOwner",
  "wikiLanguageOwner",
  "wikiReviewStatus",
] as const;

export type LegacyFrontmatterKey = (typeof LEGACY_FRONTMATTER_KEYS)[number];

/** Keys the plugin owns inside `wiki` and may normalize/write. */
export const PLUGIN_WIKI_KEYS = [
  "documentId",
  "versionCode",
  "locale",
  "publishState",
  // retained for read/compat; new docs should not require path/title
  "path",
  "title",
  "version",
  "pageKey",
  "status",
  "description",
  "tags",
  "owner",
  "languageOwner",
  "localeOwner",
  "localeOwners",
  "reviewStatus",
  "pageOwner",
] as const;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function scalarString(value: unknown): string | undefined {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return undefined;
}

export function normalizePublishState(
  value: unknown,
): WikiPluginProperties["publishState"] | undefined {
  if (typeof value !== "string") return undefined;
  const text = value.trim().toLowerCase();
  if (PUBLISH_STATES.has(text)) return text as WikiPluginProperties["publishState"];
  return undefined;
}

/**
 * Normalize a `wiki` object into plugin properties + unknown leftovers.
 * Does not invent documentId or versionCode.
 */
export function parseWikiPluginProperties(wiki: Record<string, unknown>): {
  properties: WikiPluginProperties;
  unknown: Record<string, unknown>;
  diagnostics: MetadataDiagnostic[];
} {
  const diagnostics: MetadataDiagnostic[] = [];
  const unknown: Record<string, unknown> = {};
  const properties: WikiPluginProperties = {};

  const documentId = scalarString(wiki.documentId);
  const versionCode = scalarString(wiki.versionCode) ?? undefined;
  // Prefer versionCode; expose legacy wiki.version only when versionCode absent (compat read).
  const legacyVersion = scalarString(wiki.version);
  const locale = scalarString(wiki.locale);
  const publishState =
    normalizePublishState(wiki.publishState) ?? normalizePublishState(wiki.status);

  if (documentId) properties.documentId = documentId;
  if (versionCode) properties.versionCode = versionCode;
  else if (legacyVersion) {
    // Compat: treat wiki.version as versionCode candidate without rewriting yet.
    properties.versionCode = legacyVersion;
  }
  if (locale) properties.locale = locale;
  if (publishState) properties.publishState = publishState;

  const path = scalarString(wiki.path);
  const title = scalarString(wiki.title);
  if (path) properties.legacyPath = path;
  if (title) properties.legacyTitle = title;

  for (const [key, value] of Object.entries(wiki)) {
    if ((PLUGIN_WIKI_KEYS as readonly string[]).includes(key)) continue;
    unknown[key] = value;
  }

  // Conflict: publishState vs status disagree
  const nestedPublish = normalizePublishState(wiki.publishState);
  const nestedStatus = normalizePublishState(wiki.status);
  if (nestedPublish && nestedStatus && nestedPublish !== nestedStatus) {
    diagnostics.push({
      code: "wiki-field-conflict",
      message: `wiki.publishState=${nestedPublish} conflicts with wiki.status=${nestedStatus}`,
      path: "wiki.publishState",
    });
  }

  return { properties, unknown, diagnostics };
}

/** Extract legacy flat keys from top-level frontmatter. */
export function extractLegacyFields(
  frontmatter: Record<string, unknown>,
): Record<string, unknown> {
  const legacy: Record<string, unknown> = {};
  for (const key of LEGACY_FRONTMATTER_KEYS) {
    if (key in frontmatter) legacy[key] = frontmatter[key];
  }
  return legacy;
}

/** Merge legacy flat fields into plugin properties (read-only view). */
export function applyLegacyReads(
  properties: WikiPluginProperties,
  legacy: Record<string, unknown>,
): { properties: WikiPluginProperties; diagnostics: MetadataDiagnostic[] } {
  const diagnostics: MetadataDiagnostic[] = [];
  const next: WikiPluginProperties = { ...properties };

  const legacyPath = scalarString(legacy.wikiPath);
  const legacyTitle = scalarString(legacy.wikiTitle);
  const legacyLocale = scalarString(legacy.wikiLocale);
  const legacyPublish =
    normalizePublishState(legacy.wikiPublishState) ??
    normalizePublishState(legacy.wikiStatus) ??
    (legacy.wikiPublished === true
      ? "published"
      : legacy.wikiPublished === false
        ? "draft"
        : undefined);

  if (legacyPath || legacyTitle || legacyLocale || legacyPublish) {
    diagnostics.push({
      code: "legacy-field-present",
      message: "legacy wikiPath/wikiTitle/wikiLocale/wikiPublishState fields detected; compatibility read only",
    });
  }

  if (legacyPath) {
    if (next.legacyPath && next.legacyPath !== legacyPath) {
      diagnostics.push({
        code: "wiki-field-conflict",
        message: `wiki.path=${next.legacyPath} conflicts with wikiPath=${legacyPath}`,
        path: "wikiPath",
      });
    } else if (!next.legacyPath) {
      next.legacyPath = legacyPath;
    }
  }
  if (legacyTitle) {
    if (next.legacyTitle && next.legacyTitle !== legacyTitle) {
      diagnostics.push({
        code: "wiki-field-conflict",
        message: `wiki.title=${next.legacyTitle} conflicts with wikiTitle=${legacyTitle}`,
        path: "wikiTitle",
      });
    } else if (!next.legacyTitle) {
      next.legacyTitle = legacyTitle;
    }
  }
  if (legacyLocale && !next.locale) next.locale = legacyLocale;
  if (legacyPublish && !next.publishState) next.publishState = legacyPublish;
  if (legacyLocale && next.locale && legacyLocale !== next.locale) {
    diagnostics.push({
      code: "wiki-field-conflict",
      message: `wiki.locale=${next.locale} conflicts with wikiLocale=${legacyLocale}`,
      path: "wikiLocale",
    });
  }
  if (legacyPublish && next.publishState && legacyPublish !== next.publishState) {
    diagnostics.push({
      code: "wiki-field-conflict",
      message: `wiki.publishState=${next.publishState} conflicts with legacy=${legacyPublish}`,
      path: "wikiPublishState",
    });
  }

  return { properties: next, diagnostics };
}

/** Build a writable `wiki` object from plugin properties + unknown keys. */
export function toWritableWikiObject(
  properties: WikiPluginProperties,
  unknown: Record<string, unknown> = {},
  options: { includeLegacyPathTitle?: boolean } = {},
): Record<string, unknown> {
  const wiki: Record<string, unknown> = { ...unknown };
  if (properties.documentId) wiki.documentId = properties.documentId;
  if (properties.versionCode) wiki.versionCode = properties.versionCode;
  if (properties.locale) wiki.locale = properties.locale;
  if (properties.publishState) wiki.publishState = properties.publishState;
  if (options.includeLegacyPathTitle) {
    if (properties.legacyPath) wiki.path = properties.legacyPath;
    if (properties.legacyTitle) wiki.title = properties.legacyTitle;
  }
  return wiki;
}
