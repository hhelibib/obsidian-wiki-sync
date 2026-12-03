import type { PageRecord } from "../types";

export function identityIndexKey(input: {
  siteId?: string;
  documentId?: string;
  pageKey?: string;
  locale?: string;
  remotePageId?: string;
}): string | undefined {
  const siteId = input.siteId?.trim();
  if (!siteId) return undefined;
  if (input.remotePageId?.trim()) return `${siteId}::page:${input.remotePageId.trim()}`;
  const pageKey = input.pageKey?.trim();
  const documentId = input.documentId?.trim();
  const locale = input.locale?.trim();
  if (pageKey) return `${siteId}::key:${pageKey}`;
  if (documentId && locale) return `${siteId}::doc:${documentId}::${locale}`;
  return undefined;
}

export function buildIdentityIndex(records: Record<string, PageRecord>): Record<string, string> {
  const index: Record<string, string> = {};
  for (const [localPath, record] of Object.entries(records)) {
    const keys = [
      identityIndexKey({
        siteId: record.siteId,
        remotePageId: record.remotePageId,
      }),
      identityIndexKey({
        siteId: record.siteId,
        pageKey: record.identity?.pageKey,
        documentId: record.identity?.documentId,
        locale: record.identity?.locale,
      }),
    ];
    for (const key of keys) {
      if (key) index[key] = localPath;
    }
  }
  return index;
}

export function lookupByIdentity(
  index: Record<string, string> | undefined,
  records: Record<string, PageRecord>,
  input: {
    siteId: string;
    documentId?: string;
    pageKey?: string;
    locale?: string;
    remotePageId?: string;
  },
): { localPath: string; record: PageRecord } | undefined {
  if (!index) return undefined;
  const keys = [
    identityIndexKey({ siteId: input.siteId, remotePageId: input.remotePageId }),
    identityIndexKey({
      siteId: input.siteId,
      pageKey: input.pageKey,
      documentId: input.documentId,
      locale: input.locale,
    }),
  ];
  for (const key of keys) {
    if (!key) continue;
    const localPath = index[key];
    const record = localPath ? records[localPath] : undefined;
    if (record) return { localPath, record };
  }
  return undefined;
}
