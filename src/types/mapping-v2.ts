/**
 * Mapping config schema v2 (design 07 §4 / ISSUE-090-010).
 * Coexists with v1 WikiMappingConfig; do not break v1 parsers.
 */

export interface MappingDefinition {
  mappingId: string;
  siteId: string;
  localRoot: string;
  remoteRoot: string;
  locale?: string;
  enabled: boolean;
}

export interface SiteMappingConfig {
  siteId: string;
  name: string;
  baseUrl: string;
  locale?: string;
  mappings: MappingDefinition[];
}

export interface MappingConfigV2 {
  schemaVersion: 2;
  sites: SiteMappingConfig[];
}

export type MappingErrorCode =
  | "no-match"
  | "ambiguous"
  | "path-escape"
  | "invalid-path"
  | "disabled"
  | "site-not-found"
  | "unclaimed";

export interface MappingError {
  ok: false;
  code: MappingErrorCode;
  message: string;
  candidates?: string[];
}

export interface ResolvedPath {
  siteId: string;
  mappingId: string;
  localPath: string;
  remotePath: string;
  relativePath: string;
  pageKey: string;
  locale: string;
}

export interface MappingValidationIssue {
  code: "duplicate-mapping-id" | "duplicate-site-id" | "empty-root" | "overlap" | "remote-collision" | "invalid-path";
  message: string;
  mappingIds?: string[];
  siteId?: string;
}

export interface MappingValidationResult {
  ok: boolean;
  issues: MappingValidationIssue[];
}

export type PathMapperResult = ResolvedPath | MappingError;

export function isMappingError(value: PathMapperResult): value is MappingError {
  return typeof value === "object" && value !== null && (value as MappingError).ok === false;
}
