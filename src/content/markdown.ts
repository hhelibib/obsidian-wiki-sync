export interface LinkResolution {
  href?: string;
  label?: string;
  warning?: string;
  /** When true, the page must not be published with this unresolved link. */
  failed?: boolean;
  /** Replace an embed with this markdown instead of a link or image. */
  transclusion?: string;
  /** Render as a page link even if the source syntax was an embed. */
  asPageLink?: boolean;
  media?: "page" | "image" | "pdf" | "file";
  title?: string;
}

export interface MarkdownTransform {
  markdown: string;
  warnings: string[];
  errors: string[];
}

type Piece =
  | { kind: "text"; text: string }
  | { kind: "code"; text: string }
  | { kind: "wiki"; embed: boolean; raw: string; target: string; heading?: string; label?: string }
  | { kind: "mdlink"; embed: boolean; label: string; href: string; title?: string; raw: string };

const FENCE = /```[\s\S]*?```|~~~[\s\S]*?~~~/g;

export async function transformMarkdown(
  source: string,
  resolveWiki: (target: string, heading: string | undefined, embed: boolean) => Promise<LinkResolution>,
  resolveLocal: (href: string, embed: boolean) => Promise<LinkResolution | undefined>,
): Promise<MarkdownTransform> {
  const warnings: string[] = [];
  const errors: string[] = [];
  const output: string[] = [];
  let cursor = 0;

  for (const match of source.matchAll(FENCE)) {
    const index = match.index ?? 0;
    if (index > cursor) {
      output.push(await transformProse(source.slice(cursor, index), resolveWiki, resolveLocal, warnings, errors));
    }
    output.push(match[0]);
    cursor = index + match[0].length;
  }

  if (cursor < source.length) {
    output.push(await transformProse(source.slice(cursor), resolveWiki, resolveLocal, warnings, errors));
  }

  return { markdown: output.join(""), warnings, errors };
}

export function publishBlockedReason(transform: MarkdownTransform): string | null {
  if (transform.errors.length === 0) return null;
  return `附件或嵌入处理失败，已取消发布：${transform.errors.join("；")}`;
}

async function transformProse(
  source: string,
  resolveWiki: (target: string, heading: string | undefined, embed: boolean) => Promise<LinkResolution>,
  resolveLocal: (href: string, embed: boolean) => Promise<LinkResolution | undefined>,
  warnings: string[],
  errors: string[],
): Promise<string> {
  const pieces = tokenizeProse(source);
  let output = "";
  for (const piece of pieces) {
    if (piece.kind === "text" || piece.kind === "code") {
      output += piece.text;
      continue;
    }
    if (piece.kind === "wiki") {
      const resolved = await resolveWiki(piece.target, piece.heading, piece.embed);
      output += renderResolved(piece.embed, piece.label || piece.target, resolved, piece.raw, warnings, errors);
      continue;
    }
    const resolved = await resolveLocal(piece.href, piece.embed);
    if (!resolved) {
      output += piece.raw;
      continue;
    }
    output += renderResolved(
      piece.embed,
      piece.label || resolved.label || piece.href,
      { ...resolved, title: resolved.title ?? piece.title },
      piece.raw,
      warnings,
      errors,
    );
  }
  return output;
}

function renderResolved(
  embed: boolean,
  label: string,
  resolved: LinkResolution,
  fallback: string,
  warnings: string[],
  errors: string[],
): string {
  if (resolved.warning) warnings.push(resolved.warning);
  if (resolved.failed) {
    errors.push(resolved.warning || `无法处理链接 ${fallback}`);
    return fallback;
  }
  if (resolved.transclusion != null) return resolved.transclusion;
  if (!resolved.href) return fallback;

  const href = resolved.href;
  const text = escapeLinkLabel(label || resolved.label || href);
  const titled = resolved.title ? `${href} ${resolved.title}` : href;
  const media = resolved.media ?? (resolved.asPageLink ? "page" : embed ? "image" : "file");
  if (media === "pdf" && embed) {
    return `<iframe src="${escapeAttribute(href)}" title="${escapeAttribute(resolved.label || label)}" width="100%" height="640"></iframe>`;
  }
  if (media === "page" || resolved.asPageLink || (media === "pdf" && !embed) || (media === "file" && !embed)) {
    return `[${text}](${titled})`;
  }
  return embed || media === "image" ? `![${text}](${titled})` : `[${text}](${titled})`;
}

function escapeLinkLabel(label: string): string {
  return label.replace(/\\/g, "\\\\").replace(/\[/g, "\\[").replace(/\]/g, "\\]");
}

