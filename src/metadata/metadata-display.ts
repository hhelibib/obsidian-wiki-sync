/**
 * Friendly metadata display layer (design 07 §6.1 / §6.4).
 *
 * Machine payload (obsidian-wiki-sync-metadata block) is the only source of truth.
 * Display is generated from that payload and must never be parsed back into properties.
 */

export const DISPLAY_COMMENT_START = "<!-- obsidian-wiki-sync:display:start -->";
export const DISPLAY_COMMENT_END = "<!-- obsidian-wiki-sync:display:end -->";

export type MetadataDisplayMode = "details" | "summary";

export interface MetadataDisplayOptions {
  /** Prefer HTML details fold when true (default). Falls back to plain summary heading. */
  mode?: MetadataDisplayMode;
}

export interface LocatedDisplayBlock {
  raw: string;
  start: number;
  end: number;
}

/** Escape text for HTML attribute/text contexts used in the display layer. */
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatScalar(value: unknown): string {
  if (value === null) return "null";
  if (value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function renderPropertyRows(properties: Record<string, unknown>): string {
  const keys = Object.keys(properties);
  if (keys.length === 0) {
    return "_（无用户属性）_";
  }
  const lines: string[] = ["| 属性 | 值 |", "| --- | --- |"];
  for (const key of keys) {
    const raw = properties[key];
    let cell: string;
    if (Array.isArray(raw)) {
      cell = raw.map((item) => formatScalar(item)).join(", ");
    } else if (raw !== null && typeof raw === "object") {
      cell = "`" + formatScalar(raw).replace(/\|/g, "\\|") + "`";
    } else {
      cell = formatScalar(raw).replace(/\|/g, "\\|");
    }
    const safeKey = key.replace(/\|/g, "\\|");
    lines.push("| " + safeKey + " | " + cell + " |");
  }
  return lines.join("\n");
}

/**
 * Build a human-readable display section from machine properties.
 * Does not include the machine metadata block itself.
 */
export function renderMetadataDisplay(
  properties: Record<string, unknown>,
  options?: MetadataDisplayOptions,
): string {
  const mode: MetadataDisplayMode = options?.mode ?? "details";
  const table = renderPropertyRows(properties ?? {});
  const inner =
    mode === "details"
      ? [
          "<details>",
          "<summary>" + escapeHtml("文档属性（由同步插件生成，请勿当作数据源编辑）") + "</summary>",
          "",
          table,
          "",
          "</details>",
        ].join("\n")
      : ["### 文档属性（摘要）", "", table].join("\n");

  return [DISPLAY_COMMENT_START, inner, DISPLAY_COMMENT_END].join("\n");
}

const DISPLAY_RE =
  /<!--\s*obsidian-wiki-sync:display:start\s*-->[\s\S]*?<!--\s*obsidian-wiki-sync:display:end\s*-->/gi;

export function findMetadataDisplayBlocks(markdown: string): LocatedDisplayBlock[] {
  const blocks: LocatedDisplayBlock[] = [];
  const re = new RegExp(DISPLAY_RE.source, "gi");
  let match: RegExpExecArray | null;
  while ((match = re.exec(markdown)) !== null) {
    blocks.push({
      raw: match[0],
      start: match.index,
      end: match.index + match[0].length,
    });
  }
  return blocks;
}

/** Remove all display layers. Never used as a property source. */
export function stripMetadataDisplay(markdown: string): { content: string; hadDisplay: boolean } {
  const blocks = findMetadataDisplayBlocks(markdown);
  if (blocks.length === 0) return { content: markdown, hadDisplay: false };
  let content = markdown;
  for (let i = blocks.length - 1; i >= 0; i--) {
    const b = blocks[i];
    content = content.slice(0, b.start) + content.slice(b.end);
  }
  content = content.replace(/\n{3,}/g, "\n\n");
  return { content, hadDisplay: true };
}

/**
 * Insert or replace the display layer next to the machine metadata block.
 * If a machine block exists, display is placed immediately after it.
 * Display-only edits are discarded on the next upsert from properties.
 */
export function upsertMetadataDisplay(
  markdown: string,
  properties: Record<string, unknown>,
  options?: MetadataDisplayOptions,
): string {
  const stripped = stripMetadataDisplay(markdown).content;
  const display = renderMetadataDisplay(properties, options);

  const fenceRe =
    /(?:<!--\s*obsidian-wiki-sync:metadata:start\s*-->\s*)?(?:`{3,}|~{3,})ya?ml[ \t]*\r?\n[\s\S]*?\r?\n(?:`{3,}|~{3,})[ \t]*(?:\r?\n)?(?:<!--\s*obsidian-wiki-sync:metadata:end\s*-->)?/gi;

  let lastEnd = -1;
  let match: RegExpExecArray | null;
  while ((match = fenceRe.exec(stripped)) !== null) {
    if ((match[0] ?? "").includes("obsidian-wiki-sync-metadata")) {
      lastEnd = match.index + match[0].length;
    }
  }

  if (lastEnd >= 0) {
    const before = stripped.slice(0, lastEnd).replace(/\s*$/, "\n");
    const after = stripped.slice(lastEnd).replace(/^\r?\n*/, "\n");
    return before + "\n" + display + "\n" + after;
  }

  return display + "\n" + stripped.replace(/^\r?\n*/, "");
}
