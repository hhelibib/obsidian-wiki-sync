import { parse, stringify } from "yaml";
import { migrateLegacyFrontmatter } from "../types/identity";

export interface WikiFrontmatterPatch {
  path?: string;
  locale?: string;
  documentId?: string;
  version?: string;
  pageKey?: string;
  title?: string;
  description?: string;
  status?: string;
}

export function splitMarkdownFrontmatter(markdown: string): {
  data: Record<string, unknown> | undefined;
  body: string;
} {
  const match = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n)?/);
  if (!match) return { data: undefined, body: markdown };
  try {
    const parsed = parse(match[1]);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return { data: parsed as Record<string, unknown>, body: markdown.slice(match[0].length) };
    }
  } catch {
    return { data: undefined, body: markdown };
  }
  return { data: undefined, body: markdown.slice(match[0].length) };
}

/**
 * Patch `wiki.*` (and matching legacy fields) without changing the note body.
 * Used when copying a version so the new files do not keep the old identity.
 */
export function applyWikiFrontmatter(markdown: string, patch: WikiFrontmatterPatch): string {
  const split = splitMarkdownFrontmatter(markdown);
  const data: Record<string, unknown> = { ...(split.data ?? {}) };
  const wiki = isRecord(data.wiki) ? { ...data.wiki } : {};

  if (patch.path != null) {
    wiki.path = patch.path;
    if (typeof data.wikiPath === "string") data.wikiPath = patch.path;
  }
  if (patch.locale != null) {
    wiki.locale = patch.locale;
    if (typeof data.wikiLocale === "string") data.wikiLocale = patch.locale;
  }
  if (patch.documentId != null) wiki.documentId = patch.documentId;
  if (patch.version != null) wiki.version = patch.version;
  if (patch.pageKey != null) wiki.pageKey = patch.pageKey;
  if (patch.title != null) wiki.title = patch.title;
  if (patch.description != null) wiki.description = patch.description;
  if (patch.status != null) {
    wiki.status = patch.status;
    if (typeof data.wikiPublishState === "string") data.wikiPublishState = patch.status;
    if (typeof data.wikiStatus === "string") data.wikiStatus = patch.status;
  }

  data.wiki = wiki;
  const body = split.body.replace(/^\r?\n/, "");
  return `---\n${stringify(data).trim()}\n---\n${body}`;
}

export function readWikiMetaFromMarkdown(markdown: string) {
  return migrateLegacyFrontmatter(splitMarkdownFrontmatter(markdown).data);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
