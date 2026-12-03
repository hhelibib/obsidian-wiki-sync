import type { DocumentCenterCounts, DocumentCenterFilter } from "../document-center";

export function describeDocumentCenterCounts(counts: DocumentCenterCounts): string {
  return [
    `文档 ${counts.total}`,
    `已映射 ${counts.mapped}`,
    `已同步 ${counts.synced}`,
    `待推送 ${counts.pendingPush}`,
    `远端有变化 ${counts.remoteChanged}`,
    `冲突 ${counts.conflict}`,
    `待审核 ${counts.pendingReview}`,
    `翻译过期 ${counts.translationStale}`,
    `未纳入管理 ${counts.unmanaged}`,
  ].join("  ·  ");
}

export function emptyDocumentCenterFilter(): DocumentCenterFilter {
  return {};
}
