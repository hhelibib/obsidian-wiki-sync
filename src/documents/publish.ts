import type { SyncItemResult, SyncReport, SyncResultAction } from "../types/sync";
import type { DocumentManifest, LocalePublishStatus, VersionLocaleState } from "../types/documents";
import { cloneManifest, findVersion } from "./manifest";
import { markTranslationsStale, sharedPageKey } from "./translations";

export interface VersionPublishRequest {
  documentId: string;
  versionId: string;
  locales?: string[];
  setAsDefault?: boolean;
}

export interface LocalePublishSummary {
  locale: string;
  published: number;
  failed: number;
  conflicts: number;
  skipped: number;
  stale: boolean;
  publishStatus: LocalePublishStatus;
  items: SyncItemResult[];
}

export interface VersionPublishCounts {
  expected: number;
  found: number;
  attempted: number;
  succeeded: number;
  failed: number;
  missing: number;
  unavailable: number;
  notAttempted: number;
}

export interface VersionPublishOutcome {
  documentId: string;
  versionId: string;
  success: boolean;
  defaultVersionSwitched: boolean;
  previousDefaultVersion?: string;
  defaultVersion?: string;
  pendingDefaultVersion?: string;
  locales: LocalePublishSummary[];
  manifest: DocumentManifest;
  reason?: string;
  counts: VersionPublishCounts;
  missingFiles?: string[];
  unavailableFiles?: string[];
}

export interface VersionNote {
  localPath: string;
  locale: string;
  pageKey: string;
  remotePath?: string;
}

const SUCCESS_ACTIONS: SyncResultAction[] = ["created", "updated", "skipped"];

/**
 * A version publish is successful only when every expected page was created,
 * updated, or already unchanged. Conflicts, remote changes, adopts, errors,
 * missing files, and notes skipped for missing paths do not count as success.
 * When `expected` is provided, the number of results must match the expected page count exactly.
 */
export function versionPublishSucceeded(
  report: Pick<SyncReport, "items" | "ignored">,
  expected?: {
    expectedCount?: number;
    notes?: Array<{ localPath: string }>;
    missingFiles?: string[];
    unavailableFiles?: string[];
  },
): boolean {
  if (expected?.missingFiles && expected.missingFiles.length > 0) return false;
  if (expected?.unavailableFiles && expected.unavailableFiles.length > 0) return false;
  if (report.ignored > 0) return false;
  const expectedCount = expected?.expectedCount ?? expected?.notes?.length;
  if (expectedCount != null) {
    if (expectedCount === 0 || report.items.length !== expectedCount) return false;
    if (expected?.notes) {
      const byPath = new Map(report.items.map((item) => [item.localPath, item]));
      return expected.notes.every((note) => {
        const item = byPath.get(note.localPath);
        return Boolean(item && SUCCESS_ACTIONS.includes(item.action));
      });
    }
    return report.items.every((item) => SUCCESS_ACTIONS.includes(item.action));
  }
  if (report.items.length === 0) return false;
  return report.items.every((item) => SUCCESS_ACTIONS.includes(item.action));
}

export function buildVersionPublishCounts(input: {
  notes: Array<{ localPath: string }>;
  report: Pick<SyncReport, "items" | "ignored">;
  missingFiles?: string[];
  unavailableFiles?: string[];
  attempted?: number;
}): VersionPublishCounts {
  const missing = input.missingFiles?.length ?? 0;
  const unavailable = input.unavailableFiles?.length ?? 0;
  const expected = input.notes.length;
  const found = Math.max(0, expected - missing - unavailable);
  const attempted = input.attempted ?? input.report.items.length;
  const succeeded = input.report.items.filter((item) => SUCCESS_ACTIONS.includes(item.action)).length;
  const failed = input.report.items.filter((item) => !SUCCESS_ACTIONS.includes(item.action)).length;
  const notAttempted = Math.max(0, expected - attempted - missing - unavailable);
  return { expected, found, attempted, succeeded, failed, missing, unavailable, notAttempted };
}

/**
 * Apply publish results to the manifest. `defaultVersion` changes only after
 * a successful publish when `setAsDefault` is requested. A failed publish
 * leaves the previous default in place, even if a pending default was stored.
 */
