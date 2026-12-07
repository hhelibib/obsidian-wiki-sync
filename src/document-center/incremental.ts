import type { DocumentCenterRow } from "./model";

/**
 * Merge a partial re-aggregation into an existing index by localPath.
 * Used for incremental local refresh without discarding unrelated rows.
 */
export function mergeDocumentCenterIndex(
  previous: readonly DocumentCenterRow[],
  updated: readonly DocumentCenterRow[],
  removedPaths: readonly string[] = [],
): DocumentCenterRow[] {
  const map = new Map(previous.map((row) => [row.localPath.replace(/\\/g, "/"), row]));
  for (const path of removedPaths) map.delete(path.replace(/\\/g, "/"));
  for (const row of updated) map.set(row.localPath.replace(/\\/g, "/"), row);
  return [...map.values()].sort((a, b) => a.localPath.localeCompare(b.localPath));
}
