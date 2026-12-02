import { ALLOWED_STATUS_TRANSITIONS, type DocumentManifest, type VersionStatus } from "../types/documents";
import { cloneManifest, findVersion } from "./manifest";

export function canTransitionVersionStatus(from: VersionStatus, to: VersionStatus): boolean {
  if (from === to) return true;
  return ALLOWED_STATUS_TRANSITIONS[from].includes(to);
}

/**
 * Change a version's workflow status. Archiving does not delete pages, files,
 * or historical manifest entries.
 */
export function transitionVersionStatus(
  manifest: DocumentManifest,
  versionId: string,
  nextStatus: VersionStatus,
): DocumentManifest {
  const current = findVersion(manifest, versionId);
  if (!canTransitionVersionStatus(current.status, nextStatus)) {
    throw new Error(`版本 ${versionId} 不能从 ${current.status} 转到 ${nextStatus}`);
  }
  const next = cloneManifest(manifest);
  findVersion(next, versionId).status = nextStatus;
  return next;
}

/** Archiving only flips status; pages and locale files stay in the manifest. */
export function archiveVersion(manifest: DocumentManifest, versionId: string): DocumentManifest {
  return transitionVersionStatus(manifest, versionId, "archived");
}

export function archivedVersionRetainsContent(manifest: DocumentManifest, versionId: string): boolean {
  const version = findVersion(manifest, versionId);
  return version.status === "archived" && version.pages.length >= 0;
}
