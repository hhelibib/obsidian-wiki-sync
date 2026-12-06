import type { PullRecord, PullRecordStatus } from "../types/pull";
import { normalizeLocalPathKey } from "./resolver";

export function pullRecordKey(siteId: string, remotePageId: string, locale: string): string {
  return `${siteId}::${remotePageId}::${locale}`;
}

export function findPullRecord(
  records: Record<string, PullRecord>,
  input: { siteId: string; remotePageId?: string; locale?: string; localPath?: string },
): PullRecord | undefined {
  if (input.remotePageId && input.locale) {
    const direct = records[pullRecordKey(input.siteId, input.remotePageId, input.locale)];
    if (direct) return direct;
  }
  return Object.values(records).find((record) => {
    if (record.siteId !== input.siteId) return false;
    if (input.remotePageId && record.remotePageId === input.remotePageId && (!input.locale || record.locale === input.locale)) {
      return true;
    }
    return Boolean(input.localPath && normalizeLocalPathKey(record.localPath) === normalizeLocalPathKey(input.localPath));
  });
}

/**
 * Upsert by page identity only (site + remotePageId + locale).
 * Does not delete other identities that happen to share a localPath — that
 * collision must be blocked at plan time instead of silently wiping baselines.
 */
export function upsertPullRecord(records: Record<string, PullRecord>, record: PullRecord): void {
  const key = pullRecordKey(record.siteId, record.remotePageId, record.locale);
  records[key] = record;
}

export function findPullRecordsByLocalPath(
  records: Record<string, PullRecord>,
  localPath: string,
): PullRecord[] {
  const key = normalizeLocalPathKey(localPath);
  return Object.values(records).filter((record) => normalizeLocalPathKey(record.localPath) === key);
}

export function pulledRecord(input: {
  previous?: PullRecord;
  siteId: string;
  remotePageId: string;
  remotePath: string;
  locale: string;
  localPath: string;
  remoteHash: string;
  localHash: string;
  at?: number;
}): PullRecord {
  return {
    siteId: input.siteId,
    remotePageId: input.remotePageId,
    remotePath: input.remotePath,
    locale: input.locale,
    localPath: input.localPath,
    lastPulledRemoteHash: input.remoteHash,
    lastPulledLocalHash: input.localHash,
    lastPulledAt: input.at ?? Date.now(),
    status: "pulled",
  };
}

export function pendingPullRecord(input: {
  previous?: PullRecord;
  siteId: string;
  remotePageId: string;
  remotePath: string;
  locale: string;
  localPath: string;
  status: PullRecordStatus;
  observedRemoteHash?: string;
  message?: string;
}): PullRecord {
  return {
    siteId: input.siteId,
    remotePageId: input.remotePageId,
    remotePath: input.remotePath,
    locale: input.locale,
    localPath: input.localPath,
    lastPulledRemoteHash: input.previous?.lastPulledRemoteHash ?? "",
    lastPulledLocalHash: input.previous?.lastPulledLocalHash ?? "",
    lastPulledAt: input.previous?.lastPulledAt ?? 0,
    status: input.status,
    ...(input.observedRemoteHash ? { observedRemoteHash: input.observedRemoteHash } : {}),
    ...(input.message ? { lastError: input.message } : {}),
  };
}

export function parsePullRecords(raw: unknown): Record<string, PullRecord> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const records: Record<string, PullRecord> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const parsed = parseOne(value);
    if (parsed) records[key] = parsed;
  }
  return records;
}

function parseOne(value: unknown): PullRecord | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const item = value as Record<string, unknown>;
  if (typeof item.siteId !== "string" || typeof item.remotePageId !== "string" || typeof item.remotePath !== "string") return undefined;
  if (typeof item.locale !== "string" || typeof item.localPath !== "string") return undefined;
  if (typeof item.lastPulledRemoteHash !== "string" || typeof item.lastPulledLocalHash !== "string") return undefined;
  if (typeof item.lastPulledAt !== "number") return undefined;
  const status = item.status;
  if (!isStatus(status)) return undefined;
  const record: PullRecord = {
    siteId: item.siteId,
    remotePageId: item.remotePageId,
    remotePath: item.remotePath,
    locale: item.locale,
    localPath: item.localPath,
    lastPulledRemoteHash: item.lastPulledRemoteHash,
    lastPulledLocalHash: item.lastPulledLocalHash,
    lastPulledAt: item.lastPulledAt,
    status,
  };
  if (typeof item.observedRemoteHash === "string") record.observedRemoteHash = item.observedRemoteHash;
  if (typeof item.lastError === "string") record.lastError = item.lastError;
  return record;
}

function isStatus(value: unknown): value is PullRecord["status"] {
  return value === "pulled" || value === "local-changed" || value === "remote-changed" || value === "conflict" || value === "remote-missing" || value === "error";
}
