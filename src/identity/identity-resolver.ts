import { identityIndexKey } from "../storage/identity-index";
import type {
  IdentityBinding,
  IdentityCandidate,
  IdentityResolution,
} from "./document-identity";
import { findIdentityCollisions } from "./identity-validator";

export interface IdentityResolverIndex {
  /** localPath → binding */
  byLocalPath?: Record<string, IdentityBinding>;
  /** identity index key → localPath (reuses storage/identity-index helpers) */
  identityIndex?: Record<string, string>;
  /** remotePath → bindings (path candidates only) */
  byRemotePath?: Record<string, IdentityBinding[]>;
}

export interface ResolveIdentityInput {
  siteId: string;
  locale?: string;
  documentId?: string;
  versionCode?: string;
  pageKey?: string;
  localPath?: string;
  remotePath?: string;
  remotePageId?: string;
  index?: IdentityResolverIndex;
}

/**
 * Resolve document identity with priority:
 * documentId → siteId+remotePageId → persisted binding → path candidates.
 * Paths never auto-claim. Ambiguity/conflict do not silently pick a winner.
 * Missing versionCode → needs-version-initialization (does not forge a version).
 */
export function resolveDocumentIdentity(input: ResolveIdentityInput): IdentityResolution {
  const siteId = input.siteId.trim();
  const locale = (input.locale ?? "").trim();
  const candidates: IdentityCandidate[] = [];

  const documentId = input.documentId?.trim();
  const remotePageId = input.remotePageId?.trim();
  const pageKey = input.pageKey?.trim();
  const localPath = input.localPath?.replace(/\\/g, "/").trim();
  const remotePath = input.remotePath?.trim();
  const versionCode = input.versionCode?.trim() || undefined;

  if (documentId) {
    candidates.push({
      source: "documentId",
      binding: {
        siteId,
        documentId,
        locale,
        pageKey,
        localPath,
        remotePath,
        remotePageId,
        versionCode,
      },
    });
  }

  if (remotePageId && input.index?.identityIndex) {
    const key = identityIndexKey({ siteId, remotePageId });
    const boundPath = key ? input.index.identityIndex[key] : undefined;
    const bound = boundPath ? input.index.byLocalPath?.[boundPath] : undefined;
    if (bound) {
      candidates.push({ source: "remotePageId", binding: { ...bound, remotePageId } });
    }
  }

  if (input.index?.identityIndex && (pageKey || documentId)) {
    const key = identityIndexKey({
      siteId,
      pageKey,
      documentId,
      locale: locale || undefined,
    });
    const boundPath = key ? input.index.identityIndex[key] : undefined;
    const bound = boundPath ? input.index.byLocalPath?.[boundPath] : undefined;
    if (bound) {
      candidates.push({ source: "binding", binding: bound });
    }
  }

  if (localPath && input.index?.byLocalPath?.[localPath]) {
    candidates.push({ source: "binding", binding: input.index.byLocalPath[localPath] });
  }

  if (remotePath && input.index?.byRemotePath?.[remotePath]) {
    for (const binding of input.index.byRemotePath[remotePath]) {
      candidates.push({ source: "path", binding });
    }
  } else if (remotePath || localPath) {
    // Path-only candidate — never auto-claim without documentId/binding
    if (!documentId && !remotePageId) {
      candidates.push({
        source: "path",
        binding: {
          siteId,
          documentId: "",
          locale,
          pageKey,
          localPath,
          remotePath,
          versionCode,
        },
      });
    }
  }

  const collisions = findIdentityCollisions(
    candidates.map((c) => c.binding).filter((b) => Boolean(b.documentId)),
  );
  if (collisions.length > 0) {
    return {
      status: "conflict",
      candidates,
      message: collisions[0].message,
    };
  }

  const withDoc = candidates.filter((c) => c.binding.documentId);
  const uniqueDocs = uniqueBy(withDoc, (c) => `${c.binding.siteId}::${c.binding.documentId}::${c.binding.locale}`);

  if (uniqueDocs.length > 1) {
    return {
      status: "ambiguous",
      candidates,
      message: `ambiguous identity among ${uniqueDocs.length} documentIds; refusing auto-claim`,
    };
  }

  if (uniqueDocs.length === 1) {
    const binding = mergeBindings(uniqueDocs[0].binding, {
      siteId,
      documentId: uniqueDocs[0].binding.documentId,
      locale: uniqueDocs[0].binding.locale || locale,
      pageKey: uniqueDocs[0].binding.pageKey || pageKey,
      localPath: uniqueDocs[0].binding.localPath || localPath,
      remotePath: uniqueDocs[0].binding.remotePath || remotePath,
      remotePageId: uniqueDocs[0].binding.remotePageId || remotePageId,
      versionCode: uniqueDocs[0].binding.versionCode || versionCode,
    });
    const resolvedPageKey =
      binding.pageKey?.trim() ||
      `${binding.documentId}/${binding.versionCode ?? ""}/${binding.locale}`;
    const identity = {
      siteId: binding.siteId,
      documentId: binding.documentId,
      locale: binding.locale,
      pageKey: resolvedPageKey,
      versionCode: binding.versionCode,
      localPath: binding.localPath,
      remotePath: binding.remotePath,
      remotePageId: binding.remotePageId,
    };
    if (!binding.versionCode) {
      return {
        status: "needs-version-initialization",
        identity,
        candidates,
        message: "documentId resolved but versionCode is missing; refusing to forge a default version",
      };
    }
    return {
      status: "resolved",
      identity,
      candidates,
      message: `resolved via ${uniqueDocs[0].source}`,
    };
  }

  // Path-only or empty → unclaimed
  return {
    status: "unclaimed",
    candidates,
    message: "no documentId/binding; path is a candidate only and was not auto-claimed",
  };
}

function mergeBindings(a: IdentityBinding, b: IdentityBinding): IdentityBinding {
  return {
    siteId: a.siteId || b.siteId,
    documentId: a.documentId || b.documentId,
    locale: a.locale || b.locale,
    pageKey: a.pageKey || b.pageKey,
    localPath: a.localPath || b.localPath,
    remotePath: a.remotePath || b.remotePath,
    remotePageId: a.remotePageId || b.remotePageId,
    versionCode: a.versionCode || b.versionCode,
  };
}

function uniqueBy<T>(items: T[], keyFn: (item: T) => string): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of items) {
    const key = keyFn(item);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}
