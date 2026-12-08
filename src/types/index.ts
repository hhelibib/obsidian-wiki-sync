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

export type { OperatorSource, ResolvedSyncTarget, SyncAction, SyncBaseline, SyncHistoryEntry, SyncItemResult, SyncPlanItem, SyncReport, SyncResultAction, SyncTargetIssue } from "./sync";
export { buildSyncReport } from "./sync";

export type { AssetRecord, PageRecord, PageSyncStatus, StoredData, WikiSyncSettings } from "./stored";
export { DEFAULT_SETTINGS, SCHEMA_VERSION } from "./stored";

export type {
  DocumentManifest,
  DocumentVersion,
  LocalePublishStatus,
  VersionLocaleState,
  VersionPage,
  VersionPageLocale,
  VersionStatus,
} from "./documents";
export { ALLOWED_STATUS_TRANSITIONS, DEFAULT_DOCUMENT_SCHEMA_VERSION, LOCALE_PUBLISH_STATUSES, VERSION_STATUSES } from "./documents";

export type {
  CollaborationStage,
  GitWorkflowHook,
  PageOwnership,
  ReviewBatch,
  ReviewItem,
  ReviewStatus,
  SyncOperator,
} from "./collaboration";
export { ALLOWED_REVIEW_TRANSITIONS, RECOMMENDED_PUBLISH_FLOW, REVIEW_STATUSES, reservedGitWorkflow } from "./collaboration";

export type {
  LocaleLayout,
  PullAction,
  PullItemResult,
  PullPlan,
  PullPlanItem,
  PullRecord,
  PullReport,
  PullRequest,
  PullResolution,
} from "./pull";

export type {
  MappingConfigV2,
  MappingDefinition,
  SiteMappingConfig,
  ResolvedPath,
  MappingError,
  MappingErrorCode,
  MappingValidationIssue,
  MappingValidationResult,
  PathMapperResult,
} from "./mapping-v2";
export { isMappingError } from "./mapping-v2";

export type {
  ClassifiedFrontmatter,
  MetadataBlockParseResult,
  MetadataBlockStatus,
  MetadataCodec,
  MetadataDiagnostic,
  MetadataDiagnosticCode,
  PluginPropertyFillResult,
  WikiPageFields,
  WikiPluginProperties,
} from "./metadata";

export type {
  ObsidianNotePayload,
  TransformErr,
  TransformOk,
  TransformResult,
  TransformerDiagnostic,
  TransformerDiagnosticCode,
  UnifiedMarkdown,
  UnifiedSourceFormat,
  WikiJsPagePayload,
} from "./document";

export type { SyncErrorCode, StructuredSyncError } from "./error-codes";
export {
  mapMappingErrorToSyncErrorCode,
  mapVersionGateToSyncErrorCode,
  inferSyncErrorCodeFromMessage,
  structuredError,
} from "./error-codes";
