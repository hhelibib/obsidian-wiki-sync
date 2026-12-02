import type { DocumentIdentity, PageRecord } from "../types";

export interface RecordLookupInput {
  localPath: string;
  siteId: string;
  identity?: DocumentIdentity;
  remotePageId?: string;
  remotePath?: string;
  /** Paths that still belong to other notes in this run and must not be stolen. */
  occupiedPaths?: Iterable<string>;
}

export interface RecordLookupResult {
  key: string;
  record: PageRecord;
  migratedFrom?: string;
}

/**
 * Find a stored page record for a note. Prefer the current localPath, then
 * reuse a record from a previous path when the remote page id or document
 * identity matches and that old path is no longer occupied.
 *
 * Records remain keyed by localPath in data.json; this only migrates the
 * entry when a file was moved.
 */
export function findRecordForNote(records: Record<string, PageRecord>, input: RecordLookupInput): RecordLookupResult | undefined {
  const current = records[input.localPath];
  if (current) return { key: input.localPath, record: current };

  const occupied = new Set([...(input.occupiedPaths ?? [])].map((path) => path.replace(/\\/g, "/")));
  occupied.add(input.localPath.replace(/\\/g, "/"));

  let fallback: RecordLookupResult | undefined;
  for (const [key, record] of Object.entries(records)) {
    if (occupied.has(key.replace(/\\/g, "/"))) continue;
    if (record.siteId && record.siteId !== input.siteId) continue;
    if (matchesMovedRecord(record, input)) {
      return { key, record, migratedFrom: key };
    }
    if (!fallback && looseIdentityMatch(record, input)) {
      fallback = { key, record, migratedFrom: key };
    }
  }
  return fallback;
}

export function relocateRecord(
  records: Record<string, PageRecord>,
  found: RecordLookupResult,
  localPath: string,
): PageRecord {
  if (found.key === localPath) return found.record;
  const moved: PageRecord = { ...found.record, localPath };
  delete records[found.key];
  records[localPath] = moved;
  return moved;
}

function matchesMovedRecord(record: PageRecord, input: RecordLookupInput): boolean {
  if (input.remotePageId && record.remotePageId && record.remotePageId === input.remotePageId) return true;
  if (input.identity?.pageKey && record.identity?.pageKey && record.identity.pageKey === input.identity.pageKey) {
    return true;
  }
  return false;
}

function looseIdentityMatch(record: PageRecord, input: RecordLookupInput): boolean {
  if (!input.remotePath || !record.remotePath) return false;
  if (record.remotePath !== input.remotePath) return false;
  const recordLocale = record.identity?.locale;
  const inputLocale = input.identity?.locale;
  if (recordLocale && inputLocale && recordLocale !== inputLocale) return false;
  return true;
}
