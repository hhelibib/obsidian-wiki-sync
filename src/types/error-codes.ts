/**
 * Unified sync error codes (design 07 §11). Progressive adoption.
 */
import type { MappingErrorCode } from "./mapping-v2";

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

export function mapMappingErrorToSyncErrorCode(code: MappingErrorCode): SyncErrorCode {
  switch (code) {
    case "ambiguous":
      return "MAPPING_AMBIGUOUS";
    case "path-escape":
    case "invalid-path":
      return "PATH_OUTSIDE_ROOT";
    case "no-match":
    case "disabled":
    case "site-not-found":
      return "MAPPING_NOT_FOUND";
    case "unclaimed":
      return "IDENTITY_UNRESOLVED";
    default:
      return "MAPPING_NOT_FOUND";
  }
}

export function mapVersionGateToSyncErrorCode(code: string): SyncErrorCode {
  switch (code) {
    case "downgrade-blocked":
      return "VERSION_DOWNGRADE_BLOCKED";
    case "invalid-local":
    case "invalid-remote":
      return "VERSION_INVALID";
    case "needs-version-initialization":
    case "missing-local":
    case "missing-remote":
      return "VERSION_MISSING";
    case "silent-upgrade-blocked":
      return "VERSION_INVALID";
    case "scope-mismatch":
      return "IDENTITY_COLLISION";
    case "claim-required":
      return "IDENTITY_UNRESOLVED";
    default:
      return "VERSION_INVALID";
  }
}

/** Best-effort message → code for prepare/metadata guards (keeps message for UI). */
export function inferSyncErrorCodeFromMessage(message: string | undefined | null): SyncErrorCode | undefined {
  if (!message) return undefined;
  const m = message.toLowerCase();
  if (m.includes("legacypathmismatch")) return "LEGACY_PATH_MISMATCH";
  if (m.includes("versioncode") || m.includes("needsversioninitialization")) return "VERSION_MISSING";
  if (m.includes("downgrade")) return "VERSION_DOWNGRADE_BLOCKED";
  if (m.includes("duplicated")) return "METADATA_BLOCK_DUPLICATED";
  if (m.includes("unsupported") && m.includes("metadata")) return "METADATA_SCHEMA_UNSUPPORTED";
  if (m.includes("metadata") && (m.includes("invalid") || m.includes("parse"))) return "METADATA_PARSE_ERROR";
  if (m.includes("metadata") && m.includes("missing")) return "METADATA_BLOCK_MISSING";
  if (m.includes("ambiguous")) return "MAPPING_AMBIGUOUS";
  if (m.includes("collision") && m.includes("mapping")) return "MAPPING_COLLISION";
  if (m.includes("pathmapper") && m.includes("no-match")) return "MAPPING_NOT_FOUND";
  if (m.includes("conflict") || m.includes("requires resolution")) return "CONFLICT_REQUIRES_RESOLUTION";
  if (m.includes("partial")) return "SYNC_COMMIT_PARTIAL";
  if (m.includes("base") && m.includes("missing")) return "BASE_SNAPSHOT_MISSING";
  if (m.includes("wiki") && m.includes("冲突")) return "FRONTMATTER_INVALID";
  if (m.includes("frontmatter")) return "FRONTMATTER_INVALID";
  return undefined;
}

export function structuredError(
  code: SyncErrorCode,
  message: string,
  extra?: Partial<Omit<StructuredSyncError, "code" | "message">>,
): StructuredSyncError {
  return { code, message, ...extra };
}
