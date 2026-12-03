import { parse, stringify } from "yaml";
import {
  DEFAULT_DOCUMENT_SCHEMA_VERSION,
  LOCALE_PUBLISH_STATUSES,
  VERSION_STATUSES,
  type DocumentManifest,
  type DocumentVersion,
  type LocalePublishStatus,
  type VersionLocaleState,
  type VersionPage,
  type VersionPageLocale,
  type VersionStatus,
} from "../types/documents";

export const DOCUMENT_MANIFEST_DIR = ".wiki-sync/documents";

/** Parse a `.wiki-sync/documents/<id>.yaml` manifest. Does not touch the filesystem. */
export function parseDocumentManifest(text: string, fallbackId = ""): DocumentManifest {
  let raw: unknown;
  try {
    raw = parse(text);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`文档清单 YAML 无法解析：${message}`);
  }
  if (!isRecord(raw)) throw new Error("文档清单必须是映射");

  const documentId = optionalString(raw.documentId) ?? optionalString(raw.id) ?? fallbackId.trim();
  if (!documentId) throw new Error("文档清单缺少 documentId");

  const locales = stringList(raw.locales);
  const versions = readVersions(raw.versions, locales);
  const defaultVersion = optionalScalar(raw.defaultVersion);
  if (defaultVersion && !versions.some((version) => version.id === defaultVersion)) {
    throw new Error(`文档清单的 defaultVersion ${defaultVersion} 不在 versions 中`);
  }
  const pendingDefaultVersion = optionalScalar(raw.pendingDefaultVersion);
  if (pendingDefaultVersion && !versions.some((version) => version.id === pendingDefaultVersion)) {
    throw new Error(`文档清单的 pendingDefaultVersion ${pendingDefaultVersion} 不在 versions 中`);
  }

  const manifest: DocumentManifest = {
    schemaVersion: readSchemaVersion(raw.schemaVersion),
    documentId,
    locales: locales.length > 0 ? locales : unique(versions.flatMap((version) => Object.keys(version.locales))),
    versions,
  };
  const title = optionalString(raw.title);
  const sourceLocale = optionalString(raw.sourceLocale) ?? optionalString(raw.defaultLocale);
  const owner = optionalString(raw.owner);
  const localeOwners = stringOwnerMap(raw.localeOwners);
  if (title) manifest.title = title;
  if (sourceLocale) manifest.sourceLocale = sourceLocale;
  if (owner) manifest.owner = owner;
  if (localeOwners) manifest.localeOwners = localeOwners;
  if (defaultVersion) manifest.defaultVersion = defaultVersion;
  if (pendingDefaultVersion) manifest.pendingDefaultVersion = pendingDefaultVersion;
  return manifest;
}

export function stringifyDocumentManifest(manifest: DocumentManifest): string {
  const payload: Record<string, unknown> = {
    schemaVersion: manifest.schemaVersion,
    documentId: manifest.documentId,
  };
  if (manifest.title) payload.title = manifest.title;
  if (manifest.defaultVersion) payload.defaultVersion = manifest.defaultVersion;
  if (manifest.pendingDefaultVersion) payload.pendingDefaultVersion = manifest.pendingDefaultVersion;
  if (manifest.sourceLocale) payload.sourceLocale = manifest.sourceLocale;
  if (manifest.owner) payload.owner = manifest.owner;
  if (manifest.localeOwners) payload.localeOwners = manifest.localeOwners;
  payload.locales = manifest.locales;
  payload.versions = manifest.versions.map(versionPayload);
  return stringify(payload);
}

export function manifestPathFor(documentId: string): string {
  const id = documentId.trim();
  if (!id || /[\\/]/.test(id) || id === "." || id === "..") {
    throw new Error("documentId 不能包含路径分隔符");
  }
  return `${DOCUMENT_MANIFEST_DIR}/${id}.yaml`;
}

export function createEmptyManifest(input: {
  documentId: string;
  title?: string;
  sourceLocale?: string;
  locales?: string[];
  defaultVersion?: string;
}): DocumentManifest {
  const documentId = input.documentId.trim();
  if (!documentId) throw new Error("documentId 不能为空");
  const locales = unique(input.locales ?? (input.sourceLocale ? [input.sourceLocale] : []));
  return {
    schemaVersion: DEFAULT_DOCUMENT_SCHEMA_VERSION,
    documentId,
    ...(input.title?.trim() ? { title: input.title.trim() } : {}),
    ...(input.sourceLocale?.trim() ? { sourceLocale: input.sourceLocale.trim() } : {}),
    ...(input.defaultVersion?.trim() ? { defaultVersion: input.defaultVersion.trim() } : {}),
    locales,
    versions: [],
  };
}

export function findVersion(manifest: DocumentManifest, versionId: string): DocumentVersion {
  const version = manifest.versions.find((item) => item.id === versionId);
  if (!version) throw new Error(`文档 ${manifest.documentId} 没有版本 ${versionId}`);
  return version;
}

