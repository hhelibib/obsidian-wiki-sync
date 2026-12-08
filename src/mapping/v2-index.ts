/** Barrel for mapping schema v2 modules (ISSUE-090-010..013). */
export {
  normalizeLocalPath,
  normalizeRemotePath,
  toRemotePagePath,
  toLocalMarkdownPath,
  PathNormalizeError,
} from "./path-normalizer";
export { buildPageKey } from "./page-key";
export { validateMappingDefinitions, validateSites } from "./mapping-validator";
export { ConfigPathMapper, isMappingError } from "./path-mapper";
export type { PathMapper } from "./path-mapper";
export {
  parseMappingConfigV2,
  serializeMappingConfigV2,
  loadMappingConfigV2Safe,
  MappingConfigV2Error,
} from "./mapping-config-v2";
export {
  migrateMappingConfigToV2,
  rollbackMappingMigration,
  ensureMappingConfigV2FromYaml,
  mappingConfigV2ToYaml,
} from "./mapping-migration";
export type { MappingMigrationResult, MappingMigrationSnapshot, MigrateMappingOptions } from "./mapping-migration";
