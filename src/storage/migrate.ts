import { legacyDocumentIdentity, parseDocumentIdentity } from "../types/identity";
import { sanitizeOperator } from "../collaboration/operator";
import { buildIdentityIndex } from "./identity-index";
import { parsePullRecords } from "../pull/records";
import { migrateToDocumentSyncStates } from "../sync/state";
import {
  DEFAULT_SETTINGS,
  SCHEMA_VERSION,
  type AssetRecord,
  type PageRecord,
  type PageSyncStatus,
  type StoredData,
  type SyncHistoryEntry,
  type WikiSyncSettings,
} from "../types";

const PAGE_STATUSES: readonly PageSyncStatus[] = ["synced", "local-changed", "remote-changed", "conflict", "adopt", "error"];

export interface MigrationResult {
  data: StoredData;
  /** True when the caller should rewrite data.json with the migrated shape. */
  changed: boolean;
}

/**
 * Upgrade plugin data to the current `schemaVersion`.
 * Legacy records are path-keyed and use `wikiPath`, `pageId`, `contentHash`,
 * and `lastSyncTime`. The token is copied through untouched; SecretStorage
 * adoption stays in the plugin load path.
 */
export function migrateStoredData(raw: unknown): MigrationResult {
  if (raw == null) {
    return { data: emptyData(), changed: false };
  }
  if (!isRecord(raw)) {
    return { data: emptyData(), changed: true };
  }

  const version = raw.schemaVersion;
  if (typeof version === "number" && version > SCHEMA_VERSION) {
    return { data: raw as unknown as StoredData, changed: false };
  }

  const records = migrateRecords(raw.records);
  const history = migrateHistory(raw.syncHistory);
  const identityIndex = buildIdentityIndex(records.records);
  const pullRecords = parsePullRecords(raw.pullRecords);
  const existingUnified = isRecord(raw.documentSyncStates) ? (raw.documentSyncStates as StoredData["documentSyncStates"]) : undefined;
  const documentSyncStates = existingUnified && Object.keys(existingUnified).length > 0
    ? existingUnified
    : migrateToDocumentSyncStates({ pageRecords: records.records, pullRecords });
  const changed = version !== SCHEMA_VERSION || records.changed || history.changed || !isRecord(raw.identityIndex) || !existingUnified;

  return {
    data: {
      schemaVersion: SCHEMA_VERSION,
      settings: mergeSettings(raw.settings),
      records: records.records,
      assets: copyAssets(raw.assets),
      identityIndex,
      pullRecords,
      documentSyncStates,
      ...(isRecord(raw.baselineSnapshots) ? { baselineSnapshots: raw.baselineSnapshots as StoredData["baselineSnapshots"] } : {}),
      ...(isRecord(raw.v2BaseSnapshots) ? { v2BaseSnapshots: raw.v2BaseSnapshots as StoredData["v2BaseSnapshots"] } : {}),
      ...(isRecord(raw.deletionRecords) ? { deletionRecords: raw.deletionRecords as StoredData["deletionRecords"] } : {}),
      ...(isRecord(raw.deletionTombstones) ? { deletionTombstones: raw.deletionTombstones as StoredData["deletionTombstones"] } : {}),
      ...(history.entries ? { syncHistory: history.entries } : {}),
    },
    changed,
  };
}

function emptyData(): StoredData {
  return {
    schemaVersion: SCHEMA_VERSION,
    settings: { ...DEFAULT_SETTINGS },
    records: {},
    assets: {},
    pullRecords: {},
    documentSyncStates: {},
  };
}

function mergeSettings(raw: unknown): WikiSyncSettings {
  const source = isRecord(raw) ? raw : {};
  return {
    ...DEFAULT_SETTINGS,
    ...pickSettings(source),
  };
}

function pickSettings(source: Record<string, unknown>): Partial<WikiSyncSettings> {
  const settings: Partial<WikiSyncSettings> = {};
  if (typeof source.baseUrl === "string") settings.baseUrl = source.baseUrl;
  if (typeof source.apiToken === "string") settings.apiToken = source.apiToken;
  if (typeof source.siteId === "string") settings.siteId = source.siteId;
  if (typeof source.locale === "string") settings.locale = source.locale;
  if (source.publishState === "draft" || source.publishState === "published") settings.publishState = source.publishState;
  if (typeof source.assetFolder === "string") settings.assetFolder = source.assetFolder;
  if (typeof source.queueServerRender === "boolean") settings.queueServerRender = source.queueServerRender;
  if (typeof source.requireReviewBeforeVersionPublish === "boolean") {
    settings.requireReviewBeforeVersionPublish = source.requireReviewBeforeVersionPublish;
  }
  return settings;
}

