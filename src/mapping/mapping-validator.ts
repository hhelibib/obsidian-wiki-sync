import { normalizeLocalPath, normalizeRemotePath, PathNormalizeError } from "./path-normalizer";
import type { MappingDefinition, MappingValidationIssue, MappingValidationResult, SiteMappingConfig } from "../types/mapping-v2";

export function validateMappingDefinitions(mappings: MappingDefinition[]): MappingValidationResult {
  const issues: MappingValidationIssue[] = [];
  const byId = new Map<string, MappingDefinition>();

  for (const mapping of mappings) {
    if (!mapping.mappingId?.trim()) {
      issues.push({ code: "empty-root", message: "mappingId is required", mappingIds: [mapping.mappingId] });
      continue;
    }
    if (byId.has(mapping.mappingId)) {
      issues.push({
        code: "duplicate-mapping-id",
        message: `duplicate mappingId: ${mapping.mappingId}`,
        mappingIds: [mapping.mappingId],
        siteId: mapping.siteId,
      });
    }
    byId.set(mapping.mappingId, mapping);

    try {
      const local = normalizeLocalPath(mapping.localRoot);
      if (!local) issues.push({ code: "empty-root", message: "localRoot is empty", mappingIds: [mapping.mappingId] });
    } catch (error) {
      issues.push({
        code: "invalid-path",
        message: error instanceof PathNormalizeError ? error.message : String(error),
        mappingIds: [mapping.mappingId],
      });
    }

    try {
      normalizeRemotePath(mapping.remoteRoot);
    } catch (error) {
      issues.push({
        code: "invalid-path",
        message: error instanceof PathNormalizeError ? error.message : String(error),
        mappingIds: [mapping.mappingId],
      });
    }
  }

  const enabled = mappings.filter((m) => m.enabled);
  for (let i = 0; i < enabled.length; i++) {
    for (let j = i + 1; j < enabled.length; j++) {
      const a = enabled[i];
      const b = enabled[j];
      if (a.siteId !== b.siteId) continue;
      try {
        const aLocal = normalizeLocalPath(a.localRoot);
        const bLocal = normalizeLocalPath(b.localRoot);
        if (aLocal === bLocal) {
          issues.push({
            code: "overlap",
            message: `identical localRoot between ${a.mappingId} and ${b.mappingId}`,
            mappingIds: [a.mappingId, b.mappingId],
            siteId: a.siteId,
          });
        }

        const aRemote = normalizeRemotePath(a.remoteRoot);
        const bRemote = normalizeRemotePath(b.remoteRoot);
        if (aRemote === bRemote) {
          issues.push({
            code: "remote-collision",
            message: `identical remoteRoot between ${a.mappingId} and ${b.mappingId}`,
            mappingIds: [a.mappingId, b.mappingId],
            siteId: a.siteId,
          });
        }
      } catch {
        // path errors already recorded
      }
    }
  }

  return { ok: issues.length === 0, issues };
}

export function validateSites(sites: SiteMappingConfig[]): MappingValidationResult {
  const issues: MappingValidationIssue[] = [];
  const siteIds = new Set<string>();
  for (const site of sites) {
    if (!site.siteId?.trim()) {
      issues.push({ code: "empty-root", message: "siteId is required" });
      continue;
    }
    if (siteIds.has(site.siteId)) {
      issues.push({ code: "duplicate-site-id", message: `duplicate siteId: ${site.siteId}`, siteId: site.siteId });
    }
    siteIds.add(site.siteId);
    const mapped = validateMappingDefinitions(site.mappings);
    issues.push(...mapped.issues);
    for (const mapping of site.mappings) {
      if (mapping.siteId !== site.siteId) {
        issues.push({
          code: "invalid-path",
          message: `mapping ${mapping.mappingId} siteId ${mapping.siteId} != site ${site.siteId}`,
          mappingIds: [mapping.mappingId],
          siteId: site.siteId,
        });
      }
    }
  }
  return { ok: issues.length === 0, issues };
}
