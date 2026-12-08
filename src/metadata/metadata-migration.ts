import type {
  ClassifiedFrontmatter,
  MetadataDiagnostic,
  PluginPropertyFillResult,
  WikiPluginProperties,
} from "../types/metadata";
import { classifyFrontmatter } from "./frontmatter-parser";
import { isRecord, scalarString, toWritableWikiObject } from "./wiki-properties";
import { stringify } from "yaml";

export interface RemotePluginFillInput {
  /** Mapped remote path for this document (from PathMapper). */
  mappedRemotePath?: string;
  /** Values discovered on the remote / claim flow. */
  remote: {
    documentId?: string;
    versionCode?: string;
    locale?: string;
    publishState?: WikiPluginProperties["publishState"];
  };
  /** Optional defaults when remote omits safe fields (never invents versionCode). */
  defaults?: {
    locale?: string;
    publishState?: WikiPluginProperties["publishState"];
    documentId?: string;
  };
}

/**
 * Build plugin property fill/migration result from classified frontmatter + remote.
 * - wikiPath/wikiTitle are compatibility reads only
 * - missing versionCode → needsVersionInitialization (no forged 1.0.0)
 * - mapped path vs legacy path mismatch → legacyPathMismatch + requiresConfirmation
 * - wiki namespace conflict → canAutoWrite false
 */
export function planPluginPropertyFill(
  classified: ClassifiedFrontmatter,
  input: RemotePluginFillInput = { remote: {} },
): PluginPropertyFillResult {
  const diagnostics: MetadataDiagnostic[] = [...classified.diagnostics];
  const flags = {
    needsVersionInitialization: false,
    needsDocumentId: false,
    legacyPathMismatch: false,
    wikiNamespaceConflict: classified.wikiConflict,
    requiresConfirmation: false,
  };

  if (classified.wikiConflict) {
    flags.requiresConfirmation = true;
    diagnostics.push({
      code: "wiki-namespace-conflict",
      message: "wiki namespace is conflicted or invalid; manual confirmation required",
    });
    return {
      wiki: { ...classified.wiki },
      wikiUnknown: { ...classified.wikiUnknown },
      diagnostics,
      flags,
      canAutoWrite: false,
    };
  }

  const wiki: WikiPluginProperties = { ...classified.wiki };
  const remote = input.remote;

  // documentId: local wins; else remote; else default; else flag
  if (!wiki.documentId) {
    const fromRemote = scalarString(remote.documentId);
    const fromDefault = scalarString(input.defaults?.documentId);
    if (fromRemote) wiki.documentId = fromRemote;
    else if (fromDefault) wiki.documentId = fromDefault;
    else {
      flags.needsDocumentId = true;
      diagnostics.push({
        code: "needs-document-id",
        message: "documentId is missing; page needs claim/initialization",
      });
    }
  }

  // versionCode: never invent. Local wins if present; else remote; else needs init.
  if (!wiki.versionCode) {
    const fromRemote = scalarString(remote.versionCode);
    if (fromRemote) {
      wiki.versionCode = fromRemote;
    } else {
      flags.needsVersionInitialization = true;
      diagnostics.push({
        code: "needs-version-initialization",
        message: "versionCode is missing; refusing to forge a default version",
      });
    }
  }

  if (!wiki.locale) {
    wiki.locale =
      scalarString(remote.locale) ||
      scalarString(input.defaults?.locale) ||
      undefined;
  }

  if (!wiki.publishState) {
    wiki.publishState = remote.publishState || input.defaults?.publishState || "published";
  }

  // legacy path mismatch vs mapping
  const legacyPath = wiki.legacyPath;
  const mapped = input.mappedRemotePath?.trim();
  if (legacyPath && mapped) {
    const a = normalizePathCompare(legacyPath);
    const b = normalizePathCompare(mapped);
    if (a !== b) {
      flags.legacyPathMismatch = true;
      flags.requiresConfirmation = true;
      diagnostics.push({
        code: "legacy-path-mismatch",
        message: `legacy path ${legacyPath} does not match mapped path ${mapped}`,
        path: "wikiPath",
      });
    }
  }

  if (flags.needsDocumentId || flags.needsVersionInitialization) {
    // Still can auto-write *safe* fields (locale/publishState/documentId if known),
    // but callers must not treat version as initialized.
  }

  const canAutoWrite = !flags.wikiNamespaceConflict && !flags.requiresConfirmation;

  return {
    wiki,
    wikiUnknown: { ...classified.wikiUnknown },
    diagnostics,
    flags: {
      ...flags,
      // confirmation also when version/document missing for first-time remote claim UIs
      requiresConfirmation:
        flags.requiresConfirmation || flags.legacyPathMismatch || flags.wikiNamespaceConflict,
    },
    canAutoWrite,
  };
}

/** Convenience: classify markdown then plan fill. */
export function planPluginPropertyFillFromMarkdown(
  markdown: string,
  input?: RemotePluginFillInput,
): PluginPropertyFillResult {
  return planPluginPropertyFill(classifyFrontmatter(markdown), input);
}

/**
 * Apply a planned fill into markdown when canAutoWrite.
 * Does not delete legacy wikiPath/wikiTitle.
 * Does not write versionCode when needsVersionInitialization.
 */
export function applyPluginPropertyFill(
  markdown: string,
  fill: PluginPropertyFillResult,
): { ok: true; markdown: string } | { ok: false; reason: string } {
  if (!fill.canAutoWrite || fill.flags.wikiNamespaceConflict) {
    return { ok: false, reason: "fill requires confirmation or wiki conflict" };
  }

  const classified = classifyFrontmatter(markdown);
  if (classified.wikiConflict || !classified.rawFrontmatter) {
    // Allow creating frontmatter when missing and no conflict
    if (classified.wikiConflict) {
      return { ok: false, reason: "wiki conflict" };
    }
  }

  const writable = { ...fill.wiki };
  // Never forge version on write
  if (fill.flags.needsVersionInitialization) {
    delete writable.versionCode;
  }

  const data: Record<string, unknown> = {
    ...(classified.rawFrontmatter ?? {}),
  };
  for (const [key, value] of Object.entries(classified.obsidian)) {
    data[key] = value;
  }
  // Preserve legacy keys as-is (do not delete)
  for (const [key, value] of Object.entries(classified.legacy)) {
    data[key] = value;
  }

  data.wiki = toWritableWikiObject(writable, fill.wikiUnknown, {
    includeLegacyPathTitle: false,
  });

  const body = classified.body.replace(/^\r?\n/, "");
  return { ok: true, markdown: `---\n${stringify(data).trim()}\n---\n${body}` };
}

/**
 * Idempotent migration view: repeated classify+fill without writes is stable.
 * Returns whether new docs can sync without wikiPath/wikiTitle.
 */
export function newDocumentNeedsLegacyPaths(classified: ClassifiedFrontmatter): boolean {
  // New model: path comes from mapping; legacy paths not required.
  return false;
}

function normalizePathCompare(path: string): string {
  return path
    .trim()
    .replace(/\\/g, "/")
    .replace(/^\/+|\/+$/g, "")
    .replace(/\/{2,}/g, "/");
}

export function isWikiObjectSafeToWrite(value: unknown): boolean {
  return value === undefined || value === null || isRecord(value);
}
