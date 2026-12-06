/**
 * Markdown block splitting and three-way merge (design 05 §4.1–4.2).
 * No external merge library in 0.6.0 foundation — keep Obsidian bundle small.
 */

export type MarkdownBlockKind =
  | "heading"
  | "paragraph"
  | "list"
  | "blockquote"
  | "code"
  | "table"
  | "frontmatter"
  | "other";

export interface MarkdownBlock {
  id: string;
  kind: MarkdownBlockKind;
  text: string;
}

export type BlockMergeDecision =
  | { status: "unchanged"; text: string }
  | { status: "auto"; text: string; from: "local" | "remote" | "both" }
  | { status: "conflict"; base: string; local: string; remote: string };

export interface ThreeWayMergeResult {
  clean: boolean;
  blocks: BlockMergeDecision[];
  /** Joined markdown when clean; undefined when conflicts remain. */
  merged?: string;
}

/** Split markdown into structural blocks. Frontmatter is a single leading block when present. */
export function splitMarkdownBlocks(source: string): MarkdownBlock[] {
  const normalized = source.replace(/\r\n/g, "\n");
  const blocks: MarkdownBlock[] = [];
  let rest = normalized;
  let index = 0;

  if (rest.startsWith("---\n")) {
    const end = rest.indexOf("\n---\n", 4);
    if (end !== -1) {
      const fm = rest.slice(0, end + 5);
      blocks.push({ id: `b${index++}`, kind: "frontmatter", text: fm.replace(/\n$/, "") });
      rest = rest.slice(end + 5).replace(/^\n/, "");
    }
  }

  const lines = rest.split("\n");
  let i = 0;
  while (i < lines.length) {
    if (lines[i] === "" ) {
      i += 1;
      continue;
    }
    // Fenced code
    if (/^```/.test(lines[i])) {
      const start = i;
      i += 1;
      while (i < lines.length && !/^```/.test(lines[i])) i += 1;
      if (i < lines.length) i += 1;
      blocks.push({ id: `b${index++}`, kind: "code", text: lines.slice(start, i).join("\n") });
      continue;
    }
    // Heading
    if (/^#{1,6}\s/.test(lines[i])) {
      blocks.push({ id: `b${index++}`, kind: "heading", text: lines[i] });
      i += 1;
      continue;
    }
    // Table (consecutive lines starting with |)
    if (/^\|/.test(lines[i])) {
      const start = i;
      while (i < lines.length && /^\|/.test(lines[i])) i += 1;
      blocks.push({ id: `b${index++}`, kind: "table", text: lines.slice(start, i).join("\n") });
      continue;
    }
    // Blockquote
    if (/^>/.test(lines[i])) {
      const start = i;
      while (i < lines.length && (/^>/.test(lines[i]) || lines[i] === "")) {
        if (lines[i] === "" && (i + 1 >= lines.length || !/^>/.test(lines[i + 1]))) break;
        i += 1;
      }
      blocks.push({ id: `b${index++}`, kind: "blockquote", text: lines.slice(start, i).join("\n") });
      continue;
    }
    // List
    if (/^\s*([-*+]|\d+\.)\s+/.test(lines[i])) {
      const start = i;
      while (i < lines.length && ( /^\s*([-*+]|\d+\.)\s+/.test(lines[i]) || /^\s{2,}\S/.test(lines[i]) )) i += 1;
      blocks.push({ id: `b${index++}`, kind: "list", text: lines.slice(start, i).join("\n") });
      continue;
    }
    // Paragraph until blank
    const start = i;
    while (i < lines.length && lines[i] !== "") i += 1;
    blocks.push({ id: `b${index++}`, kind: "paragraph", text: lines.slice(start, i).join("\n") });
  }

  return blocks;
}

/**
 * Three-way merge by block identity aligned on Base order.
 * Non-overlapping edits auto-merge; same-block edits conflict.
 * Without usable Base content, returns a single conflict covering whole documents.
 */
