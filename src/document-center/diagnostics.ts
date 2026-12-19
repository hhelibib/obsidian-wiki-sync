/**
 * ISSUE-090-052 — structured mapping/metadata/identity diagnostics for document center.
 */
import { classifyFrontmatter } from "../metadata/frontmatter-parser";
import { decodeMetadataBlock } from "../metadata/metadata-codec";
import { stripMetadataDisplay } from "../metadata/metadata-display";
import { resolveDocumentIdentity } from "../identity/identity-resolver";
import { isMappingError, type PathMapper } from "../mapping/path-mapper";

export type DocumentDiagnosticCode =
  | "mapping-missing"
  | "mapping-ambiguous"
  | "mapping-ok"
  | "legacy-path-mismatch"
  | "metadata-ok"
  | "metadata-missing"
  | "metadata-invalid"
  | "metadata-duplicated"
  | "metadata-unsupported"
  | "identity-unclaimed"
  | "identity-conflict"
  | "identity-ok"
  | "needs-version-initialization"
  | "base-missing"
  | "conflict-pending";

export type DocumentDiagnosticSeverity = "info" | "warn" | "error";

export interface DocumentDiagnostic {
  code: DocumentDiagnosticCode;
  message: string;
  severity: DocumentDiagnosticSeverity;
}

export interface DiagnoseDocumentInput {
  localPath: string;
  frontmatter?: Record<string, unknown>;
  /** Full markdown when available (enables metadata-block checks). */
  markdown?: string;
  siteId?: string;
  mappedRemotePath?: string;
  mappingStatus?: "mapped" | "conflict" | "invalid" | "unmapped";
  pathMapper?: PathMapper;
  hasBaseSnapshot?: boolean;
  conflictPending?: boolean;
}

export function diagnoseDocument(input: DiagnoseDocumentInput): DocumentDiagnostic[] {
  const diagnostics: DocumentDiagnostic[] = [];
  const mappingStatus =
    input.mappingStatus ??
    (input.mappedRemotePath ? "mapped" : "unmapped");

  // Mapping
  if (mappingStatus === "conflict" || mappingStatus === "invalid") {
    diagnostics.push({
      code: "mapping-ambiguous",
      message: mappingStatus === "conflict" ? "mapping conflict" : "mapping invalid",
      severity: "error",
    });
  } else if (mappingStatus === "unmapped" && !input.mappedRemotePath) {
    if (input.pathMapper) {
      const resolved = input.pathMapper.resolveLocal(input.localPath, input.siteId);
      if (isMappingError(resolved)) {
        diagnostics.push({
          code: resolved.code === "ambiguous" ? "mapping-ambiguous" : "mapping-missing",
          message: resolved.message,
          severity: resolved.code === "ambiguous" ? "error" : "warn",
        });
      } else {
        diagnostics.push({
          code: "mapping-ok",
          message: `mapped → ${resolved.remotePath}`,
          severity: "info",
        });
      }
    } else {
      diagnostics.push({
        code: "mapping-missing",
        message: "no mapping hit for this note",
        severity: "warn",
      });
    }
  } else if (input.mappedRemotePath) {
    diagnostics.push({
      code: "mapping-ok",
      message: `mapped → ${input.mappedRemotePath}`,
      severity: "info",
    });
  }

  const markdown = input.markdown ?? (input.frontmatter ? wrapFrontmatter(input.frontmatter) : undefined);
  if (markdown) {
    const classified = classifyFrontmatter(markdown);
    const legacyPath =
      classified.wiki.legacyPath ||
      (typeof classified.legacy.wikiPath === "string" ? classified.legacy.wikiPath : undefined) ||
      (typeof input.frontmatter?.wikiPath === "string" ? input.frontmatter.wikiPath : undefined);

    if (legacyPath && input.mappedRemotePath) {
      if (normalizePath(legacyPath) !== normalizePath(input.mappedRemotePath)) {
        diagnostics.push({
          code: "legacy-path-mismatch",
          message: `legacy path ${legacyPath} ≠ mapped ${input.mappedRemotePath}`,
          severity: "warn",
        });
      }
    }

    const identity = resolveDocumentIdentity({
      siteId: input.siteId || "default-site",
      documentId: classified.wiki.documentId,
      versionCode: classified.wiki.versionCode,
      locale: classified.wiki.locale,
      localPath: input.localPath,
      remotePath: input.mappedRemotePath,
    });

    if (identity.status === "conflict" || identity.status === "ambiguous") {
      diagnostics.push({
        code: "identity-conflict",
        message: identity.message,
        severity: "error",
      });
    } else if (identity.status === "unclaimed") {
      diagnostics.push({
        code: "identity-unclaimed",
        message: identity.message,
        severity: "warn",
      });
    } else if (identity.status === "needs-version-initialization") {
      diagnostics.push({
        code: "needs-version-initialization",
        message: identity.message,
        severity: "warn",
      });
    } else {
      diagnostics.push({
        code: "identity-ok",
        message: `documentId=${identity.identity?.documentId}`,
        severity: "info",
      });
      if (!classified.wiki.versionCode) {
        diagnostics.push({
          code: "needs-version-initialization",
          message: "versionCode missing",
          severity: "warn",
        });
      }
    }
  }

  if (input.markdown) {
    const meta = decodeMetadataBlock(stripMetadataDisplay(input.markdown).content);
    const code: DocumentDiagnosticCode =
      meta.status === "ok"
        ? "metadata-ok"
        : meta.status === "missing"
          ? "metadata-missing"
          : meta.status === "duplicated"
            ? "metadata-duplicated"
            : meta.status === "unsupported"
              ? "metadata-unsupported"
              : "metadata-invalid";
    diagnostics.push({
      code,
      message: meta.diagnostics[0]?.message || `metadata block status=${meta.status}`,
      severity:
        meta.status === "ok" ? "info" : meta.status === "missing" ? "warn" : "error",
    });
  }

  if (input.hasBaseSnapshot === false) {
    diagnostics.push({
      code: "base-missing",
      message: "no Base snapshot for three-way merge",
      severity: "warn",
    });
  }
  if (input.conflictPending) {
    diagnostics.push({
      code: "conflict-pending",
      message: "unresolved sync conflict",
      severity: "error",
    });
  }

  return diagnostics;
}

/** Codes useful in the document-center table (skip noisy info). */
export function formatDiagnosticsSummary(diagnostics: DocumentDiagnostic[]): string {
  const notable = diagnostics.filter((d) => d.severity !== "info");
  if (!notable.length) return "";
  return notable.map((d) => d.code).join(", ");
}

function wrapFrontmatter(data: Record<string, unknown>): string {
  const wiki = data.wiki && typeof data.wiki === "object" && !Array.isArray(data.wiki)
    ? (data.wiki as Record<string, unknown>)
    : {};
  const lines = ["---"];
  if (Object.keys(wiki).length > 0) {
    lines.push("wiki:");
    for (const [k, v] of Object.entries(wiki)) {
      if (v == null) continue;
      if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") {
        lines.push(`  ${k}: ${JSON.stringify(v)}`);
      }
    }
  }
  if (typeof data.wikiPath === "string") {
    lines.push(`wikiPath: ${JSON.stringify(data.wikiPath)}`);
  }
  if (typeof data.title === "string") {
    lines.push(`title: ${JSON.stringify(data.title)}`);
  }
  if (lines.length === 1) lines.push("{}");
  lines.push("---", "");
  return lines.join("\n");
}

function normalizePath(path: string): string {
  return path.trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
}
