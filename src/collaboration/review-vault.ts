import { parse, stringify } from "yaml";
import type { ReviewBatch } from "../types/collaboration";
import type { DocumentVault } from "../documents/vault";
import { parseOperator } from "./operator";
import { parseReviewStatus } from "./review";

export const REVIEW_DIR = ".wiki-sync/reviews";

export function parseReviewBatch(text: string, fallbackId = ""): ReviewBatch {
  let raw: unknown;
  try {
    raw = parse(text);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`审核批次 YAML 无法解析：${message}`);
  }
  if (!isRecord(raw)) throw new Error("审核批次必须是映射");
  const id = optionalString(raw.id) ?? fallbackId;
  if (!id) throw new Error("审核批次缺少 id");
  if (!Array.isArray(raw.items) || raw.items.length === 0) throw new Error("审核批次没有页面");
  const status = parseReviewStatus(raw.status, "pending-review");
  const batchStatus = status === "draft" ? "pending-review" : status;
  const batch: ReviewBatch = {
    id,
    items: raw.items.map((item, index) => {
      if (!isRecord(item)) throw new Error(`审核批次第 ${index + 1} 项不是映射`);
      const localPath = optionalString(item.localPath);
      if (!localPath) throw new Error(`审核批次第 ${index + 1} 项缺少 localPath`);
      const entry = {
        localPath,
        reviewStatus: parseReviewStatus(item.reviewStatus, "pending-review"),
        ...(optionalString(item.pageKey) ? { pageKey: optionalString(item.pageKey) } : {}),
        ...(optionalString(item.locale) ? { locale: optionalString(item.locale) } : {}),
        ...(optionalString(item.owner) ? { owner: optionalString(item.owner) } : {}),
        ...(optionalString(item.languageOwner) ? { languageOwner: optionalString(item.languageOwner) } : {}),
        ...(optionalString(item.submittedHash) ? { submittedHash: optionalString(item.submittedHash) } : {}),
        ...(optionalString(item.approvedHash) ? { approvedHash: optionalString(item.approvedHash) } : {}),
        ...(item.stale === true ? { stale: true } : {}),
        ...(optionalString(item.staleReason) ? { staleReason: optionalString(item.staleReason) } : {}),
      };
      return entry;
    }),
    status: batchStatus as ReviewBatch["status"],
    requestedAt: typeof raw.requestedAt === "number" ? raw.requestedAt : 0,
  };
  const documentId = optionalString(raw.documentId);
  const versionId = optionalString(raw.versionId);
  if (documentId) batch.documentId = documentId;
  if (versionId) batch.versionId = versionId;
  if (Array.isArray(raw.locales)) {
    batch.locales = raw.locales.map((item) => optionalString(item)).filter((item): item is string => Boolean(item));
  }
  const requestedBy = parseOperator(raw.requestedBy);
  const reviewedBy = parseOperator(raw.reviewedBy);
  if (requestedBy) batch.requestedBy = requestedBy;
  if (reviewedBy) batch.reviewedBy = reviewedBy;
  if (typeof raw.reviewedAt === "number") batch.reviewedAt = raw.reviewedAt;
  if (typeof raw.submittedAt === "number") batch.submittedAt = raw.submittedAt;
  else batch.submittedAt = batch.requestedAt;
  if (optionalString(raw.manifestRevision)) batch.manifestRevision = optionalString(raw.manifestRevision);
  if (raw.stale === true) batch.stale = true;
  if (optionalString(raw.staleReason)) batch.staleReason = optionalString(raw.staleReason);
  if (optionalString(raw.comment)) batch.comment = optionalString(raw.comment);
  return batch;
}

export function stringifyReviewBatch(batch: ReviewBatch): string {
  return stringify({
    id: batch.id,
    ...(batch.documentId ? { documentId: batch.documentId } : {}),
    ...(batch.versionId ? { versionId: batch.versionId } : {}),
    ...(batch.locales ? { locales: batch.locales } : {}),
    status: batch.status,
    requestedAt: batch.requestedAt,
    ...(batch.submittedAt != null ? { submittedAt: batch.submittedAt } : {}),
    ...(batch.reviewedAt != null ? { reviewedAt: batch.reviewedAt } : {}),
    ...(batch.requestedBy ? { requestedBy: batch.requestedBy } : {}),
    ...(batch.reviewedBy ? { reviewedBy: batch.reviewedBy } : {}),
    ...(batch.manifestRevision ? { manifestRevision: batch.manifestRevision } : {}),
    ...(batch.stale ? { stale: true } : {}),
    ...(batch.staleReason ? { staleReason: batch.staleReason } : {}),
    ...(batch.comment ? { comment: batch.comment } : {}),
    items: batch.items,
  });
}

export function reviewPathFor(id: string): string {
  const safe = id.trim().replace(/[\\/]/g, "-");
  if (!safe) throw new Error("审核批次 id 不能为空");
  return `${REVIEW_DIR}/${safe}.yaml`;
}

export async function loadReviewBatches(vault: DocumentVault): Promise<ReviewBatch[]> {
  const files = vault.listFiles ? await vault.listFiles() : [];
  const paths = files.filter((path) => path.replace(/\\/g, "/").startsWith(`${REVIEW_DIR}/`) && /\.(ya?ml)$/i.test(path));
  const batches: ReviewBatch[] = [];
  for (const path of paths) {
    const fallback = path.replace(/^.*\//, "").replace(/\.(ya?ml)$/i, "");
    batches.push(parseReviewBatch(await vault.read(path), fallback));
  }
  return batches.sort((a, b) => b.requestedAt - a.requestedAt);
}

export async function saveReviewBatch(vault: DocumentVault, batch: ReviewBatch): Promise<string> {
  if (vault.mkdir) {
    try {
      await vault.mkdir(REVIEW_DIR);
    } catch {
      // already exists
    }
  }
  const path = reviewPathFor(batch.id);
  await vault.write(path, stringifyReviewBatch(batch));
  return path;
}

export function latestBatchFor(batches: ReviewBatch[], documentId: string, versionId: string, locales?: string[]): ReviewBatch | undefined {
  const matches = batches.filter((batch) => batch.documentId === documentId && batch.versionId === versionId);
  if (locales && locales.length > 0) {
    const wanted = [...new Set(locales.map((item) => item.trim()).filter(Boolean))].sort().join("|");
    const scoped = matches.filter((batch) => {
      const have = [...new Set((batch.locales ?? []).map((item) => item.trim()).filter(Boolean))].sort().join("|");
      return have === wanted;
    });
    return pickLatest(scoped);
  }
  return pickLatest(matches);
}

function pickLatest(batches: ReviewBatch[]): ReviewBatch | undefined {
  return [...batches].sort((left, right) => (right.reviewedAt ?? right.requestedAt ?? 0) - (left.reviewedAt ?? left.requestedAt ?? 0))[0];
}

function optionalString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
