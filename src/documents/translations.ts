import type { DocumentIdentity } from "../types/identity";
import type { DocumentManifest, VersionPage, VersionPageLocale } from "../types/documents";
import { cloneManifest, findVersion } from "./manifest";

/**
 * Locales of the same page share a logical pageKey.
 * A legacy key of `documentId/version/locale` has the locale suffix stripped.
 * Wiki.js still stores each locale as its own native-locale page.
 */
export function sharedPageKey(identity: Pick<DocumentIdentity, "documentId" | "version" | "locale" | "pageKey">): string {
  const key = identity.pageKey.trim();
  const locale = identity.locale.trim();
  if (locale) {
    const suffix = `/${locale}`;
    if (key.length > suffix.length && key.toLowerCase().endsWith(suffix.toLowerCase())) {
      return key.slice(0, -suffix.length);
    }
  }
  return key;
}

export function buildSharedPageKey(documentId: string, version: string, pageSlug: string): string {
  const slug = pageSlug.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "").replace(/\.(md|markdown)$/i, "");
  return [documentId.trim(), version.trim(), slug].filter(Boolean).join("/");
}

export function findTranslationGroup(
  manifest: DocumentManifest,
  versionId: string,
  pageKey: string,
): VersionPage | undefined {
  const version = findVersion(manifest, versionId);
  const wanted = sharedPageKey({
    documentId: manifest.documentId,
    version: versionId,
    locale: "",
    pageKey,
  });
  return version.pages.find((page) => page.pageKey === pageKey || page.pageKey === wanted);
}

/**
 * After a source-locale update succeeds, mark the other locales of the same
 * pageKey outdated. Never rewrites or deletes those locale files or paths.
 */
export function markTranslationsStale(
  manifest: DocumentManifest,
  input: {
    versionId: string;
    pageKey: string;
    sourceLocale: string;
    at?: number;
  },
): DocumentManifest {
  const next = cloneManifest(manifest);
  const version = findVersion(next, input.versionId);
  const page = findTranslationGroup(next, input.versionId, input.pageKey);
  if (!page) return next;
  const at = input.at ?? Date.now();
  const source = input.sourceLocale.trim();
  for (const [locale, entry] of Object.entries(page.locales)) {
    if (locale === source) {
      entry.stale = false;
      delete entry.staleSince;
      delete entry.sourceLocale;
      continue;
    }
    entry.stale = true;
    entry.staleSince = at;
    entry.sourceLocale = source;
  }
  refreshLocaleStaleFlags(version);
  return next;
}

/** Clear stale when a translation has been updated to match the source. */
export function clearTranslationStale(
  manifest: DocumentManifest,
  input: { versionId: string; pageKey: string; locale: string },
): DocumentManifest {
  const next = cloneManifest(manifest);
  const version = findVersion(next, input.versionId);
  const page = findTranslationGroup(next, input.versionId, input.pageKey);
  const entry = page?.locales[input.locale];
  if (!entry) return next;
  entry.stale = false;
  delete entry.staleSince;
  delete entry.sourceLocale;
  refreshLocaleStaleFlags(version);
  return next;
}

export function refreshLocaleStaleFlags(version: { locales: Record<string, { stale: boolean; staleSince?: number; sourceLocale?: string }>; pages: VersionPage[] }): void {
  for (const [locale, state] of Object.entries(version.locales)) {
    const stalePages = version.pages
      .map((page) => page.locales[locale])
      .filter((entry): entry is VersionPageLocale => Boolean(entry?.stale));
    if (stalePages.length === 0) {
      state.stale = false;
      delete state.staleSince;
      delete state.sourceLocale;
      continue;
    }
    state.stale = true;
    const latest = Math.max(...stalePages.map((entry) => entry.staleSince ?? 0));
    if (latest > 0) state.staleSince = latest;
    state.sourceLocale = stalePages.find((entry) => entry.sourceLocale)?.sourceLocale;
  }
}

export function siblingLocalePaths(page: VersionPage, locale: string): string[] {
  return Object.entries(page.locales)
    .filter(([code]) => code !== locale)
    .map(([, entry]) => entry.localPath);
}
