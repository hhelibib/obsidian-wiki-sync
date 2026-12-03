import { stringify } from "yaml";
import { splitMarkdownFrontmatter } from "../documents/frontmatter-rewrite";
import { countAssetLinks } from "./hash";

export class PullFrontmatterError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PullFrontmatterError";
  }
}

export interface MergePulledMarkdownInput {
  remoteContent: string;
  existingMarkdown?: string;
  remotePath: string;
  locale: string;
  remotePageId: string;
  siteId: string;
  title?: string;
}

export interface MergedPulledMarkdown {
  markdown: string;
  assetLinkCount: number;
  hadExistingFrontmatter: boolean;
  yamlError?: boolean;
}

/**
 * Write Wiki.js source into a local note. Preserve user frontmatter fields,
 * merge plugin-managed wiki.path / locale / pageId / siteId, and never store
 * pull hashes in shared frontmatter.
 */
export function mergePulledMarkdown(input: MergePulledMarkdownInput): MergedPulledMarkdown {
  const remote = splitMarkdownFrontmatter(input.remoteContent.replace(/\r\n/g, "\n"));
  if (looksLikeBrokenFrontmatter(input.remoteContent) && remote.data === undefined && /^---/.test(input.remoteContent)) {
    if (input.existingMarkdown) {
      throw new PullFrontmatterError("远端 Frontmatter 无法解析，已阻止覆盖本地文件");
    }
  }
  let data: Record<string, unknown> = {};
  if (input.existingMarkdown) {
    const existing = splitMarkdownFrontmatter(input.existingMarkdown);
    if (/^---/.test(input.existingMarkdown) && existing.data === undefined) {
      throw new PullFrontmatterError("本地 Frontmatter 无法解析，已阻止覆盖");
    }
    if (existing.data) data = { ...existing.data };
  }
  if (remote.data) {
    data = { ...data, ...remote.data };
  }
  const wiki = isRecord(data.wiki) ? { ...data.wiki } : {};
  wiki.path = input.remotePath;
  wiki.locale = input.locale;
  wiki.pageId = input.remotePageId;
  wiki.siteId = input.siteId;
  if (input.title && !wiki.title) wiki.title = input.title;
  data.wiki = wiki;
  if (typeof data.wikiPath === "string") data.wikiPath = input.remotePath;
  if (typeof data.wikiLocale === "string") data.wikiLocale = input.locale;
  if (input.title && typeof data.title !== "string") data.title = input.title;

  const body = (remote.body || (!remote.data ? input.remoteContent.replace(/\r\n/g, "\n") : "")).replace(/^\n+/, "");
  const markdown = `---\n${stringify(data).trim()}\n---\n${body}${body.endsWith("\n") ? "" : "\n"}`;
  return {
    markdown,
    assetLinkCount: countAssetLinks(markdown),
    hadExistingFrontmatter: Boolean(remote.data || (input.existingMarkdown && splitMarkdownFrontmatter(input.existingMarkdown).data)),
    yamlError: false,
  };
}

function looksLikeBrokenFrontmatter(text: string): boolean {
  return /^---\r?\n/.test(text) && !/^---\r?\n[\s\S]*?\r?\n---/.test(text);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
