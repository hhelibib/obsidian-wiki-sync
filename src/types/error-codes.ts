/**
 * Unified sync error codes (design 07 §11). Progressive adoption.
 */
export type SyncErrorCode =
  | "MAPPING_NOT_FOUND"
  | "MAPPING_AMBIGUOUS"
  | "MAPPING_COLLISION"
  | "PATH_OUTSIDE_ROOT"
  | "IDENTITY_UNRESOLVED"
  | "IDENTITY_COLLISION"
  | "LEGACY_PATH_MISMATCH"
  | "FRONTMATTER_INVALID"
  | "METADATA_BLOCK_MISSING"
  | "METADATA_BLOCK_DUPLICATED"
  | "METADATA_PARSE_ERROR"
  | "METADATA_SCHEMA_UNSUPPORTED"
  | "VERSION_MISSING"
  | "VERSION_INVALID"
  | "VERSION_DOWNGRADE_BLOCKED"
  | "BASE_SNAPSHOT_MISSING"
  | "CONFLICT_REQUIRES_RESOLUTION"
  | "SYNC_COMMIT_PARTIAL";

export interface StructuredSyncError {
  code: SyncErrorCode;
  message: string;
  retryable?: boolean;
  needsUserAction?: boolean;
  phase?: string;
}
