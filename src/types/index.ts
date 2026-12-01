export type { DocumentIdentity, WikiNoteMeta } from "./identity";
export {
  buildDocumentIdentity,
  legacyDocumentIdentity,
  migrateLegacyFrontmatter,
  parseDocumentIdentity,
} from "./identity";

export type {
  MappingBatch,
  MappingConflict,
  MappingRequest,
  MappingRule,
  MappingStrategy,
  ResolvedPageMapping,
  WikiMappingConfig,
} from "./mapping";

export type { SyncAction, SyncBaseline, SyncHistoryEntry, SyncItemResult, SyncPlanItem, SyncReport, SyncResultAction } from "./sync";

export type { AssetRecord, PageRecord, PageSyncStatus, StoredData, WikiSyncSettings } from "./stored";
export { DEFAULT_SETTINGS, SCHEMA_VERSION } from "./stored";
