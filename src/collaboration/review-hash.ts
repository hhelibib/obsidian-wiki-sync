import { sha256Text } from "../content/paths";
import { splitMarkdownFrontmatter } from "../documents/frontmatter-rewrite";
import { findVersion } from "../documents/manifest";
import type { DocumentManifest } from "../types";
import { migrateLegacyFrontmatter } from "../types";
import type { ReviewBatch, ReviewItem } from "../types/collaboration";

export const REVIEW_HASH_VERSION = 1;

export interface ReviewHashInput {
  localPath: string;
  remotePath?: string;
  title?: string;
  description?: string;
  locale?: string;
  publishState?: string;
  tags?: string[] | null;
  body: string;
  assetHashes: Record<string, string>;
}

export interface ReviewFreshness {
  fresh: boolean;
  reason: string;
  staleItems: string[];
  staleReason?: string;
}

/**
 * Canonical payload for a review lock. Includes the frontmatter fields that
 * affect a Wiki.js publish, the note body, and hashes of referenced attachments.
 */
export function canonicalReviewPayload(input: ReviewHashInput): Record<string, unknown> {
  const tags = input.tags ? [...input.tags].filter(Boolean).sort() : null;
  const assetHashes: Record<string, string> = {};
  for (const key of Object.keys(input.assetHashes).sort()) {
    assetHashes[key] = input.assetHashes[key];
  }
  return {
    version: REVIEW_HASH_VERSION,
    localPath: input.localPath.replace(/\\/g, "/"),
    remotePath: input.remotePath ?? "",
    title: input.title ?? "",
    description: input.description ?? "",
    locale: input.locale ?? "",
    publishState: input.publishState ?? "",
    tags,
    body: normalizeBody(input.body),
    assetHashes,
  };
}

export async function hashReviewContent(input: ReviewHashInput): Promise<string> {
  return sha256Text(JSON.stringify(canonicalReviewPayload(input)));
}

export function reviewHashInputFromMarkdown(
  localPath: string,
  markdown: string,
  extras?: { remotePath?: string; locale?: string; assetHashes?: Record<string, string> },
): ReviewHashInput {
  const split = splitMarkdownFrontmatter(markdown);
  const meta = migrateLegacyFrontmatter(split.data);
  return {
    localPath,
    remotePath: extras?.remotePath ?? meta.path,
    title: meta.title,
    description: meta.description,
    locale: extras?.locale ?? meta.locale,
    publishState: meta.publishState,
    tags: meta.tags ?? null,
    body: split.body,
    assetHashes: extras?.assetHashes ?? {},
  };
}

export function manifestVersionSnapshot(manifest: DocumentManifest, versionId: string, locales?: string[]): {
  documentId: string;
  versionId: string;
  pages: Array<{ pageKey: string; locales: Array<{ locale: string; localPath: string; remotePath: string }> }>;
} {
  const version = findVersion(manifest, versionId);
  const allowed = locales && locales.length > 0 ? new Set(locales) : null;
  return {
    documentId: manifest.documentId,
    versionId,
    pages: version.pages.map((page) => ({
      pageKey: page.pageKey,
      locales: Object.values(page.locales)
        .filter((entry) => !allowed || allowed.has(entry.locale))
        .map((entry) => ({
          locale: entry.locale,
          localPath: entry.localPath.replace(/\\/g, "/"),
          remotePath: entry.remotePath,
        }))
        .sort((a, b) => a.locale.localeCompare(b.locale) || a.localPath.localeCompare(b.localPath)),
    })),
  };
}

export async function hashManifestRevision(
  manifest: DocumentManifest,
  versionId: string,
  locales?: string[],
): Promise<string> {
  return sha256Text(JSON.stringify(manifestVersionSnapshot(manifest, versionId, locales)));
}

export function evaluateReviewFreshness(input: {
  batch: ReviewBatch;
  currentHashes: Record<string, string>;
  manifestRevision?: string;
}): ReviewFreshness {
  const staleItems: string[] = [];
  if (input.manifestRevision && input.batch.manifestRevision && input.manifestRevision !== input.batch.manifestRevision) {
    return {
      fresh: false,
      reason: "manifest-changed",
      staleItems: input.batch.items.map((item) => item.localPath),
      staleReason: "版本清单已变化，需重新提交审核",
    };
  }
  const missingInput: string[] = [];
  for (const item of input.batch.items) {
    const locked = item.approvedHash ?? item.submittedHash;
    if (!locked) {
      staleItems.push(item.localPath);
      continue;
    }
    const current = input.currentHashes[item.localPath];
    if (!current) {
      missingInput.push(item.localPath);
      continue;
    }
    if (current !== locked) staleItems.push(item.localPath);
  }
  if (missingInput.length > 0) {
    return {
      fresh: false,
      reason: "incomplete-input",
      staleItems: missingInput,
      staleReason: "审核校验输入不完整：批次内页面缺少当前哈希，不能当作内容已变化或审核过期",
    };
  }
  if (staleItems.length > 0) {
    const missingLock = input.batch.items.some((item) => !item.approvedHash && !item.submittedHash);
    return {
      fresh: false,
      reason: missingLock ? "batch-missing-hash" : "content-changed",
      staleItems,
      staleReason: missingLock
        ? "审核批次没有锁定内容哈希，需重新提交审核"
        : "审核通过后内容已变化，需重新提交审核",
    };
  }
  return { fresh: true, reason: "hashes-match", staleItems: [] };
}

export function normalizeLocaleList(locales?: string[]): string[] {
  return [...new Set((locales ?? []).map((item) => item.trim()).filter(Boolean))].sort();
}

export function localesMatch(left?: string[], right?: string[]): boolean {
  const a = normalizeLocaleList(left);
  const b = normalizeLocaleList(right);
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

export function assertPublishLocalesMatchBatch(batch: { locales?: string[] }, publishLocales?: string[]): void {
  if (!batch.locales || batch.locales.length === 0) return;
  const expected = normalizeLocaleList(batch.locales);
  const actual = normalizeLocaleList(publishLocales ?? batch.locales);
  if (!localesMatch(expected, actual)) {
    throw new Error("发布语言范围与已批准审核批次不一致，需按相同 Locale 范围重新提交审核");
  }
}

export function applyReviewStale(batch: ReviewBatch, freshness: ReviewFreshness): ReviewBatch {
  if (freshness.fresh) {
    return {
      ...batch,
      stale: false,
      items: batch.items.map((item) => {
        const next = { ...item };
        delete next.stale;
        delete next.staleReason;
        return next;
      }),
    };
  }
  const staleSet = new Set(freshness.staleItems);
  return {
    ...batch,
    stale: true,
    staleReason: freshness.staleReason,
    items: batch.items.map((item) => {
      if (!staleSet.has(item.localPath)) {
        const next = { ...item };
        delete next.stale;
        delete next.staleReason;
        return next;
      }
      return { ...item, stale: true, staleReason: freshness.staleReason };
    }),
  };
}

export function lockedHashFor(item: ReviewItem): string | undefined {
  return item.approvedHash ?? item.submittedHash;
}

function normalizeBody(body: string): string {
  return body.replace(/\r\n/g, "\n").replace(/\s+$/u, "");
}