function escapeAttribute(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

function tokenizeProse(source: string): Piece[] {
  const pieces: Piece[] = [];
  let text = "";
  let index = 0;

  const flush = () => {
    if (text) {
      pieces.push({ kind: "text", text });
      text = "";
    }
  };

  while (index < source.length) {
    const code = readInlineCode(source, index);
    if (code) {
      flush();
      pieces.push({ kind: "code", text: code.text });
      index = code.next;
      continue;
    }

    const wiki = readWikiLink(source, index);
    if (wiki) {
      flush();
      pieces.push(wiki.piece);
      index = wiki.next;
      continue;
    }

    const md = readMarkdownLink(source, index);
    if (md) {
      flush();
      pieces.push(md.piece);
      index = md.next;
      continue;
    }

    text += source[index];
    index += 1;
  }

  flush();
  return pieces;
}

function readInlineCode(source: string, index: number): { text: string; next: number } | undefined {
  if (source[index] !== "`") return undefined;
  let ticks = 0;
  while (source[index + ticks] === "`") ticks += 1;
  let cursor = index + ticks;
  while (cursor < source.length) {
    if (source[cursor] === "`") {
      let close = 0;
      while (source[cursor + close] === "`") close += 1;
      if (close === ticks) {
        return { text: source.slice(index, cursor + close), next: cursor + close };
      }
      cursor += close;
      continue;
    }
    cursor += 1;
  }
  return undefined;
}

function readWikiLink(source: string, index: number): { piece: Extract<Piece, { kind: "wiki" }>; next: number } | undefined {
  if (index > 0 && source[index - 1] === "\\") return undefined;
  const embed = source.startsWith("![[", index);
  const start = embed ? index : source.startsWith("[[", index) ? index : -1;
  if (start === -1) return undefined;
  const contentStart = start + (embed ? 3 : 2);
  const end = source.indexOf("]]", contentStart);
  if (end === -1) return undefined;

  const raw = source.slice(start, end + 2);
  const inner = source.slice(contentStart, end);
  const aliasAt = inner.indexOf("|");
  const targetPart = aliasAt === -1 ? inner : inner.slice(0, aliasAt);
  const label = aliasAt === -1 ? undefined : inner.slice(aliasAt + 1);
  const headingAt = targetPart.indexOf("#");
  const target = (headingAt === -1 ? targetPart : targetPart.slice(0, headingAt)).trim();
  const heading = headingAt === -1 ? undefined : targetPart.slice(headingAt + 1).trim();
  if (!target) return undefined;

  return {
    piece: { kind: "wiki", embed, raw, target, heading, label },
    next: end + 2,
  };
}

function readMarkdownLink(source: string, index: number): { piece: Extract<Piece, { kind: "mdlink" }>; next: number } | undefined {
  const embed = source.startsWith("![", index);
  if (!embed && source[index] !== "[") return undefined;
  if (source.startsWith("![[", index) || source.startsWith("[[", index)) return undefined;
  const labelStart = index + (embed ? 2 : 1);
  const labelEnd = findBalanced(source, labelStart, "[", "]");
  if (labelEnd === -1 || source[labelEnd + 1] !== "(") return undefined;
  const hrefStart = labelEnd + 2;
  const hrefEnd = findBalanced(source, hrefStart, "(", ")");
  if (hrefEnd === -1) return undefined;

  const label = source.slice(labelStart, labelEnd);
  const rawDest = source.slice(hrefStart, hrefEnd).trim();
  const parsed = parseLinkDestination(rawDest);
  if (!parsed || !isLocalHref(parsed.href)) return undefined;

  return {
    piece: {
      kind: "mdlink",
      embed,
      label,
      href: parsed.href,
      title: parsed.title,
      raw: source.slice(index, hrefEnd + 1),
    },
    next: hrefEnd + 1,
  };
}

function findBalanced(source: string, start: number, open: string, close: string): number {
  let depth = 1;
  for (let index = start; index < source.length; index += 1) {
    const char = source[index];
    if (char === "\\" && index + 1 < source.length) {
      index += 1;
      continue;
    }
    if (char === open) depth += 1;
    else if (char === close) {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  return -1;
}

function parseLinkDestination(raw: string): { href: string; title?: string } | undefined {
  if (!raw) return undefined;
  if (raw.startsWith("<")) {
    const end = raw.indexOf(">");
    if (end === -1) return undefined;
    const href = raw.slice(1, end).trim();
    const rest = raw.slice(end + 1).trim();
    return { href, ...(rest ? { title: rest } : {}) };
  }
  const titleMatch = raw.match(/^(\S+)\s+([\"'].*[\"'])$/);
  if (titleMatch) return { href: titleMatch[1], title: titleMatch[2] };
  return { href: raw };
}

export function isLocalHref(href: string): boolean {
  const lower = href.toLowerCase();
  if (!href || href.startsWith("#") || href.startsWith("/")) return false;
  return !/^[a-z][a-z0-9+.-]*:/.test(lower);
}

export function stripHeading(href: string): { path: string; heading?: string } {
  const hash = href.indexOf("#");
  if (hash === -1) return { path: href };
  const heading = href.slice(hash + 1);
  return { path: href.slice(0, hash), heading: safeDecode(heading) };
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
