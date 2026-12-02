export type { DocumentIdentity, WikiNoteMeta } from "./identity";
export {
  buildDocumentIdentity,
  legacyDocumentIdentity,
  explicitWikiPath,
  migrateLegacyFrontmatter,
  parseDocumentIdentity,
} from "./identity";

export type {
  DocumentCollection,
  MappingBatch,
  MappingConflict,
  MappingRequest,
  MappingRule,
  MappingSource,
  MappingStrategy,
  ResolvedPageMapping,
  WikiMappingConfig,
} from "./mapping";
export { DEFAULT_MAPPING_CONFIG } from "./mapping";

export type { SyncAction, SyncBaseline, SyncHistoryEntry, SyncItemResult, SyncPlanItem, SyncReport, SyncResultAction } from "./sync";
export { buildSyncReport } from "./sync";

export type { AssetRecord, PageRecord, PageSyncStatus, StoredData, WikiSyncSettings } from "./stored";
export { DEFAULT_SETTINGS, SCHEMA_VERSION } from "./stored";
