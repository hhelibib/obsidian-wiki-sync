import { parse, stringify } from "yaml";
import type { MappingConfigV2, MappingDefinition, SiteMappingConfig } from "../types/mapping-v2";
import { validateSites } from "./mapping-validator";
import { normalizeLocalPath, normalizeRemotePath } from "./path-normalizer";

export class MappingConfigV2Error extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MappingConfigV2Error";
  }
}

/** Parse and validate MappingConfigV2 from YAML or object. Throws on illegal schema. */
export function parseMappingConfigV2(input: string | unknown): MappingConfigV2 {
  const raw = typeof input === "string" ? parseYaml(input) : input;
  if (!isRecord(raw)) throw new MappingConfigV2Error("mapping config v2 must be a mapping");
  if (raw.schemaVersion !== 2) {
    throw new MappingConfigV2Error(`schemaVersion must be 2, got ${String(raw.schemaVersion)}`);
  }
  if (!Array.isArray(raw.sites)) throw new MappingConfigV2Error("sites must be a list");

  const sites = raw.sites.map((site, index) => readSite(site, index));
  const validated = validateSites(sites);
  if (!validated.ok) {
    throw new MappingConfigV2Error(validated.issues.map((i) => i.message).join("; "));
  }
  return { schemaVersion: 2, sites };
}

/** Serialize v2 config to YAML text. */
export function serializeMappingConfigV2(config: MappingConfigV2): string {
  const normalized = parseMappingConfigV2(config);
  return stringify(normalized).trimEnd() + "\n";
}

/**
 * Safe load: returns lastGood when new text is illegal, without throwing.
 * Callers must keep lastGood themselves (store layer).
 */
export function loadMappingConfigV2Safe(
  text: string,
  lastGood: MappingConfigV2 | null,
): { config: MappingConfigV2 | null; error?: string; usedFallback: boolean } {
  try {
    return { config: parseMappingConfigV2(text), usedFallback: false };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (lastGood) return { config: lastGood, error: message, usedFallback: true };
    return { config: null, error: message, usedFallback: false };
  }
}

function parseYaml(text: string): unknown {
  try {
    return parse(text);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new MappingConfigV2Error(`YAML parse failed: ${message}`);
  }
}

function readSite(value: unknown, index: number): SiteMappingConfig {
  if (!isRecord(value)) throw new MappingConfigV2Error(`sites[${index}] must be a mapping`);
  const siteId = requiredString(value.siteId, `sites[${index}].siteId`);
  const name = requiredString(value.name, `sites[${index}].name`);
  const baseUrl = requiredString(value.baseUrl, `sites[${index}].baseUrl`);
  const locale = optionalString(value.locale);
  if (!Array.isArray(value.mappings)) {
    throw new MappingConfigV2Error(`sites[${index}].mappings must be a list`);
  }
  const mappings = value.mappings.map((item, mi) => readMapping(item, siteId, index, mi));
  return {
    siteId,
    name,
    baseUrl,
    ...(locale ? { locale } : {}),
    mappings,
  };
}

function readMapping(value: unknown, siteId: string, siteIndex: number, mappingIndex: number): MappingDefinition {
  if (!isRecord(value)) {
    throw new MappingConfigV2Error(`sites[${siteIndex}].mappings[${mappingIndex}] must be a mapping`);
  }
  const mappingId = requiredString(value.mappingId, `mappings[${mappingIndex}].mappingId`);
  const mappedSiteId = optionalString(value.siteId) ?? siteId;
  const localRoot = normalizeLocalPath(requiredString(value.localRoot, `mappings[${mappingIndex}].localRoot`));
  const remoteRoot = normalizeRemotePath(requiredString(value.remoteRoot, `mappings[${mappingIndex}].remoteRoot`));
  const locale = optionalString(value.locale);
  const enabled = value.enabled == null ? true : Boolean(value.enabled);
  return {
    mappingId,
    siteId: mappedSiteId,
    localRoot,
    remoteRoot,
    ...(locale ? { locale } : {}),
    enabled,
  };
}

function requiredString(value: unknown, label: string): string {
  const text = optionalString(value);
  if (!text) throw new MappingConfigV2Error(`${label} is required`);
  return text;
}

function optionalString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
