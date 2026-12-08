import type { IdentityBinding } from "./document-identity";

export interface IdentityCollision {
  code: "duplicate-documentId" | "duplicate-remotePageId" | "path-collision";
  message: string;
  bindings: IdentityBinding[];
}

/**
 * Detect identity collisions in a binding set.
 * Same documentId must not map to multiple local files or remote pages on one site+locale.
 */
export function findIdentityCollisions(bindings: IdentityBinding[]): IdentityCollision[] {
  const collisions: IdentityCollision[] = [];
  const byDoc = new Map<string, IdentityBinding[]>();
  const byRemotePage = new Map<string, IdentityBinding[]>();
  const byLocalPath = new Map<string, IdentityBinding[]>();

  for (const binding of bindings) {
    const docKey = `${binding.siteId}::${binding.documentId}::${binding.locale}`;
    push(byDoc, docKey, binding);
    if (binding.remotePageId?.trim()) {
      push(byRemotePage, `${binding.siteId}::${binding.remotePageId.trim()}`, binding);
    }
    if (binding.localPath?.trim()) {
      push(byLocalPath, `${binding.siteId}::${binding.localPath.replace(/\\/g, "/")}`, binding);
    }
  }

  for (const group of byDoc.values()) {
    if (group.length < 2) continue;
    const localPaths = new Set(group.map((g) => g.localPath).filter(Boolean));
    const remotePages = new Set(group.map((g) => g.remotePageId).filter(Boolean));
    if (localPaths.size > 1 || remotePages.size > 1) {
      collisions.push({
        code: "duplicate-documentId",
        message: `documentId ${group[0].documentId} maps to multiple locations`,
        bindings: group,
      });
    }
  }

  for (const group of byRemotePage.values()) {
    if (group.length < 2) continue;
    const docs = new Set(group.map((g) => g.documentId));
    if (docs.size > 1) {
      collisions.push({
        code: "duplicate-remotePageId",
        message: `remotePageId ${group[0].remotePageId} bound to multiple documentIds`,
        bindings: group,
      });
    }
  }

  for (const group of byLocalPath.values()) {
    if (group.length < 2) continue;
    const docs = new Set(group.map((g) => g.documentId));
    if (docs.size > 1) {
      collisions.push({
        code: "path-collision",
        message: `localPath ${group[0].localPath} bound to multiple documentIds`,
        bindings: group,
      });
    }
  }

  return collisions;
}

/** After move/rename, documentId must stay the same while paths update. */
export function assertStableDocumentIdAfterMove(
  before: IdentityBinding,
  after: IdentityBinding,
): { ok: true } | { ok: false; message: string } {
  if (before.documentId !== after.documentId) {
    return {
      ok: false,
      message: `move/rename must not change documentId (${before.documentId} → ${after.documentId})`,
    };
  }
  if (before.siteId !== after.siteId) {
    return { ok: false, message: "move/rename must not change siteId" };
  }
  return { ok: true };
}

function push(map: Map<string, IdentityBinding[]>, key: string, binding: IdentityBinding): void {
  const list = map.get(key);
  if (list) list.push(binding);
  else map.set(key, [binding]);
}