export function cloneManifest(manifest: DocumentManifest): DocumentManifest {
  return parseDocumentManifest(stringifyDocumentManifest(manifest));
}

function versionPayload(version: DocumentVersion): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    id: version.id,
    status: version.status,
    createdAt: version.createdAt,
  };
  if (version.copiedFrom) payload.copiedFrom = version.copiedFrom;
  if (version.localRoot) payload.localRoot = version.localRoot;
  if (version.remoteRoot) payload.remoteRoot = version.remoteRoot;
  if (version.releaseNotesPageKey) payload.releaseNotesPageKey = version.releaseNotesPageKey;
  if (version.changeRecordRoot) payload.changeRecordRoot = version.changeRecordRoot;
  if (version.breakingChangesPageKey) payload.breakingChangesPageKey = version.breakingChangesPageKey;
  if (version.migrationPageKey) payload.migrationPageKey = version.migrationPageKey;
  payload.locales = Object.fromEntries(
    Object.entries(version.locales).map(([locale, state]) => [locale, localeStatePayload(state)]),
  );
  payload.pages = version.pages.map((page) => ({
    pageKey: page.pageKey,
    locales: Object.fromEntries(
      Object.entries(page.locales).map(([locale, item]) => [locale, pageLocalePayload(item)]),
    ),
  }));
  return payload;
}

function localeStatePayload(state: VersionLocaleState): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    stale: state.stale,
    publishStatus: state.publishStatus,
  };
  if (state.localRoot) payload.localRoot = state.localRoot;
  if (state.staleSince != null) payload.staleSince = state.staleSince;
  if (state.sourceLocale) payload.sourceLocale = state.sourceLocale;
  if (state.publishedAt != null) payload.publishedAt = state.publishedAt;
  if (state.lastError) payload.lastError = state.lastError;
  if (state.owner) payload.owner = state.owner;
  return payload;
}

function pageLocalePayload(item: VersionPageLocale): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    localPath: item.localPath,
    remotePath: item.remotePath,
    stale: item.stale,
  };
  if (item.staleSince != null) payload.staleSince = item.staleSince;
  if (item.sourceLocale) payload.sourceLocale = item.sourceLocale;
  return payload;
}

function readVersions(value: unknown, fallbackLocales: string[]): DocumentVersion[] {
  if (value == null) return [];
  if (!Array.isArray(value)) throw new Error("文档清单的 versions 必须是列表");
  const versions = value.map((item, index) => readVersion(item, index, fallbackLocales));
  const seen = new Set<string>();
  for (const version of versions) {
    if (seen.has(version.id)) throw new Error(`文档清单存在重复版本 ${version.id}`);
    seen.add(version.id);
  }
  return versions;
}

function readVersion(value: unknown, index: number, fallbackLocales: string[]): DocumentVersion {
  if (!isRecord(value)) throw new Error(`文档清单第 ${index + 1} 个版本不是映射`);
  const id = optionalScalar(value.id) ?? optionalScalar(value.version);
  if (!id) throw new Error(`文档清单第 ${index + 1} 个版本缺少 id`);
  const status = readStatus(value.status, index);
  const createdAt = optionalNumber(value.createdAt) ?? 0;
  const locales = readLocaleStates(value.locales, fallbackLocales);
  const version: DocumentVersion = {
    id,
    status,
    createdAt,
    locales,
    pages: readPages(value.pages, id),
  };
  const copiedFrom = optionalScalar(value.copiedFrom);
  const localRoot = optionalString(value.localRoot);
  const remoteRoot = optionalString(value.remoteRoot);
  const releaseNotesPageKey = optionalString(value.releaseNotesPageKey);
  const changeRecordRoot = optionalString(value.changeRecordRoot);
  const breakingChangesPageKey = optionalString(value.breakingChangesPageKey);
  const migrationPageKey = optionalString(value.migrationPageKey);
  if (copiedFrom) version.copiedFrom = copiedFrom;
  if (localRoot) version.localRoot = localRoot;
  if (remoteRoot) version.remoteRoot = remoteRoot;
  if (releaseNotesPageKey) version.releaseNotesPageKey = releaseNotesPageKey;
  if (changeRecordRoot) version.changeRecordRoot = changeRecordRoot;
  if (breakingChangesPageKey) version.breakingChangesPageKey = breakingChangesPageKey;
  if (migrationPageKey) version.migrationPageKey = migrationPageKey;
  return version;
}

