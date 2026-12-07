import { normalizeWikiPath } from "../content/paths";

/**
 * Stable identity of one localized page version.
 * `pageKey` is the caller-supplied key when present, otherwise
 * `documentId/version/locale`.
 */
export interface DocumentIdentity {
  documentId: string;
  version: string;
  locale: string;
  pageKey: string;
}

/** In-memory `wiki.*` view of a note. This does not rewrite the file. */
export interface WikiNoteMeta {
  path?: string;
  locale?: string;
  title?: string;
  description?: string;
  tags?: string[];
  publishState?: string;
  documentId?: string;
  version?: string;
  /** Preferred SemVer field (design 05). Falls back to version when absent. */
  versionCode?: string;
  pageKey?: string;
  owner?: string;
  languageOwner?: string;
  localeOwners?: Record<string, string>;
  reviewStatus?: string;
}

export function parseDocumentIdentity(value: unknown): DocumentIdentity | null {
  if (!isRecord(value)) return null;
  const documentId = scalarString(value.documentId);
  const version = scalarString(value.version);
  const pageKey = scalarString(value.pageKey);
  if (!documentId || !version || !pageKey || typeof value.locale !== "string") return null;
  return { documentId, version, locale: value.locale, pageKey };
}

/**
 * Fill a document identity from migrated frontmatter.
 * An explicit `documentId` / `pageKey` wins. Legacy notes that only have a
 * path get `documentId` of `path:<normalized path>` and version `1`.
 */
export function buildDocumentIdentity(meta: WikiNoteMeta, fallbackLocale = ""): DocumentIdentity | null {
  const path = meta.path?.trim();
  const documentId = meta.documentId?.trim() || (path ? `path:${normalizeWikiPath(path)}` : "");
  if (!documentId) return null;
  const version = meta.versionCode?.trim() || meta.version?.trim() || "1";
  const locale = (meta.locale ?? "").trim() || fallbackLocale.trim();
  const pageKey = meta.pageKey?.trim() || `${documentId}/${version}/${locale}`;
  return { documentId, version, locale, pageKey };
}

/** Identity stored for a pre-schema record that never had frontmatter ids. */
export function legacyDocumentIdentity(localPath: string, remotePath: string): DocumentIdentity {
  const pageKey = remotePath || localPath;
  return {
    documentId: `legacy:${localPath}`,
    version: "1",
    locale: "",
    pageKey,
  };
}

/**
 * Map legacy flat frontmatter (`wikiPath`, `wikiLocale`, `wikiTitle`,
 * `wikiDescription`, …) and the nested `wiki` object into one in-memory view.
 * Values already under `wiki` win. This only returns a new object; it does not edit the note.
 */
export function migrateLegacyFrontmatter(frontmatter: Record<string, unknown> | null | undefined): WikiNoteMeta {
  const source = frontmatter ?? {};
  const wiki = isRecord(source.wiki) ? source.wiki : {};
  const meta: WikiNoteMeta = {};

  const path = firstScalar(wiki.path, source.wikiPath);
  const locale = firstScalar(wiki.locale, source.wikiLocale);
  const title = firstScalar(wiki.title, source.wikiTitle, source.title);
  const description = firstScalar(wiki.description, source.wikiDescription, source.description);
  const documentId = firstScalar(wiki.documentId);
  const versionCode = firstScalar(wiki.versionCode);
  const version = versionCode ?? firstScalar(wiki.version);
  const pageKey = firstScalar(wiki.pageKey);
  const owner = firstScalar(wiki.owner, wiki.pageOwner, source.wikiOwner);
  const languageOwner = firstScalar(wiki.languageOwner, wiki.localeOwner, source.wikiLanguageOwner);
  const reviewStatus = firstScalar(wiki.reviewStatus, source.wikiReviewStatus);
  const localeOwners = stringMap(wiki.localeOwners);
  const publishState =
    firstScalar(wiki.publishState, wiki.status, source.wikiPublishState, source.wikiStatus) ??
    publishFlag(source.wikiPublished);
  const tags = firstList(wiki.tags) ?? firstList(source.wikiTags) ?? firstList(source.tags);

  if (path) meta.path = path;
  if (locale) meta.locale = locale;
  if (title) meta.title = title;
  if (description) meta.description = description;
  if (documentId) meta.documentId = documentId;
  if (version) meta.version = version;
  if (pageKey) meta.pageKey = pageKey;
  if (publishState) meta.publishState = publishState;
  if (owner) meta.owner = owner;
  if (languageOwner) meta.languageOwner = languageOwner;
  if (localeOwners) meta.localeOwners = localeOwners;
  if (reviewStatus) meta.reviewStatus = reviewStatus;
  if (tags) meta.tags = tags;
  return meta;
}

/** Normalized explicit path from `wiki.path` or legacy `wikiPath`, or an empty string. */
export function explicitWikiPath(frontmatter: Record<string, unknown> | null | undefined): string {
  return normalizeWikiPath(migrateLegacyFrontmatter(frontmatter).path ?? "");
}

function publishFlag(value: unknown): string | undefined {
  if (value === true) return "published";
  if (value === false) return "draft";
  return undefined;
}

function firstScalar(...values: unknown[]): string | undefined {
  for (const value of values) {
    const text = scalarString(value);
    if (text) return text;
  }
  return undefined;
}

function firstList(...values: unknown[]): string[] | undefined {
  for (const value of values) {
    const list = stringList(value);
    if (list) return list;
  }
  return undefined;
}

function stringList(value: unknown): string[] | undefined {
  if (value == null) return undefined;
  const raw = Array.isArray(value) ? value : [value];
  const items = raw.map(scalarString).filter((item): item is string => Boolean(item));
  return items.length > 0 ? items : undefined;
}

function scalarString(value: unknown): string | undefined {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return undefined;
}

function stringMap(value: unknown): Record<string, string> | undefined {
  if (!isRecord(value)) return undefined;
  const result: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value)) {
    const text = scalarString(entry);
    if (key.trim() && text) result[key.trim()] = text;
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