export function mergeMarkdownThreeWay(input: {
  base: string;
  local: string;
  remote: string;
}): ThreeWayMergeResult {
  if (!input.base.trim()) {
    return {
      clean: false,
      blocks: [{ status: "conflict", base: "", local: input.local, remote: input.remote }],
    };
  }
  if (input.local === input.remote) {
    return { clean: true, blocks: [{ status: "unchanged", text: input.local }], merged: input.local };
  }
  if (input.local === input.base) {
    return { clean: true, blocks: [{ status: "auto", text: input.remote, from: "remote" }], merged: input.remote };
  }
  if (input.remote === input.base) {
    return { clean: true, blocks: [{ status: "auto", text: input.local, from: "local" }], merged: input.local };
  }

  const baseBlocks = splitMarkdownBlocks(input.base);
  const localBlocks = splitMarkdownBlocks(input.local);
  const remoteBlocks = splitMarkdownBlocks(input.remote);

  // Align by structural index when kind sequences match; otherwise fall back to whole-doc conflict.
  const kindsEqual =
    baseBlocks.length === localBlocks.length &&
    baseBlocks.length === remoteBlocks.length &&
    baseBlocks.every((b, i) => b.kind === localBlocks[i]?.kind && b.kind === remoteBlocks[i]?.kind);

  if (!kindsEqual) {
    // Try heading-anchored alignment: zip by order still if lengths match kinds pairwise with base.
    const localAligned = alignByKindOrder(baseBlocks, localBlocks);
    const remoteAligned = alignByKindOrder(baseBlocks, remoteBlocks);
    if (!localAligned || !remoteAligned) {
      return {
        clean: false,
        blocks: [{ status: "conflict", base: input.base, local: input.local, remote: input.remote }],
      };
    }
    return mergeAligned(baseBlocks, localAligned, remoteAligned);
  }

  return mergeAligned(baseBlocks, localBlocks, remoteBlocks);
}

function alignByKindOrder(baseBlocks: MarkdownBlock[], sideBlocks: MarkdownBlock[]): MarkdownBlock[] | null {
  if (baseBlocks.length !== sideBlocks.length) return null;
  if (!baseBlocks.every((b, i) => b.kind === sideBlocks[i]?.kind)) return null;
  return sideBlocks;
}

function mergeAligned(baseBlocks: MarkdownBlock[], localBlocks: MarkdownBlock[], remoteBlocks: MarkdownBlock[]): ThreeWayMergeResult {
  const decisions: BlockMergeDecision[] = [];
  for (let i = 0; i < baseBlocks.length; i++) {
    const base = baseBlocks[i];
    const local = localBlocks[i];
    const remote = remoteBlocks[i];
    const localChanged = local.text !== base.text;
    const remoteChanged = remote.text !== base.text;
    if (!localChanged && !remoteChanged) {
      decisions.push({ status: "unchanged", text: base.text });
      continue;
    }
    if (localChanged && !remoteChanged) {
      decisions.push({ status: "auto", text: local.text, from: "local" });
      continue;
    }
    if (remoteChanged && !localChanged) {
      decisions.push({ status: "auto", text: remote.text, from: "remote" });
      continue;
    }
    if (local.text === remote.text) {
      decisions.push({ status: "auto", text: local.text, from: "both" });
      continue;
    }
    decisions.push({ status: "conflict", base: base.text, local: local.text, remote: remote.text });
  }
  const clean = decisions.every((d) => d.status !== "conflict");
  const merged = clean ? decisions.map((d) => ("text" in d ? d.text : "")).filter(Boolean).join("\n\n") : undefined;
  return { clean, blocks: decisions, merged };
}


/** Resolve conflict decisions into final markdown. */
export function applyMergeDecisions(
  decisions: BlockMergeDecision[],
  resolutions: Array<"local" | "remote" | "manual" | "both" | "defer">,
  manuals?: Array<string | undefined>,
): { ok: boolean; markdown?: string; deferred: boolean } {
  if (resolutions.length !== decisions.length) return { ok: false, deferred: false };
  const parts: string[] = [];
  let deferred = false;
  for (let i = 0; i < decisions.length; i++) {
    const d = decisions[i];
    const r = resolutions[i];
    if (d.status !== "conflict") {
      parts.push(d.text);
      continue;
    }
    if (r === "defer") { deferred = true; continue; }
    if (r === "local") parts.push(d.local);
    else if (r === "remote") parts.push(d.remote);
    else if (r === "both") parts.push([d.local, d.remote].filter(Boolean).join("\n\n"));
    else if (r === "manual") parts.push(manuals?.[i] ?? "");
    else return { ok: false, deferred: false };
  }
  if (deferred) return { ok: false, deferred: true };
  return { ok: true, deferred: false, markdown: parts.filter((p) => p !== undefined).join("\n\n") };
}
