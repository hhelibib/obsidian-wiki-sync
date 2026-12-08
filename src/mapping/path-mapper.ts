import { buildPageKey } from "./page-key";
import { normalizeLocalPath, normalizeRemotePath, PathNormalizeError, toLocalMarkdownPath, toRemotePagePath } from "./path-normalizer";
import { validateMappingDefinitions } from "./mapping-validator";
import type {
  MappingDefinition,
  MappingError,
  MappingValidationResult,
  PathMapperResult,
  ResolvedPath,
} from "../types/mapping-v2";

export interface PathMapper {
  resolveLocal(localPath: string, siteId?: string): PathMapperResult;
  resolveRemote(remotePath: string, siteId: string): PathMapperResult;
  validateMappings(mappings: MappingDefinition[]): MappingValidationResult;
}

/**
 * Bidirectional path mapper: longest-prefix match; equal-length ambiguity errors.
 * Does not touch Vault or Wiki.js API.
 */
export class ConfigPathMapper implements PathMapper {
  private readonly mappings: MappingDefinition[];

  constructor(mappings: MappingDefinition[]) {
    this.mappings = mappings.slice();
  }

  validateMappings(mappings: MappingDefinition[]): MappingValidationResult {
    return validateMappingDefinitions(mappings);
  }

  resolveLocal(localPath: string, siteId?: string): PathMapperResult {
    let normalizedLocal: string;
    try {
      normalizedLocal = normalizeLocalPath(localPath);
    } catch (error) {
      return pathError("invalid-path", error);
    }

    const candidates = this.enabledMappings(siteId).filter((mapping) => {
      try {
        const root = normalizeLocalPath(mapping.localRoot);
        return normalizedLocal === root || normalizedLocal.startsWith(`${root}/`);
      } catch {
        return false;
      }
    });

    if (candidates.length === 0) {
      return { ok: false, code: "no-match", message: `no mapping for local path: ${normalizedLocal}` };
    }

    const best = pickLongest(candidates, (m) => normalizeLocalPath(m.localRoot));
    if (!best.ok) return best;

    const mapping = best.mapping;
    const localRoot = normalizeLocalPath(mapping.localRoot);
    const relative = normalizedLocal === localRoot ? "" : normalizedLocal.slice(localRoot.length + 1);
    if (!relative.toLowerCase().endsWith(".md")) {
      return { ok: false, code: "invalid-path", message: `local path must be a markdown file: ${normalizedLocal}` };
    }

    let remoteRoot: string;
    let relativeRemote: string;
    try {
      remoteRoot = normalizeRemotePath(mapping.remoteRoot);
      relativeRemote = toRemotePagePath(relative);
    } catch (error) {
      return pathError("invalid-path", error);
    }

    const remotePath =
      remoteRoot === "/" ? `/${relativeRemote}` : `${remoteRoot}/${relativeRemote}`;
    const locale = mapping.locale?.trim() || "";
    return {
      siteId: mapping.siteId,
      mappingId: mapping.mappingId,
      localPath: normalizedLocal,
      remotePath: normalizeRemotePath(remotePath),
      relativePath: relative,
      pageKey: buildPageKey(mapping.siteId, normalizeRemotePath(remotePath), locale),
      locale,
    };
  }

  resolveRemote(remotePath: string, siteId: string): PathMapperResult {
    if (!siteId?.trim()) {
      return { ok: false, code: "site-not-found", message: "siteId is required for remote resolve" };
    }
    let normalizedRemote: string;
    try {
      normalizedRemote = normalizeRemotePath(remotePath);
    } catch (error) {
      return pathError("invalid-path", error);
    }

    const candidates = this.enabledMappings(siteId).filter((mapping) => {
      try {
        const root = normalizeRemotePath(mapping.remoteRoot);
        if (root === "/") return normalizedRemote !== "/";
        return normalizedRemote === root || normalizedRemote.startsWith(`${root}/`);
      } catch {
        return false;
      }
    });

    if (candidates.length === 0) {
      return {
        ok: false,
        code: "no-match",
        message: `no mapping for remote path: ${normalizedRemote} on site ${siteId}`,
      };
    }

    const best = pickLongest(candidates, (m) => {
      const root = normalizeRemotePath(m.remoteRoot);
      return root === "/" ? "" : root.slice(1);
    });
    if (!best.ok) return best;

    const mapping = best.mapping;
    const remoteRoot = normalizeRemotePath(mapping.remoteRoot);
    const relativeRemote =
      remoteRoot === "/"
        ? normalizedRemote.replace(/^\//, "")
        : normalizedRemote.slice(remoteRoot.length).replace(/^\//, "");
    if (!relativeRemote) {
      return { ok: false, code: "invalid-path", message: "remote path equals mapping root; need a page path" };
    }

    let relativeLocal: string;
    let localRoot: string;
    try {
      relativeLocal = toLocalMarkdownPath(relativeRemote);
      localRoot = normalizeLocalPath(mapping.localRoot);
    } catch (error) {
      return pathError("invalid-path", error);
    }

    const localPath = `${localRoot}/${relativeLocal}`;
    const locale = mapping.locale?.trim() || "";
    return {
      siteId: mapping.siteId,
      mappingId: mapping.mappingId,
      localPath,
      remotePath: normalizedRemote,
      relativePath: relativeLocal,
      pageKey: buildPageKey(mapping.siteId, normalizedRemote, locale),
      locale,
    };
  }

  private enabledMappings(siteId?: string): MappingDefinition[] {
    return this.mappings.filter((m) => {
      if (!m.enabled) return false;
      if (siteId && m.siteId !== siteId) return false;
      return true;
    });
  }
}

function pickLongest(
  candidates: MappingDefinition[],
  keyFn: (m: MappingDefinition) => string,
): { ok: true; mapping: MappingDefinition } | MappingError {
  let bestLen = -1;
  const winners: MappingDefinition[] = [];
  for (const mapping of candidates) {
    let key: string;
    try {
      key = keyFn(mapping);
    } catch {
      continue;
    }
    const len = key.length;
    if (len > bestLen) {
      bestLen = len;
      winners.length = 0;
      winners.push(mapping);
    } else if (len === bestLen) {
      winners.push(mapping);
    }
  }
  if (winners.length === 0) {
    return { ok: false, code: "no-match", message: "no valid mapping candidate" };
  }
  if (winners.length > 1) {
    return {
      ok: false,
      code: "ambiguous",
      message: `ambiguous mapping among: ${winners.map((w) => w.mappingId).join(", ")}`,
      candidates: winners.map((w) => w.mappingId),
    };
  }
  return { ok: true, mapping: winners[0] };
}

function pathError(code: MappingError["code"], error: unknown): MappingError {
  const message = error instanceof PathNormalizeError || error instanceof Error ? error.message : String(error);
  if (message.includes("..")) return { ok: false, code: "path-escape", message };
  return { ok: false, code, message };
}

export { isMappingError } from "../types/mapping-v2";
