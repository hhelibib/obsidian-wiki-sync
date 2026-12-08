/** Metadata / frontmatter types for 0.9.0 E2 (ISSUE-090-020..022). */

export type MetadataDiagnosticCode =
  | "missing-frontmatter"
  | "invalid-frontmatter-yaml"
  | "wiki-not-object"
  | "wiki-field-conflict"
  | "legacy-field-present"
  | "metadata-block-missing"
  | "metadata-block-invalid"
  | "metadata-block-duplicated"
  | "metadata-schema-unsupported"
  | "legacy-path-mismatch"
  | "needs-version-initialization"
  | "needs-document-id"
  | "wiki-namespace-conflict";

export interface MetadataDiagnostic {
  code: MetadataDiagnosticCode;
  message: string;
  path?: string;
}

/** Plugin-owned fields under `wiki` (design 07 §5.1). */
export interface WikiPluginProperties {
  documentId?: string;
  versionCode?: string;
  locale?: string;
  publishState?: "published" | "drop" | "draft" | "scheduled";
  /** Compatibility-only reads; not written for new docs. */
  legacyPath?: string;
  legacyTitle?: string;
}

/** Wiki.js native page fields — not stored as Obsidian user props. */
export interface WikiPageFields {
  pageId?: string;
  title: string;
  path: string;
  locale: string;
  tags?: string[];
}

export type MetadataBlockStatus = "ok" | "missing" | "invalid" | "duplicated" | "unsupported";

export interface MetadataBlockParseResult {
  status: MetadataBlockStatus;
  properties?: Record<string, unknown>;
  schemaVersion?: number;
  rawBlock?: string;
  diagnostics: MetadataDiagnostic[];
}

export interface MetadataCodec {
  encode(properties: Record<string, unknown>): string;
  decode(markdown: string): MetadataBlockParseResult;
  replace(markdown: string, properties: Record<string, unknown>): string;
}

export interface ClassifiedFrontmatter {
  /** True when a YAML frontmatter fence was present and parsed. */
  hasFrontmatter: boolean;
  /** Plugin `wiki` namespace (normalized). Empty object when absent and no conflict. */
  wiki: WikiPluginProperties;
  /** Raw `wiki` object keys preserved for unknown plugin fields (not rewritten away). */
  wikiUnknown: Record<string, unknown>;
  /** Obsidian user properties (type-preserving). */
  obsidian: Record<string, unknown>;
  /** Legacy flat plugin keys detected (wikiPath, wikiTitle, …). */
  legacy: Record<string, unknown>;
  body: string;
  /** Original frontmatter record when parse succeeded (for safe rewrites). */
  rawFrontmatter?: Record<string, unknown>;
  diagnostics: MetadataDiagnostic[];
  /** When true, callers must not auto-overwrite the `wiki` object. */
  wikiConflict: boolean;
}

export interface PluginPropertyFillResult {
  wiki: WikiPluginProperties;
  wikiUnknown: Record<string, unknown>;
  diagnostics: MetadataDiagnostic[];
  flags: {
    needsVersionInitialization: boolean;
    needsDocumentId: boolean;
    legacyPathMismatch: boolean;
    wikiNamespaceConflict: boolean;
    requiresConfirmation: boolean;
  };
  /** Safe to write plugin fields automatically. */
  canAutoWrite: boolean;
}