export function applyVersionPublishResult(
  manifest: DocumentManifest,
  input: {
    versionId: string;
    notes: VersionNote[];
    report: Pick<SyncReport, "items" | "ignored">;
    setAsDefault?: boolean;
    sourceLocale?: string;
    at?: number;
    missingFiles?: string[];
    unavailableFiles?: string[];
    attempted?: number;
  },
): VersionPublishOutcome {
  const at = input.at ?? Date.now();
  const previousDefaultVersion = manifest.defaultVersion;
  const counts = buildVersionPublishCounts({
    notes: input.notes,
    report: input.report,
    missingFiles: input.missingFiles,
    unavailableFiles: input.unavailableFiles,
    attempted: input.attempted,
  });
  const succeeded = versionPublishSucceeded(input.report, {
    expectedCount: input.notes.length,
    notes: input.notes,
    missingFiles: input.missingFiles,
    unavailableFiles: input.unavailableFiles,
  });
  let next = cloneManifest(manifest);
  const version = findVersion(next, input.versionId);
  const locales = summarizeLocales(input.notes, input.report.items, version.locales);

  for (const summary of locales) {
    const state = version.locales[summary.locale] ?? {
      locale: summary.locale,
      stale: false,
      publishStatus: "unpublished" as const,
    };
    state.publishStatus = summary.publishStatus;
    if (summary.publishStatus === "published") state.publishedAt = at;
    if (summary.failed > 0 || summary.conflicts > 0) {
      const first = summary.items.find((item) => !SUCCESS_ACTIONS.includes(item.action));
      state.lastError = first?.message ?? first?.action;
    } else {
      delete state.lastError;
    }
    version.locales[summary.locale] = state;
  }

  if (succeeded) {
    const sourceLocale = input.sourceLocale ?? next.sourceLocale;
    if (sourceLocale) {
      const updated = input.report.items.filter((item) => item.action === "created" || item.action === "updated");
      for (const item of updated) {
        const note = input.notes.find((candidate) => candidate.localPath === item.localPath);
        if (!note || note.locale !== sourceLocale) continue;
        next = markTranslationsStale(next, {
          versionId: input.versionId,
          pageKey: sharedPageKey({
            documentId: next.documentId,
            version: input.versionId,
            locale: note.locale,
            pageKey: note.pageKey,
          }),
          sourceLocale,
          at,
        });
      }
    }
  }

  if (input.setAsDefault) {
    next.pendingDefaultVersion = input.versionId;
  }

  let defaultVersionSwitched = false;
  if (input.setAsDefault && succeeded) {
    next.defaultVersion = input.versionId;
    delete next.pendingDefaultVersion;
    defaultVersionSwitched = previousDefaultVersion !== input.versionId;
  } else if (input.setAsDefault && !succeeded) {
    // Keep the previous official version. pendingDefaultVersion stays for retry.
    if (previousDefaultVersion) next.defaultVersion = previousDefaultVersion;
    else delete next.defaultVersion;
  }

  const finalVersion = findVersion(next, input.versionId);
  const finalLocales = summarizeLocales(input.notes, input.report.items, finalVersion.locales);

  return {
    documentId: next.documentId,
    versionId: input.versionId,
    success: succeeded,
    defaultVersionSwitched,
    previousDefaultVersion,
    defaultVersion: next.defaultVersion,
    pendingDefaultVersion: next.pendingDefaultVersion,
    locales: finalLocales,
    manifest: next,
    reason: succeeded
      ? input.setAsDefault
        ? "publish-succeeded-default-updated"
        : "publish-succeeded"
      : input.missingFiles && input.missingFiles.length > 0
        ? "publish-failed-missing-files"
        : "publish-failed-default-unchanged",
    counts,
    ...(input.missingFiles && input.missingFiles.length > 0 ? { missingFiles: input.missingFiles } : {}),
    ...(input.unavailableFiles && input.unavailableFiles.length > 0 ? { unavailableFiles: input.unavailableFiles } : {}),
  };
}

export function notesForVersionPublish(
  manifest: DocumentManifest,
  versionId: string,
  locales?: string[],
): VersionNote[] {
  const version = findVersion(manifest, versionId);
  const allowed = locales && locales.length > 0 ? new Set(locales) : null;
  const notes: VersionNote[] = [];
  for (const page of version.pages) {
    for (const [locale, entry] of Object.entries(page.locales)) {
      if (allowed && !allowed.has(locale)) continue;
      notes.push({
        localPath: entry.localPath,
        locale,
        pageKey: page.pageKey,
        remotePath: entry.remotePath,
      });
    }
  }
  return notes;
}

function summarizeLocales(
  notes: VersionNote[],
  items: SyncItemResult[],
  localeState: Record<string, VersionLocaleState>,
): LocalePublishSummary[] {
  const byLocale = new Map<string, SyncItemResult[]>();
  for (const note of notes) {
    const item = items.find((candidate) => candidate.localPath === note.localPath);
    if (!item) continue;
    const list = byLocale.get(note.locale) ?? [];
    list.push(item);
    byLocale.set(note.locale, list);
  }
  const locales = unique([...Object.keys(localeState), ...notes.map((note) => note.locale), ...byLocale.keys()]);
  return locales
    .filter((locale) => byLocale.has(locale) || notes.some((note) => note.locale === locale))
    .map((locale) => {
      const localeItems = byLocale.get(locale) ?? [];
      const failed = localeItems.filter((item) => item.action === "error").length;
      const conflicts = localeItems.filter((item) =>
        item.action === "conflict" || item.action === "remote-changed" || item.action === "adopted",
      ).length;
      const skipped = localeItems.filter((item) => item.action === "skipped").length;
      const published = localeItems.filter((item) => item.action === "created" || item.action === "updated" || item.action === "skipped").length;
      const allOk = localeItems.length > 0 && localeItems.every((item) => SUCCESS_ACTIONS.includes(item.action));
      const publishStatus: LocalePublishStatus = allOk ? "published" : localeItems.length === 0 ? "unpublished" : "failed";
      return {
        locale,
        published,
        failed,
        conflicts,
        skipped,
        stale: Boolean(localeState[locale]?.stale),
        publishStatus,
        items: localeItems,
      };
    });
}

function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}
