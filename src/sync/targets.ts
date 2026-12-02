export interface SyncTarget {
  localPath: string;
  siteId: string;
  remotePath: string;
  locale: string;
}

export interface DuplicateTarget {
  siteId: string;
  locale: string;
  remotePath: string;
  localPaths: string[];
}

/** Two notes that resolve to the same site + path + locale cannot be synced. */
export function findDuplicateTargets(targets: SyncTarget[]): DuplicateTarget[] {
  const groups = new Map<string, SyncTarget[]>();
  for (const target of targets) {
    const key = `${target.siteId}\n${target.locale}\n${target.remotePath}`;
    const group = groups.get(key);
    if (group) group.push(target);
    else groups.set(key, [target]);
  }
  const duplicates: DuplicateTarget[] = [];
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    duplicates.push({
      siteId: group[0].siteId,
      locale: group[0].locale,
      remotePath: group[0].remotePath,
      localPaths: group.map((item) => item.localPath),
    });
  }
  return duplicates;
}

export function conflictPaths(targets: SyncTarget[]): Map<string, DuplicateTarget> {
  const map = new Map<string, DuplicateTarget>();
  for (const duplicate of findDuplicateTargets(targets)) {
    for (const localPath of duplicate.localPaths) map.set(localPath, duplicate);
  }
  return map;
}
