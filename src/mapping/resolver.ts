import { normalizeWikiPath } from "../content/paths";
import type {
  DocumentCollection,
  MappingBatch,
  MappingRequest,
  MappingRule,
  MappingSource,
  MappingStrategy,
  ResolvedPageMapping,
  WikiMappingConfig,
} from "../types";

/**
 * Resolves vault notes to a site, locale, version, and remote path.
 * Two notes that land on the same site + path + locale are conflicts and
 * are left out of `items` so they are not synced.
 *
 * Priority: explicit wiki path, then per-page rules, then document collections,
 * then the default strategy.
 */
export class MappingResolver {
  constructor(private readonly config: WikiMappingConfig) {}

  resolve(request: MappingRequest): ResolvedPageMapping {
    const localPath = request.localPath.replace(/\\/g, "/");
    const rule = this.config.rules.find((candidate) => matchesMappingRule(candidate.match, localPath));
    const collection = rule
      ? undefined
      : this.config.documents.find((document) => matchesDocumentRoot(document.localRoot, localPath));
    const strategy = rule?.strategy ?? collection?.strategy ?? this.config.strategy;
    const explicit = Boolean(request.wikiPath?.trim());
    const source: MappingSource = explicit ? "explicit-path" : rule ? "rule" : collection ? "collection" : "default";
    return {
      localPath: request.localPath,
      siteId: firstText(request.siteId, rule?.siteId, collection?.siteId, this.config.siteId),
      locale: firstText(request.locale, rule?.locale, collection?.locale, this.config.defaultLocale),
      version: firstText(request.version, rule?.version, collection?.version, this.config.defaultVersion) || "1",
      remotePath: remotePathFor(strategy, request.wikiPath, localPath, rule, collection, this.config.remotePrefix),
      strategy,
      source,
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

export function matchesMappingRule(pattern: string, localPath: string): boolean {
  return globMatch(pattern, localPath.replace(/\\/g, "/"));
}

export function matchesDocumentRoot(localRoot: string, localPath: string): boolean {
  const root = localRoot.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
  const local = localPath.replace(/\\/g, "/").replace(/^\/+/, "");
  if (!root) return false;
  return local === root || local.startsWith(`${root}/`);
}

function remotePathFor(
  strategy: MappingStrategy,
  wikiPath: string | undefined,
  localPath: string,
  rule: MappingRule | undefined,
  collection: DocumentCollection | undefined,
  configPrefix: string | undefined,
): string {
  const explicit = wikiPath?.trim();
  if (explicit) return normalizeWikiPath(explicit);
  if (strategy === "separate") {
    if (rule) {
      return withPrefix(rule.remotePrefix ?? configPrefix, mirrorPath(pathUnderRule(rule.match, localPath)));
    }
    if (collection) {
      return withPrefix(collection.remoteRoot ?? configPrefix, mirrorPath(pathUnderRoot(collection.localRoot, localPath)));
    }
    return withPrefix(configPrefix, mirrorPath(localPath));
  }
  return mirrorPath(localPath);
}

function pathUnderRule(pattern: string, localPath: string): string {
  const normalized = pattern.replace(/\\/g, "/").replace(/^\/+/, "");
  const star = normalized.indexOf("*");
  const local = localPath.replace(/^\/+/, "");
  const base = (star === -1 ? parentOrSelf(normalized) : normalized.slice(0, star)).replace(/\/+$/, "");
  if (base && (local === base || local.startsWith(`${base}/`))) {
    return local.slice(base.length).replace(/^\/+/, "") || fileName(local);
  }
  return local;
}

function parentOrSelf(path: string): string {
  const slash = path.lastIndexOf("/");
  if (slash === -1) return path;
  // An exact file pattern such as "special/override.md" is anchored at its folder.
  if (path.includes(".") && !path.endsWith("/")) return path.slice(0, slash);
  return path;
}

function fileName(path: string): string {
  const slash = path.lastIndexOf("/");
  return slash === -1 ? path : path.slice(slash + 1);
}

function pathUnderRoot(localRoot: string, localPath: string): string {
  const root = localRoot.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
  const local = localPath.replace(/^\/+/, "");
  if (root && (local === root || local.startsWith(`${root}/`))) {
    return local.slice(root.length).replace(/^\/+/, "") || local;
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