function migrateRecords(raw: unknown): { records: Record<string, PageRecord>; changed: boolean } {
  if (raw == null) return { records: {}, changed: false };
  if (!isRecord(raw)) return { records: {}, changed: true };
  const records: Record<string, PageRecord> = {};
  let changed = false;
  for (const [key, value] of Object.entries(raw)) {
    const upgraded = upgradeRecord(key, value);
    if (!upgraded) {
      changed = true;
      continue;
    }
    records[key] = upgraded.record;
    if (upgraded.changed) changed = true;
  }
  return { records, changed };
}

function upgradeRecord(key: string, value: unknown): { record: PageRecord; changed: boolean } | null {
  if (!isRecord(value)) return null;
  if (isCurrentRecord(value)) return { record: value as unknown as PageRecord, changed: false };

  const localPath = typeof value.localPath === "string" ? value.localPath : key;
  const remotePath =
    typeof value.remotePath === "string" ? value.remotePath : typeof value.wikiPath === "string" ? value.wikiPath : "";
  const remotePageId = firstString(value.remotePageId, value.pageId);
  const lastSyncedLocalHash = firstString(value.lastSyncedLocalHash, value.contentHash) ?? "";
  const lastSyncedRemoteHash = typeof value.lastSyncedRemoteHash === "string" ? value.lastSyncedRemoteHash : "";
  const lastSyncedAt =
    typeof value.lastSyncedAt === "number"
      ? value.lastSyncedAt
      : typeof value.lastSyncTime === "number"
        ? value.lastSyncTime
        : 0;
  const identity = parseDocumentIdentity(value.identity) ?? legacyDocumentIdentity(localPath, remotePath);
  const record: PageRecord = {
    identity,
    localPath,
    remotePath,
    lastSyncedLocalHash,
    lastSyncedRemoteHash,
    lastSyncedAt,
    status: normalizeStatus(value.status),
  };
  const siteId = typeof value.siteId === "string" ? value.siteId : undefined;
  if (siteId) record.siteId = siteId;
  if (remotePageId) record.remotePageId = remotePageId;
  if (typeof value.remoteRevisionId === "string" && value.remoteRevisionId) record.remoteRevisionId = value.remoteRevisionId;
  if (typeof value.lastError === "string") record.lastError = value.lastError;
  if (typeof value.observedRemoteHash === "string" && value.observedRemoteHash) {
    record.observedRemoteHash = value.observedRemoteHash;
  }
  return { record, changed: true };
}

function isCurrentRecord(value: Record<string, unknown>): boolean {
  return (
    parseDocumentIdentity(value.identity) !== null &&
    typeof value.localPath === "string" &&
    typeof value.remotePath === "string" &&
    typeof value.lastSyncedLocalHash === "string" &&
    typeof value.lastSyncedRemoteHash === "string" &&
    typeof value.lastSyncedAt === "number" &&
    isStatus(value.status) &&
    !("wikiPath" in value) &&
    !("pageId" in value) &&
    !("contentHash" in value) &&
    !("lastSyncTime" in value)
  );
}

function copyAssets(raw: unknown): Record<string, AssetRecord> {
  if (!isRecord(raw)) return {};
  const assets: Record<string, AssetRecord> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (isRecord(value)) assets[key] = value as unknown as AssetRecord;
  }
  return assets;
}

function migrateHistory(raw: unknown): { entries?: SyncHistoryEntry[]; changed: boolean } {
  if (raw == null) return { changed: false };
  if (!Array.isArray(raw)) return { entries: [], changed: true };
  const entries: SyncHistoryEntry[] = [];
  let stripped = false;
  for (const item of raw) {
    if (!isRecord(item) || typeof item.at !== "number" || typeof item.localPath !== "string" || typeof item.action !== "string") {
      continue;
    }
    const entry: SyncHistoryEntry = { at: item.at, localPath: item.localPath, action: item.action };
    if (typeof item.message === "string") entry.message = item.message;
    if (isRecord(item.operator) && Object.keys(item.operator).some((key) => /token|password|secret|authorization|apikey|api_key/i.test(key))) {
      stripped = true;
    }
    const operator = sanitizeOperator(item.operator);
    if (operator) entry.operator = operator;
    entries.push(entry);
  }
  if (entries.length !== raw.length || stripped) return { entries, changed: true };
  return { entries, changed: false };
}

function normalizeStatus(value: unknown): PageSyncStatus {
  return isStatus(value) ? value : "error";
}

function isStatus(value: unknown): value is PageSyncStatus {
  return typeof value === "string" && (PAGE_STATUSES as readonly string[]).includes(value);
}

function firstString(...values: unknown[]): string | undefined {
  for (const value of values) {
    if (typeof value === "string" && value.length > 0) return value;
  }
  return undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
