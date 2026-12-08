/**
 * ISSUE-090-034 — Obsidian wiki-link / embed / attachment conversion.
 * Pure string transforms; vault/asset upload stays in sync/engine link resolvers.
 */
import type { TransformerDiagnostic } from "../types/document";
import {
  defaultRemoteHref,
  isAttachmentTarget,
  parseWikiLinkBody,
  type WikiLinkParse,
} from "./markdown-links";

export interface ObsidianSyntaxOptions {
  /** Resolve wiki page targets to href/label; return null to keep raw. */
  resolvePage?: (link: WikiLinkParse) => { href: string; label?: string } | null;
  /** Prefix for relative attachment paths (default: attachments). */
  assetFolder?: string;
  /** When true, unknown/unresolved links become diagnostics but keep raw text. */
  keepUnresolved?: boolean;
}

export interface ObsidianSyntaxTransformResult {
  content: string;
  diagnostics: TransformerDiagnostic[];
  transformed: boolean;
}

/**
 * Convert Obsidian `[[...]]` / `![[...]]` to Markdown links/images for Wiki.js.
 * Skips fenced code by a simple fence split (same spirit as content/markdown.ts).
 */
export function convertObsidianSyntaxForWikiJs(
  content: string,
  options: ObsidianSyntaxOptions = {},
): ObsidianSyntaxTransformResult {
  const diagnostics: TransformerDiagnostic[] = [];
  let transformed = false;
  const assetFolder = (options.assetFolder ?? "attachments").replace(/^\/+|\/+$/g, "");

  const parts = splitFences(content);
  const out: string[] = [];
  for (const part of parts) {
    if (part.code) {
      out.push(part.text);
      continue;
    }
    out.push(
      part.text.replace(/(!)?\[\[([^\]]+)\]\]/g, (raw, embedMark: string | undefined, body: string) => {
        const embed = Boolean(embedMark);
        const link = { embed, raw, ...parseWikiLinkBody(body) } as WikiLinkParse;
        if (link.sizeHint) {
          diagnostics.push({
            code: "syntax-passthrough",
            message: `unsupported sized embed kept as-is: ${raw}`,
          });
          return raw;
        }
        if (!link.target) {
          diagnostics.push({ code: "syntax-passthrough", message: `empty wiki-link kept as-is: ${raw}` });
          return raw;
        }

        if (embed && isAttachmentTarget(link.target)) {
          const href = attachmentHref(link.target, assetFolder);
          const label = link.alias || fileBase(link.target);
          transformed = true;
          return `![${escapeLabel(label)}](${href})`;
        }

        if (embed && !isAttachmentTarget(link.target)) {
          // Page embed → link (Wiki.js has no Obsidian transclusion)
          diagnostics.push({
            code: "syntax-passthrough",
            message: `page embed converted to link (no transclusion): ${raw}`,
          });
        }

        const resolved = options.resolvePage?.(link);
        const href = resolved?.href || defaultRemoteHref(link.target, link.heading);
        const label = resolved?.label || link.alias || fileBase(link.target);
        transformed = true;
        return `[${escapeLabel(label)}](${href})`;
      }),
    );
  }

  return { content: out.join(""), diagnostics, transformed };
}

/**
 * Best-effort reverse: Markdown page links → `[[path|label]]`.
 * Leaves images and external URLs untouched.
 */
export function convertWikiJsSyntaxForObsidian(content: string): ObsidianSyntaxTransformResult {
  const diagnostics: TransformerDiagnostic[] = [];
  let transformed = false;
  const parts = splitFences(content);
  const out: string[] = [];
  for (const part of parts) {
    if (part.code) {
      out.push(part.text);
      continue;
    }
    out.push(
      part.text.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)/g, (raw, label: string, href: string) => {
        if (/^https?:\/\//i.test(href)) return raw;
        transformed = true;
        const target = href.replace(/^\//, "");
        return label && label !== target ? `![[${target}|${label}]]` : `![[${target}]]`;
      }).replace(/\[([^\]]+)\]\((\/[^)\s#]+)(#[^)\s]+)?(?:\s+"([^"]*)")?\)/g, (raw, label: string, path: string, hash?: string) => {
        if (/^https?:\/\//i.test(path)) return raw;
        transformed = true;
        const target = path.replace(/^\//, "") + (hash ? hash : "");
        const page = target.replace(/\.md$/i, "");
        return label && label !== fileBase(page) ? `[[${page}|${label}]]` : `[[${page}]]`;
      }),
    );
  }
  if (!transformed) {
    diagnostics.push({
      code: "syntax-passthrough",
      message: "no convertible Wiki.js markdown links found",
    });
  }
  return { content: out.join(""), diagnostics, transformed };
}

/** @deprecated use convertObsidianSyntaxForWikiJs */
export function passthroughObsidianSyntax(content: string): ObsidianSyntaxTransformResult {
  return convertObsidianSyntaxForWikiJs(content);
}


function attachmentHref(target: string, assetFolder: string): string {
  const cleaned = target.replace(/\\/g, "/").replace(/^\/+/, "");
  if (cleaned.includes("/")) return cleaned;
  return `${assetFolder}/${cleaned}`;
}

function fileBase(target: string): string {
  const base = target.replace(/\\/g, "/").split("/").pop() || target;
  return base.replace(/\.md$/i, "");
}

function escapeLabel(label: string): string {
  return label.replace(/\\/g, "\\\\").replace(/\[/g, "\\[").replace(/\]/g, "\\]");
}

function splitFences(content: string): Array<{ text: string; code: boolean }> {
  const parts: Array<{ text: string; code: boolean }> = [];
  const re = /```[\s\S]*?```|~~~[\s\S]*?~~~/g;
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(content)) !== null) {
    if (match.index > last) parts.push({ text: content.slice(last, match.index), code: false });
    parts.push({ text: match[0], code: true });
    last = match.index + match[0].length;
  }
  if (last < content.length) parts.push({ text: content.slice(last), code: false });
  if (parts.length === 0) parts.push({ text: content, code: false });
  return parts;
}

