import { normalizeWikiPath } from "../content/paths";
import type { MappingBatch, MappingRequest, MappingRule, MappingStrategy, ResolvedPageMapping, WikiMappingConfig } from "../types";

/**
 * Resolves vault notes to a site, locale, and remote path.
 * Two notes that land on the same site + path + locale are conflicts and
 * are left out of `items` so they are not synced.
 */
export class MappingResolver {
  constructor(private readonly config: WikiMappingConfig) {}

  resolve(request: MappingRequest): ResolvedPageMapping {
    const localPath = request.localPath.replace(/\\/g, "/");
    const rule = this.config.rules.find((candidate) => globMatch(candidate.match, localPath));
    const strategy = rule?.strategy ?? this.config.strategy;
    return {
      localPath: request.localPath,
      siteId: firstText(request.siteId, rule?.siteId, this.config.siteId),
      locale: firstText(request.locale, rule?.locale, this.config.defaultLocale),
      remotePath: remotePathFor(strategy, request.wikiPath, localPath, rule, this.config.remotePrefix),
      strategy,
    };
  }

  resolveAll(requests: MappingRequest[]): MappingBatch {
    const resolved = requests.map((request) => this.resolve(request));
    const groups = new Map<string, ResolvedPageMapping[]>();
    for (const item of resolved) {
      const key = `${item.siteId}\n${item.locale}\n${item.remotePath}`;
      const group = groups.get(key);
      if (group) group.push(item);
      else groups.set(key, [item]);
    }

    const items: ResolvedPageMapping[] = [];
    const conflicts: MappingBatch["conflicts"] = [];
    for (const group of groups.values()) {
      if (group.length === 1) {
        items.push(group[0]);
        continue;
      }
      conflicts.push({
        siteId: group[0].siteId,
        locale: group[0].locale,
        remotePath: group[0].remotePath,
        localPaths: group.map((item) => item.localPath),
      });
    }
    return { items, conflicts };
  }
}

function remotePathFor(
  strategy: MappingStrategy,
  wikiPath: string | undefined,
  localPath: string,
  rule: MappingRule | undefined,
  configPrefix: string | undefined,
): string {
  const explicit = wikiPath?.trim();
  if (explicit) return normalizeWikiPath(explicit);
  if (strategy === "separate") {
    const relative = rule ? pathUnderRule(rule.match, localPath) : localPath;
    return withPrefix(rule?.remotePrefix ?? configPrefix, mirrorPath(relative));
  }
  return mirrorPath(localPath);
}

function pathUnderRule(pattern: string, localPath: string): string {
  const normalized = pattern.replace(/\\/g, "/").replace(/^\/+/, "");
  const star = normalized.indexOf("*");
  const base = (star === -1 ? normalized : normalized.slice(0, star)).replace(/\/+$/, "");
  const local = localPath.replace(/^\/+/, "");
  if (base && (local === base || local.startsWith(`${base}/`))) {
    return local.slice(base.length).replace(/^\/+/, "") || local;
  }
  return local;
}

function mirrorPath(localPath: string): string {
  const withoutExt = localPath.replace(/\.markdown$/i, "").replace(/\.md$/i, "");
  return normalizeWikiPath(withoutExt);
}

function withPrefix(prefix: string | undefined, stem: string): string {
  const clean = (prefix ?? "").trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
  return normalizeWikiPath(clean ? `${clean}/${stem}` : stem);
}

function firstText(...values: Array<string | undefined>): string {
  for (const value of values) {
    const trimmed = value?.trim();
    if (trimmed) return trimmed;
  }
  return "";
}

function globMatch(pattern: string, path: string): boolean {
  const normalizedPath = path.replace(/^\/+/, "");
  const normalizedPattern = pattern.replace(/\\/g, "/").replace(/^\/+/, "");
  return globToRegExp(normalizedPattern).test(normalizedPath);
}

function globToRegExp(pattern: string): RegExp {
  let source = "^";
  for (let index = 0; index < pattern.length; index += 1) {
    const char = pattern[index];
    if (char === "*" && pattern[index + 1] === "*") {
      if (pattern[index + 2] === "/") {
        source += "(?:.*/)?";
        index += 2;
        continue;
      }
      source += ".*";
      index += 1;
      continue;
    }
    if (char === "*") {
      source += "[^/]*";
      continue;
    }
    source += escapeRegExp(char);
  }
  source += "$";
  return new RegExp(source);
}

function escapeRegExp(value: string): string {
  return value.replace(/[|\\{}()[\]^$+?.]/g, "\\$&");
}
