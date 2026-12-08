import type { TransformerDiagnostic } from "../types/document";

/**
 * P1 ISSUE-090-034 — Obsidian wiki-link / embed / attachment conversion.
 * Stub only: passes content through unchanged and records a diagnostic.
 * Full [[...]] / ![[...]] / attachment path conversion is deferred.
 */
export interface ObsidianSyntaxTransformResult {
  content: string;
  diagnostics: TransformerDiagnostic[];
  transformed: false;
}

export function passthroughObsidianSyntax(content: string): ObsidianSyntaxTransformResult {
  return {
    content,
    transformed: false,
    diagnostics: [
      {
        code: "syntax-passthrough",
        message:
          "Obsidian wiki-link/embed/attachment conversion is not implemented yet (ISSUE-090-034 P1); content passed through",
      },
    ],
  };
}

/** @deprecated placeholder for future bidirectional link rewrite */
export function convertObsidianSyntaxForWikiJs(content: string): ObsidianSyntaxTransformResult {
  return passthroughObsidianSyntax(content);
}
