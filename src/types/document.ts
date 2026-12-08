import type { ResolvedPath } from "./mapping-v2";
import type { MetadataDiagnostic, WikiPageFields, WikiPluginProperties } from "./metadata";

export type UnifiedSourceFormat = "obsidian" | "wikijs";

export type TransformerDiagnosticCode =
  | "mapping-failed"
  | "mapping-ambiguous"
  | "metadata-block-error"
  | "identity-conflict"
  | "local-path-conflict"
  | "needs-version-initialization"
  | "needs-document-id"
  | "wiki-conflict"
  | "write-blocked"
  | "syntax-passthrough";

export interface TransformerDiagnostic {
  code: TransformerDiagnosticCode | MetadataDiagnostic["code"];
  message: string;
  path?: string;
}

/**
 * Shared intermediate document model (ISSUE-090-030).
 * User Obsidian properties and Wiki.js page fields stay separate.
 */
export interface UnifiedMarkdown {
  frontmatter: {
    wiki: WikiPluginProperties;
    /** Unknown keys under wiki preserved across transforms. */
    wikiUnknown?: Record<string, unknown>;
    obsidian: Record<string, unknown>;
    /** Legacy flat keys (wikiPath/wikiTitle/…); compatibility only. */
    legacy?: Record<string, unknown>;
  };
  body: string;
  wikiPage: WikiPageFields;
  resolvedPath: ResolvedPath;
  sourceFormat: UnifiedSourceFormat;
  diagnostics: TransformerDiagnostic[];
  flags: {
    needsVersionInitialization: boolean;
    needsDocumentId: boolean;
    legacyPathMismatch: boolean;
    wikiConflict: boolean;
    /** True when PathMapper failed — callers must not push/pull write. */
    mappingFailed: boolean;
    /** Pull target exists with a different documentId. */
    identityConflict: boolean;
  };
}

/** Wiki.js page payload ready for API write (not an HTTP call). */
export interface WikiJsPagePayload {
  title: string;
  path: string;
  locale: string;
  tags?: string[];
  /** Markdown content including exactly one metadata block when user props exist (or empty props block). */
  content: string;
  siteId: string;
  mappingId: string;
  pageKey: string;
  pageId?: string;
}

/** Obsidian note payload ready for vault write (not a vault call). */
export interface ObsidianNotePayload {
  localPath: string;
  markdown: string;
  siteId: string;
  mappingId: string;
  pageKey: string;
}

export type TransformOk<T> = {
  ok: true;
  value: T;
  diagnostics: TransformerDiagnostic[];
};

export type TransformErr = {
  ok: false;
  code: TransformerDiagnosticCode;
  message: string;
  diagnostics: TransformerDiagnostic[];
  /** Partial unified model when available for UI/debug. */
  partial?: UnifiedMarkdown;
};

export type TransformResult<T> = TransformOk<T> | TransformErr;