function readLocaleStates(value: unknown, fallbackLocales: string[]): Record<string, VersionLocaleState> {
  if (value == null) {
    return Object.fromEntries(fallbackLocales.map((locale) => [locale, emptyLocaleState(locale)]));
  }
  if (!isRecord(value)) throw new Error("版本的 locales 必须是映射");
  const result: Record<string, VersionLocaleState> = {};
  for (const [locale, raw] of Object.entries(value)) {
    const code = locale.trim();
    if (!code) continue;
    if (raw == null || typeof raw === "boolean") {
      result[code] = emptyLocaleState(code);
      continue;
    }
    if (!isRecord(raw)) throw new Error(`版本语言 ${code} 必须是映射`);
    const state: VersionLocaleState = {
      locale: code,
      stale: Boolean(raw.stale),
      publishStatus: readPublishStatus(raw.publishStatus),
    };
    const localRoot = optionalString(raw.localRoot);
    const sourceLocale = optionalString(raw.sourceLocale);
    const staleSince = optionalNumber(raw.staleSince);
    const publishedAt = optionalNumber(raw.publishedAt);
    const lastError = optionalString(raw.lastError);
    if (localRoot) state.localRoot = localRoot;
    if (sourceLocale) state.sourceLocale = sourceLocale;
    if (staleSince != null) state.staleSince = staleSince;
    if (publishedAt != null) state.publishedAt = publishedAt;
    if (lastError) state.lastError = lastError;
    const owner = optionalString(raw.owner);
    if (owner) state.owner = owner;
    result[code] = state;
  }
  return result;
}

function emptyLocaleState(locale: string): VersionLocaleState {
  return { locale, stale: false, publishStatus: "unpublished" };
}

function readPages(value: unknown, versionId: string): VersionPage[] {
  if (value == null) return [];
  if (!Array.isArray(value)) throw new Error(`版本 ${versionId} 的 pages 必须是列表`);
  return value.map((item, index) => {
    if (!isRecord(item)) throw new Error(`版本 ${versionId} 第 ${index + 1} 个页面不是映射`);
    const pageKey = optionalString(item.pageKey) ?? optionalString(item.key);
    if (!pageKey) throw new Error(`版本 ${versionId} 第 ${index + 1} 个页面缺少 pageKey`);
    if (!isRecord(item.locales)) throw new Error(`页面 ${pageKey} 的 locales 必须是映射`);
    const locales: Record<string, VersionPageLocale> = {};
    for (const [locale, raw] of Object.entries(item.locales)) {
      if (!isRecord(raw)) throw new Error(`页面 ${pageKey} 的语言 ${locale} 必须是映射`);
      const localPath = optionalString(raw.localPath);
      const remotePath = optionalString(raw.remotePath);
      if (!localPath || !remotePath) {
        throw new Error(`页面 ${pageKey} 的语言 ${locale} 缺少 localPath 或 remotePath`);
      }
      const entry: VersionPageLocale = {
        locale,
        localPath: normalizeLocal(localPath),
        remotePath,
        stale: Boolean(raw.stale),
      };
      const staleSince = optionalNumber(raw.staleSince);
      const sourceLocale = optionalString(raw.sourceLocale);
      if (staleSince != null) entry.staleSince = staleSince;
      if (sourceLocale) entry.sourceLocale = sourceLocale;
      locales[locale] = entry;
    }
    return { pageKey, locales };
  });
}

function readStatus(value: unknown, index: number): VersionStatus {
  const text = optionalString(value) ?? "draft";
  if ((VERSION_STATUSES as readonly string[]).includes(text)) return text as VersionStatus;
  throw new Error(`文档清单第 ${index + 1} 个版本的 status 无效：${text}`);
}

function readPublishStatus(value: unknown): LocalePublishStatus {
  const text = optionalString(value) ?? "unpublished";
  if ((LOCALE_PUBLISH_STATUSES as readonly string[]).includes(text)) return text as LocalePublishStatus;
  throw new Error(`publishStatus 无效：${text}`);
}

function readSchemaVersion(value: unknown): number {
  if (value == null || value === "") return DEFAULT_DOCUMENT_SCHEMA_VERSION;
  if (typeof value === "number" && Number.isInteger(value) && value > 0) return value;
  if (typeof value === "string" && /^\d+$/.test(value.trim())) {
    const parsed = Number(value.trim());
    if (parsed > 0) return parsed;
  }
  throw new Error("文档清单的 schemaVersion 必须是正整数");
}

function stringList(value: unknown): string[] {
  if (value == null) return [];
  if (!Array.isArray(value)) throw new Error("文档清单的 locales 必须是列表");
  return unique(value.map((item) => optionalString(item)).filter((item): item is string => Boolean(item)));
}

function unique(values: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    if (seen.has(value)) continue;
    seen.add(value);
    result.push(value);
  }
  return result;
}

function optionalString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function optionalScalar(value: unknown): string | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return optionalString(value);
}

function optionalNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Number(value);
  return undefined;
}

function normalizeLocal(path: string): string {
  return path.replace(/\\/g, "/").replace(/^\/+/, "");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringOwnerMap(value: unknown): Record<string, string> | undefined {
  if (!isRecord(value)) return undefined;
  const result: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value)) {
    const owner = optionalString(entry);
    if (key.trim() && owner) result[key.trim()] = owner;
  }
  return Object.keys(result).length > 0 ? result : undefined;
}
