import { cloneManifest, findVersion } from "./manifest";
import type { DocumentManifest, DocumentVersion, VersionPage } from "../types/documents";
import type { VersionNote } from "./publish";

export type ManifestIssueKind = "duplicate-local-path" | "duplicate-page-key" | "missing-locale-fields";

export interface ManifestIssue {
  kind: ManifestIssueKind;
  message: string;
  pageKey?: string;
  localPath?: string;
  locale?: string;
}

export interface VersionNoteIntegrity {
  expected: number;
  found: number;
  missing: number;
  unavailable: number;
  present: VersionNote[];
  missingFiles: string[];
  unavailableFiles: string[];
  issues: ManifestIssue[];
}

export function normalizeLocalPath(path: string): string {
  return path.replace(/\\/g, "/").replace(/^\/+/, "");
}

/**
 * Check every manifest note against the vault. Missing or unreadable pages are
 * collected here so a version publish can be refused before any write.
 */
export function inspectVersionNotes(
  notes: VersionNote[],
  existingPaths: Iterable<string>,
  options?: { unavailablePaths?: Iterable<string> },
): VersionNoteIntegrity {
  const existing = new Set([...existingPaths].map(normalizeLocalPath));
  const unavailable = new Set([...(options?.unavailablePaths ?? [])].map(normalizeLocalPath));
  const present: VersionNote[] = [];
  const missingFiles: string[] = [];
  const unavailableFiles: string[] = [];
  for (const note of notes) {
    const path = normalizeLocalPath(note.localPath);
    if (unavailable.has(path)) {
      unavailableFiles.push(path);
      continue;
    }
    if (existing.has(path)) {
      present.push(note);
      continue;
    }
    missingFiles.push(path);
  }
  return {
    expected: notes.length,
    found: present.length,
    missing: missingFiles.length,
    unavailable: unavailableFiles.length,
    present,
    missingFiles,
    unavailableFiles,
    issues: [],
  };
}

export function validateVersionManifest(manifest: DocumentManifest, versionId: string): ManifestIssue[] {
  return validateVersionPages(findVersion(manifest, versionId));
}

export function validateVersionPages(version: DocumentVersion): ManifestIssue[] {
  const issues: ManifestIssue[] = [];
  const pageKeys = new Map<string, number>();
  const localPaths = new Map<string, string>();
  for (const page of version.pages) {
    const key = page.pageKey.trim();
    if (!key) {
      issues.push({ kind: "missing-locale-fields", message: "清单中有页面缺少 pageKey", pageKey: page.pageKey });
    } else {
      pageKeys.set(key, (pageKeys.get(key) ?? 0) + 1);
    }
    for (const [localeKey, entry] of Object.entries(page.locales)) {
      const locale = (entry.locale || localeKey).trim();
      const localPath = entry.localPath ? normalizeLocalPath(entry.localPath) : "";
      const remotePath = entry.remotePath?.trim() ?? "";
      if (!locale || !localPath || !remotePath) {
        issues.push({
          kind: "missing-locale-fields",
          message: `页面 ${key || "(无 pageKey)"} 的语言项缺少 locale、localPath 或 remotePath`,
          pageKey: key || undefined,
          localPath: localPath || undefined,
          locale: locale || localeKey,
        });
      }
      if (localPath) {
        const previous = localPaths.get(localPath);
        if (previous) {
          issues.push({
            kind: "duplicate-local-path",
            message: `清单中 localPath ${localPath} 重复（${previous} 与 ${key || locale}）`,
            pageKey: key || undefined,
            localPath,
            locale,
          });
        } else {
          localPaths.set(localPath, key || locale);
        }
      }
    }
  }
  for (const [pageKey, count] of pageKeys) {
    if (count > 1) {
      issues.push({
        kind: "duplicate-page-key",
        message: `清单中 pageKey ${pageKey} 重复`,
        pageKey,
      });
    }
  }
  return issues;
}

/**
 * Maintenance helper: drop locale entries whose local files are no longer in the vault.
 * Pages with no remaining locales are removed. This does not write Wiki.js.
 */
export function removeMissingVersionPages(
  manifest: DocumentManifest,
  versionId: string,
  existingPaths: Iterable<string>,
): { manifest: DocumentManifest; removed: VersionNote[] } {
  const existing = new Set([...existingPaths].map(normalizeLocalPath));
  const next = cloneManifest(manifest);
  const version = findVersion(next, versionId);
  const removed: VersionNote[] = [];
  const pages: VersionPage[] = [];
  for (const page of version.pages) {
    const locales: VersionPage["locales"] = {};
    for (const [locale, entry] of Object.entries(page.locales)) {
      const path = normalizeLocalPath(entry.localPath);
      if (existing.has(path)) {
        locales[locale] = entry;
        continue;
      }
      removed.push({
        localPath: path,
        locale: entry.locale || locale,
        pageKey: page.pageKey,
        remotePath: entry.remotePath,
      });
    }
    if (Object.keys(locales).length > 0) pages.push({ ...page, locales });
  }
  version.pages = pages;
  return { manifest: next, removed };
}
