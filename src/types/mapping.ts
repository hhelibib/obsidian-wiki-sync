export type MappingStrategy = "same" | "separate" | "hybrid";

/** One path rule inside `.wiki-sync/config.yaml`. First match wins. */
export interface MappingRule {
  match: string;
  strategy: MappingStrategy;
  siteId?: string;
  locale?: string;
  remotePrefix?: string;
}

/**
 * Project mapping config. This is not device-private sync state and is not
 * stored in `data.json`.
 *
 * - `same`: remote path mirrors the vault path (extension removed).
 * - `separate`: remote path is `remotePrefix` plus the path under the matched rule,
 *   or plus the whole vault path when no rule matched.
 * - `hybrid`: an explicit wiki path is used as-is; otherwise the path is mirrored.
 *
 * An explicit wiki path overrides the generated path for every strategy.
 */
export interface WikiMappingConfig {
  strategy: MappingStrategy;
  siteId?: string;
  defaultLocale?: string;
  remotePrefix?: string;
  rules: MappingRule[];
}

export interface MappingRequest {
  localPath: string;
  wikiPath?: string;
  locale?: string;
  siteId?: string;
}

export interface ResolvedPageMapping {
  localPath: string;
  siteId: string;
  locale: string;
  remotePath: string;
  strategy: MappingStrategy;
}

export interface MappingConflict {
  siteId: string;
  locale: string;
  remotePath: string;
  localPaths: string[];
}

export interface MappingBatch {
  /** Notes that can be synced. Conflicting notes are omitted. */
  items: ResolvedPageMapping[];
  conflicts: MappingConflict[];
}
