import type { LoadedDocumentManifest } from "../documents";
import type { MappingPreviewRow } from "../mapping/preview";
import type { ReviewBatch, SyncHistoryEntry, PageRecord } from "../types";
import type { PullRecord } from "../types/pull";
import type {
  DocumentCenterPullStatus,
  DocumentCenterPushStatus,
  DocumentCenterReviewStatus,
  DocumentCenterRow,
} from "./model";

export interface DocumentCenterFile {
  localPath: string;
  title?: string;
  frontmatter?: Record<string, unknown>;
}

export interface DocumentCenterInput {
  files: DocumentCenterFile[];
  mappingRows?: MappingPreviewRow[];
  manifests?: LoadedDocumentManifest[];
  pushRecords?: Record<string, PageRecord>;
  pullRecords?: Record<string, PullRecord>;
  reviewBatches?: ReviewBatch[];
  history?: SyncHistoryEntry[];
}

interface ManifestHit {
  documentId: string;
  title?: string;
  version: string;
  versionStatus?: string;
  pageKey?: string;
  locale?: string;
  remotePath?: string;
  owner?: string;
  translationStale?: boolean;
}

function normalizePath(path: string): string {
  return path.replace(/\\/g, "/").replace(/^\.\//, "");
}

function titleFromPath(localPath: string): string {
  const base = normalizePath(localPath).split("/").pop() ?? localPath;
  return base.replace(/\.md$/i, "");
}

function wikiField(frontmatter: Record<string, unknown> | undefined, key: string): string | undefined {
  if (!frontmatter) return undefined;
  const wiki = frontmatter.wiki;
  if (wiki && typeof wiki === "object") {
    const value = (wiki as Record<string, unknown>)[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  const dotted = frontmatter[`wiki.${key}`] ?? frontmatter[`wikiPath`];
  if (key === "path" && typeof frontmatter.wikiPath === "string" && frontmatter.wikiPath.trim()) {
    return String(frontmatter.wikiPath).trim();
  }
  if (typeof dotted === "string" && dotted.trim()) return dotted.trim();
  return undefined;
}

function mappingByPath(rows: MappingPreviewRow[] | undefined): Map<string, MappingPreviewRow> {
  const map = new Map<string, MappingPreviewRow>();
  for (const row of rows ?? []) map.set(normalizePath(row.localPath), row);
  return map;
}

function pullByPath(records: Record<string, PullRecord> | undefined): Map<string, PullRecord> {
  const map = new Map<string, PullRecord>();
  for (const record of Object.values(records ?? {})) map.set(normalizePath(record.localPath), record);
  return map;
}

function manifestIndex(manifests: LoadedDocumentManifest[] | undefined): Map<string, ManifestHit> {
  const map = new Map<string, ManifestHit>();
  for (const loaded of manifests ?? []) {
    const manifest = loaded.manifest;
    for (const version of manifest.versions) {
      for (const page of version.pages) {
        for (const locale of Object.values(page.locales)) {
          map.set(normalizePath(locale.localPath), {
            documentId: manifest.documentId,
            title: manifest.title,
            version: version.id,
            versionStatus: version.status,
            pageKey: page.pageKey,
            locale: locale.locale,
            remotePath: locale.remotePath,
            owner: manifest.localeOwners?.[locale.locale] ?? manifest.owner,
            translationStale: locale.stale,
          });
        }
      }
    }
  }
  return map;
}

function reviewForPath(localPath: string, batches: ReviewBatch[] | undefined): DocumentCenterReviewStatus {
  const path = normalizePath(localPath);
  const matches = (batches ?? [])
    .filter((batch) => batch.items.some((item) => normalizePath(item.localPath) === path))
    .sort((a, b) => (b.reviewedAt ?? b.requestedAt) - (a.reviewedAt ?? a.requestedAt));
  const batch = matches[0];
  if (!batch) return "none";
  const item = batch.items.find((entry) => normalizePath(entry.localPath) === path);
  if (item?.stale || batch.stale) return "stale";
  return (item?.reviewStatus ?? batch.status) as DocumentCenterReviewStatus;
}

function verifiedOperator(localPath: string, history: SyncHistoryEntry[] | undefined, fallback?: string): string | undefined {
  const path = normalizePath(localPath);
  const entries = (history ?? [])
    .filter((entry) => normalizePath(entry.localPath) === path && entry.operatorVerified && entry.operator?.name)
    .sort((a, b) => b.at - a.at);
  return entries[0]?.operator?.name ?? fallback;
}

function pushStatusFor(
  record: PageRecord | undefined,
  mapped: boolean,
  mappingInvalid: boolean,
): DocumentCenterPushStatus {
  if (mappingInvalid) return "error";
  if (record) return record.status;
  if (mapped) return "new";
  return "unmapped";
}

function pullStatusFor(record: PullRecord | undefined): DocumentCenterPullStatus {
  if (!record) return "not-pulled";
  if (record.status === "error") return "conflict";
  return record.status;
}

export function aggregateDocumentCenter(input: DocumentCenterInput): DocumentCenterRow[] {
  const mappings = mappingByPath(input.mappingRows);
  const pulls = pullByPath(input.pullRecords);
  const manifests = manifestIndex(input.manifests);
  const seen = new Set<string>();
  const rows: DocumentCenterRow[] = [];

  for (const file of input.files) {
    const localPath = normalizePath(file.localPath);
    seen.add(localPath);
    const mapping = mappings.get(localPath);
    const record = input.pushRecords?.[localPath] ?? Object.values(input.pushRecords ?? {}).find((item) => normalizePath(item.localPath) === localPath);
    const pull = pulls.get(localPath);
    const manifest = manifests.get(localPath);
    const fmPath = wikiField(file.frontmatter, "path");
    const mapped = Boolean(mapping || record || manifest?.remotePath || fmPath);
    const mappingInvalid = mapping?.status === "conflict" || mapping?.status === "invalid";
    const title =
      (typeof file.frontmatter?.title === "string" && file.frontmatter.title.trim()) ||
      file.title ||
      titleFromPath(localPath);
    rows.push({
      localPath,
      title,
      siteId: mapping?.siteId ?? record?.siteId ?? wikiField(file.frontmatter, "siteId"),
      remotePath: mapping?.remotePath ?? record?.remotePath ?? manifest?.remotePath ?? fmPath,
      locale: mapping?.locale ?? record?.identity.locale ?? manifest?.locale ?? wikiField(file.frontmatter, "locale"),
      mappingSource: mapping?.source ?? (fmPath ? "frontmatter" : record ? "record" : manifest ? "collection" : undefined),
      documentId: mapping?.documentId ?? record?.identity.documentId ?? manifest?.documentId,
      version: mapping?.version ?? record?.identity.version ?? manifest?.version,
      versionStatus: manifest?.versionStatus,
      pageKey: mapping?.pageKey ?? record?.identity.pageKey ?? manifest?.pageKey,
      pushStatus: pushStatusFor(record, mapped, Boolean(mappingInvalid)),
      pullStatus: pullStatusFor(pull),
      reviewStatus: reviewForPath(localPath, input.reviewBatches),
      translationStale: manifest?.translationStale ?? false,
      owner: manifest?.owner,
      lastSyncedAt: record?.lastSyncedAt,
      lastOperator: verifiedOperator(localPath, input.history, undefined),
      lastPulledAt: pull?.lastPulledAt,
      remotePageId: record?.remotePageId ?? pull?.remotePageId ?? wikiField(file.frontmatter, "pageId"),
      lastError: record?.lastError ?? pull?.lastError,
      pushLocalHash: record?.lastSyncedLocalHash,
      pushRemoteHash: record?.observedRemoteHash ?? record?.lastSyncedRemoteHash,
      pullLocalHash: pull?.lastPulledLocalHash,
      pullRemoteHash: pull?.observedRemoteHash ?? pull?.lastPulledRemoteHash,
    });
  }

  return rows.sort((a, b) => a.localPath.localeCompare(b.localPath));
}
