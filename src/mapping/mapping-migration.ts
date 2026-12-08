import type { DocumentCollection, MappingRule, WikiMappingConfig } from "../types/mapping";
import type { MappingConfigV2, MappingDefinition, SiteMappingConfig } from "../types/mapping-v2";
import { parseMappingConfigV2, serializeMappingConfigV2 } from "./mapping-config-v2";
import { normalizeLocalPath, normalizeRemotePath } from "./path-normalizer";

export interface MappingMigrationSnapshot {
  schemaVersion: number;
  savedAt: number;
  rawYaml: string;
}

export interface MappingMigrationResult {
  ok: boolean;
  config?: MappingConfigV2;
  snapshot?: MappingMigrationSnapshot;
  message?: string;
  alreadyV2?: boolean;
}

export interface MigrateMappingOptions {
  siteName?: string;
  baseUrl?: string;
  originalYaml?: string;
  defaultSiteId?: string;
}

/**
 * Convert v1 WikiMappingConfig → MappingConfigV2.
 * On failure returns ok:false and does not yield a half-built config.
 * When originalYaml is provided, snapshot supports rollback.
 */
export function migrateMappingConfigToV2(
  v1: WikiMappingConfig,
  options: MigrateMappingOptions = {},
): MappingMigrationResult {
  const snapshot: MappingMigrationSnapshot | undefined = options.originalYaml
    ? {
        schemaVersion: typeof v1.schemaVersion === "number" ? v1.schemaVersion : 1,
        savedAt: Date.now(),
        rawYaml: options.originalYaml,
      }
    : undefined;

  try {
    const siteId = (v1.siteId?.trim() || options.defaultSiteId || "default-site").trim();
    const locale = v1.defaultLocale?.trim();
    const mappings = buildMappingsFromV1(v1, siteId, locale);

    const site: SiteMappingConfig = {
      siteId,
      name: options.siteName?.trim() || siteId,
      baseUrl: options.baseUrl?.trim() || "https://example.invalid",
      ...(locale ? { locale } : {}),
      mappings,
    };

    const config = parseMappingConfigV2({ schemaVersion: 2, sites: [site] });
    return { ok: true, config, snapshot };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : String(error),
      snapshot,
    };
  }
}

/** Restore original YAML from a migration snapshot. */
export function rollbackMappingMigration(snapshot: MappingMigrationSnapshot): string {
  return snapshot.rawYaml;
}

/**
 * Idempotent entry: v2 YAML parses as-is; v1 YAML migrates via parseV1.
 * Repeated ensure on already-v2 result is stable.
 */
export function ensureMappingConfigV2FromYaml(
  yamlText: string,
  options: MigrateMappingOptions & {
    parseV1: (text: string) => WikiMappingConfig;
  },
): MappingMigrationResult {
  const trimmed = yamlText.trim();
  if (!trimmed) return { ok: false, message: "empty mapping config" };

  if (detectSchemaVersion(yamlText) === 2) {
    try {
      return { ok: true, config: parseMappingConfigV2(yamlText), alreadyV2: true };
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : String(error) };
    }
  }

  try {
    const v1 = options.parseV1(yamlText);
    return migrateMappingConfigToV2(v1, { ...options, originalYaml: yamlText });
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
}

export function mappingConfigV2ToYaml(config: MappingConfigV2): string {
  return serializeMappingConfigV2(config);
}

function buildMappingsFromV1(
  v1: WikiMappingConfig,
  defaultSiteId: string,
  defaultLocale?: string,
): MappingDefinition[] {
  const documents = v1.documents ?? [];
  if (documents.length > 0) {
    return documents.map((doc, index) => collectionToMapping(doc, defaultSiteId, index, defaultLocale));
  }

  const fromRules = (v1.rules ?? [])
    .map((rule, index) => ruleToMapping(rule, defaultSiteId, index, defaultLocale, v1.remotePrefix))
    .filter((item): item is MappingDefinition => item != null);

  if (fromRules.length > 0) return fromRules;

  // Last resort: single default mapping so schema v2 remains usable.
  return [
    {
      mappingId: "default",
      siteId: defaultSiteId,
      localRoot: normalizeLocalPath("vault"),
      remoteRoot: v1.remotePrefix?.trim()
        ? normalizeRemotePath(v1.remotePrefix)
        : normalizeRemotePath("/vault"),
      ...(defaultLocale ? { locale: defaultLocale } : {}),
      enabled: true,
    },
  ];
}

function collectionToMapping(
  document: DocumentCollection,
  defaultSiteId: string,
  index: number,
  defaultLocale?: string,
): MappingDefinition {
  const siteId = document.siteId?.trim() || defaultSiteId;
  const localRoot = normalizeLocalPath(document.localRoot);
  const remoteRoot = normalizeRemotePath(document.remoteRoot?.trim() || document.localRoot);
  const locale = document.locale?.trim() || defaultLocale;
  return {
    mappingId: `docs-${index + 1}`,
    siteId,
    localRoot,
    remoteRoot,
    ...(locale ? { locale } : {}),
    enabled: true,
  };
}

function ruleToMapping(
  rule: MappingRule,
  defaultSiteId: string,
  index: number,
  defaultLocale: string | undefined,
  configPrefix: string | undefined,
): MappingDefinition | null {
  const folder = folderPrefixFromGlob(rule.match);
  if (!folder) return null;
  const remote = rule.remotePrefix?.trim() || configPrefix?.trim() || folder;
  const locale = rule.locale?.trim() || defaultLocale;
  return {
    mappingId: `rule-${index + 1}`,
    siteId: rule.siteId?.trim() || defaultSiteId,
    localRoot: normalizeLocalPath(folder),
    remoteRoot: normalizeRemotePath(remote),
    ...(locale ? { locale } : {}),
    enabled: true,
  };
}

/** `journal/**` → `journal`; rejects patterns that are not a clear folder prefix. */
function folderPrefixFromGlob(pattern: string): string | null {
  const normalized = pattern.replace(/\\/g, "/").trim();
  if (!normalized || normalized.startsWith("**")) return null;
  const star = normalized.indexOf("*");
  if (star === -1) {
    return normalized.replace(/\/$/, "") || null;
  }
  const before = normalized.slice(0, star).replace(/\/$/, "");
  if (!before || before.includes("*")) return null;
  return before;
}

function detectSchemaVersion(yamlText: string): number | null {
  const match = yamlText.match(/^\s*schemaVersion\s*:\s*(\d+)\s*$/m);
  if (!match) return null;
  return Number(match[1]);
}
