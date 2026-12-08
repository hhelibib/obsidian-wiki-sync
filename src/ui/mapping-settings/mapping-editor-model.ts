/**
 * ISSUE-090-050 — pure helpers for mapping config v2 editor (no Obsidian dependency).
 */
import type { MappingConfigV2, MappingDefinition, SiteMappingConfig } from "../../types/mapping-v2";
import { validateSites } from "../../mapping/mapping-validator";
import { serializeMappingConfigV2, parseMappingConfigV2 } from "../../mapping/mapping-config-v2";
import {
  ensureMappingConfigV2FromYaml,
  type MappingMigrationResult,
} from "../../mapping/mapping-migration";
import { parseMappingConfig } from "../../mapping/config";

export interface MappingEditorDraft {
  config: MappingConfigV2;
  dirty: boolean;
  issues: string[];
}

export function emptyMappingConfigV2(): MappingConfigV2 {
  return { schemaVersion: 2, sites: [] };
}

export function cloneMappingConfigV2(config: MappingConfigV2): MappingConfigV2 {
  return JSON.parse(JSON.stringify(config)) as MappingConfigV2;
}

export function loadMappingEditorFromYaml(
  yamlText: string,
  defaults?: { siteName?: string; baseUrl?: string; defaultSiteId?: string },
): MappingMigrationResult {
  return ensureMappingConfigV2FromYaml(yamlText, {
    ...defaults,
    parseV1: parseMappingConfig,
  });
}

export function validateDraft(config: MappingConfigV2): { ok: boolean; issues: string[] } {
  try {
    parseMappingConfigV2(config);
    return { ok: true, issues: [] };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const validated = validateSites(config.sites);
    const issues = validated.issues.map((i) => i.message);
    if (!issues.includes(message)) issues.unshift(message);
    return { ok: false, issues: issues.length ? issues : [message] };
  }
}

export function serializeDraft(config: MappingConfigV2): { ok: true; yaml: string } | { ok: false; issues: string[] } {
  const check = validateDraft(config);
  if (!check.ok) return { ok: false, issues: check.issues };
  return { ok: true, yaml: serializeMappingConfigV2(config) };
}

export function addSite(
  config: MappingConfigV2,
  site: Partial<SiteMappingConfig> & Pick<SiteMappingConfig, "siteId" | "name" | "baseUrl">,
): MappingConfigV2 {
  const next = cloneMappingConfigV2(config);
  next.sites.push({
    siteId: site.siteId.trim(),
    name: site.name.trim(),
    baseUrl: site.baseUrl.trim().replace(/\/+$/, ""),
    ...(site.locale?.trim() ? { locale: site.locale.trim() } : {}),
    mappings: site.mappings ? [...site.mappings] : [],
  });
  return next;
}

export function updateSite(
  config: MappingConfigV2,
  siteId: string,
  patch: Partial<Omit<SiteMappingConfig, "mappings" | "siteId">> & { siteId?: string },
): MappingConfigV2 {
  const next = cloneMappingConfigV2(config);
  const site = next.sites.find((s) => s.siteId === siteId);
  if (!site) return next;
  if (patch.siteId && patch.siteId !== site.siteId) {
    const newId = patch.siteId.trim();
    site.siteId = newId;
    for (const m of site.mappings) m.siteId = newId;
  }
  if (patch.name != null) site.name = patch.name.trim();
  if (patch.baseUrl != null) site.baseUrl = patch.baseUrl.trim().replace(/\/+$/, "");
  if (patch.locale !== undefined) {
    const locale = patch.locale?.trim();
    if (locale) site.locale = locale;
    else delete site.locale;
  }
  return next;
}

export function removeSite(config: MappingConfigV2, siteId: string): MappingConfigV2 {
  const next = cloneMappingConfigV2(config);
  next.sites = next.sites.filter((s) => s.siteId !== siteId);
  return next;
}

export function addMapping(
  config: MappingConfigV2,
  siteId: string,
  mapping: Partial<MappingDefinition> & Pick<MappingDefinition, "mappingId" | "localRoot" | "remoteRoot">,
): MappingConfigV2 {
  const next = cloneMappingConfigV2(config);
  const site = next.sites.find((s) => s.siteId === siteId);
  if (!site) return next;
  site.mappings.push({
    mappingId: mapping.mappingId.trim(),
    siteId,
    localRoot: mapping.localRoot.trim(),
    remoteRoot: mapping.remoteRoot.trim(),
    ...(mapping.locale?.trim() ? { locale: mapping.locale.trim() } : {}),
    enabled: mapping.enabled ?? true,
  });
  return next;
}

export function updateMapping(
  config: MappingConfigV2,
  siteId: string,
  mappingId: string,
  patch: Partial<MappingDefinition>,
): MappingConfigV2 {
  const next = cloneMappingConfigV2(config);
  const site = next.sites.find((s) => s.siteId === siteId);
  if (!site) return next;
  const mapping = site.mappings.find((m) => m.mappingId === mappingId);
  if (!mapping) return next;
  if (patch.mappingId != null) mapping.mappingId = patch.mappingId.trim();
  if (patch.localRoot != null) mapping.localRoot = patch.localRoot.trim();
  if (patch.remoteRoot != null) mapping.remoteRoot = patch.remoteRoot.trim();
  if (patch.locale !== undefined) {
    const locale = patch.locale?.trim();
    if (locale) mapping.locale = locale;
    else delete mapping.locale;
  }
  if (patch.enabled != null) mapping.enabled = patch.enabled;
  mapping.siteId = site.siteId;
  return next;
}

export function removeMapping(config: MappingConfigV2, siteId: string, mappingId: string): MappingConfigV2 {
  const next = cloneMappingConfigV2(config);
  const site = next.sites.find((s) => s.siteId === siteId);
  if (!site) return next;
  site.mappings = site.mappings.filter((m) => m.mappingId !== mappingId);
  return next;
}

export function setMappingEnabled(
  config: MappingConfigV2,
  siteId: string,
  mappingId: string,
  enabled: boolean,
): MappingConfigV2 {
  return updateMapping(config, siteId, mappingId, { enabled });
}

export function listFlatMappings(config: MappingConfigV2): Array<MappingDefinition & { siteName: string; siteBaseUrl: string }> {
  const out: Array<MappingDefinition & { siteName: string; siteBaseUrl: string }> = [];
  for (const site of config.sites) {
    for (const mapping of site.mappings) {
      out.push({ ...mapping, siteName: site.name, siteBaseUrl: site.baseUrl });
    }
  }
  return out;
}
