export type MappingStrategy = "same" | "separate" | "hybrid";

/** How a note got its remote path. */
export type MappingSource = "explicit-path" | "rule" | "collection" | "default";

/** One path rule inside `.wiki-sync/config.yaml`. First match wins over document collections. */
export interface MappingRule {
  match: string;
  strategy: MappingStrategy;
  siteId?: string;
  locale?: string;
  version?: string;
  remotePrefix?: string;
}

/** A folder of notes mapped to a remote root. */
export interface DocumentCollection {
  localRoot: string;
  remoteRoot?: string;
  strategy?: MappingStrategy;
  siteId?: string;
  locale?: string;
  version?: string;
}

/**
 * Project mapping config. This is not device-private sync state and is not
 * stored in `data.json`.
 *
 * Priority when resolving a note:
 * 1. explicit `wiki.path` or legacy `wikiPath`
 * 2. per-page `rules`
 * 3. `documents` collection mapping
 * 4. default path generation from the top-level strategy
 *
 * - `same`: remote path mirrors the vault path (extension removed).
 * - `separate`: remote path is `remotePrefix` / `remoteRoot` plus the path under the matched rule or collection.
 * - `hybrid`: an explicit wiki path is used as-is; otherwise the path is mirrored.
 *
 * An explicit wiki path overrides the generated path for every strategy.
 */
export interface WikiMappingConfig {
  schemaVersion: number;
  strategy: MappingStrategy;
  siteId?: string;
  defaultLocale?: string;
  defaultVersion?: string;
  remotePrefix?: string;
  documents: DocumentCollection[];
  rules: MappingRule[];
}

export const DEFAULT_MAPPING_CONFIG: WikiMappingConfig = {
  schemaVersion: 1,
  strategy: "hybrid",
  documents: [],
  rules: [],
};

export interface MappingRequest {
  localPath: string;
  wikiPath?: string;
  locale?: string;
  siteId?: string;
  version?: string;
}

export interface ResolvedPageMapping {
  localPath: string;
  siteId: string;
  locale: string;
  version: string;
  remotePath: string;
  strategy: MappingStrategy;
  source: MappingSource;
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
