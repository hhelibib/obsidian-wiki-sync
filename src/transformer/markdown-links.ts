import type { TransformerDiagnostic } from "../types/document";

export interface WikiLinkParse {
  embed: boolean;
  target: string;
  heading?: string;
  alias?: string;
  /** Raw size/width suffix for embeds like ![[x|100]] — unsupported for conversion. */
  sizeHint?: string;
  raw: string;
}

const WIKI_LINK_RE = /(!)?\[\[([^\]]+)\]\]/g;

/** Parse one Obsidian wiki-link body (inside [[...]]). */
export function parseWikiLinkBody(body: string): Omit<WikiLinkParse, "embed" | "raw"> {
  let text = body.trim();
  let alias: string | undefined;
  let sizeHint: string | undefined;
  const pipe = text.indexOf("|");
  if (pipe !== -1) {
    const right = text.slice(pipe + 1).trim();
    text = text.slice(0, pipe).trim();
    if (/^\d+(px|%)?$/.test(right) || /^\d+x\d+$/i.test(right)) sizeHint = right;
    else alias = right;
  }
  let heading: string | undefined;
  const hash = text.indexOf("#");
  if (hash !== -1) {
    heading = text.slice(hash + 1).trim() || undefined;
    text = text.slice(0, hash).trim();
  }
  return { target: text, heading, alias, sizeHint };
}

export function findWikiLinks(content: string): WikiLinkParse[] {
  const out: WikiLinkParse[] = [];
  WIKI_LINK_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = WIKI_LINK_RE.exec(content)) !== null) {
    const parsed = parseWikiLinkBody(match[2] ?? "");
    out.push({
      embed: Boolean(match[1]),
      raw: match[0],
      ...parsed,
    });
  }
  return out;
}

export function isAttachmentTarget(target: string): boolean {
  return /\.(png|jpe?g|gif|webp|svg|pdf|mp[34]|wav|m4a|zip|canvas)$/i.test(target);
}

/** Default remote page path from a wiki-link target (no leading slash normalization beyond /). */
export function defaultRemoteHref(target: string, heading?: string): string {
  const cleaned = target.replace(/\\/g, "/").replace(/\.md$/i, "").replace(/^\/+/, "");
  const base = cleaned ? `/${cleaned}` : "/";
  if (!heading) return base;
  const slug = heading.trim().toLowerCase().replace(/\s+/g, "-");
  return `${base}#${encodeURIComponent(slug)}`;
}
