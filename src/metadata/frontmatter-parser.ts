import { parse, stringify } from "yaml";
import type { ClassifiedFrontmatter, MetadataDiagnostic, WikiPluginProperties } from "../types/metadata";
import {
  applyLegacyReads,
  extractLegacyFields,
  isRecord,
  LEGACY_FRONTMATTER_KEYS,
  parseWikiPluginProperties,
  toWritableWikiObject,
} from "./wiki-properties";

export interface WikiPluginPatch {
  documentId?: string | null;
  versionCode?: string | null;
  locale?: string | null;
  publishState?: WikiPluginProperties["publishState"] | null;
}

/**
 * Split markdown into YAML frontmatter + body without classifying.
 * Illegal YAML → data undefined, body still stripped when fence exists.
 */
export function splitFrontmatter(markdown: string): {
  data: Record<string, unknown> | undefined;
  body: string;
  fenceMatched: boolean;
  yamlError?: string;
} {
  const match = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n)?/);
  if (!match) return { data: undefined, body: markdown, fenceMatched: false };
  try {
    const parsed = parse(match[1]);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return {
        data: parsed as Record<string, unknown>,
        body: markdown.slice(match[0].length),
        fenceMatched: true,
      };
    }
    return {
      data: undefined,
      body: markdown.slice(match[0].length),
      fenceMatched: true,
      yamlError: "frontmatter YAML root must be a mapping",
    };
  } catch (error) {
    return {
      data: undefined,
      body: markdown.slice(match[0].length),
      fenceMatched: true,
      yamlError: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * Classify frontmatter into plugin wiki props, Obsidian user props, and body.
 * Does not mutate the source markdown.
 */
export function classifyFrontmatter(markdown: string): ClassifiedFrontmatter {
  const diagnostics: MetadataDiagnostic[] = [];
  const split = splitFrontmatter(markdown);

  if (!split.fenceMatched) {
    diagnostics.push({ code: "missing-frontmatter", message: "no YAML frontmatter fence" });
    return {
      hasFrontmatter: false,
      wiki: {},
      wikiUnknown: {},
      obsidian: {},
      legacy: {},
      body: split.body,
      diagnostics,
      wikiConflict: false,
    };
  }

  if (split.yamlError || !split.data) {
    diagnostics.push({
      code: "invalid-frontmatter-yaml",
      message: split.yamlError || "frontmatter could not be parsed",
    });
    return {
      hasFrontmatter: true,
      wiki: {},
      wikiUnknown: {},
      obsidian: {},
      legacy: {},
      body: split.body,
      diagnostics,
      wikiConflict: true,
    };
  }

  const raw = split.data;
  const legacy = extractLegacyFields(raw);
  let wikiConflict = false;
  let wiki: WikiPluginProperties = {};
  let wikiUnknown: Record<string, unknown> = {};

  if (raw.wiki === undefined || raw.wiki === null) {
    // no wiki namespace
  } else if (!isRecord(raw.wiki)) {
    wikiConflict = true;
    diagnostics.push({
      code: "wiki-not-object",
      message: "wiki frontmatter field is not an object; refusing to overwrite",
      path: "wiki",
    });
  } else {
    const parsed = parseWikiPluginProperties(raw.wiki);
    wiki = parsed.properties;
    wikiUnknown = parsed.unknown;
    diagnostics.push(...parsed.diagnostics);
    if (parsed.diagnostics.some((d) => d.code === "wiki-field-conflict")) {
      wikiConflict = true;
    }
  }

  const legacyApplied = applyLegacyReads(wiki, legacy);
  wiki = legacyApplied.properties;
  diagnostics.push(...legacyApplied.diagnostics);
  if (legacyApplied.diagnostics.some((d) => d.code === "wiki-field-conflict")) {
    wikiConflict = true;
  }

  const obsidian: Record<string, unknown> = {};
  const legacyKeySet = new Set<string>(LEGACY_FRONTMATTER_KEYS);
  for (const [key, value] of Object.entries(raw)) {
    if (key === "wiki") continue;
    if (legacyKeySet.has(key)) continue;
    obsidian[key] = value;
  }

  return {
    hasFrontmatter: true,
    wiki,
    wikiUnknown,
    obsidian,
    legacy,
    body: split.body,
    rawFrontmatter: raw,
    diagnostics,
    wikiConflict,
  };
}

/**
 * Update only plugin-owned `wiki` fields via YAML stringify of the mapping.
 * Preserves Obsidian user fields, legacy keys, and unknown wiki keys.
 * Refuses to write when wiki namespace is conflicted / not an object.
 */
export function applyWikiPluginPatch(
  markdown: string,
  patch: WikiPluginPatch,
): { ok: true; markdown: string } | { ok: false; reason: string; classified: ClassifiedFrontmatter } {
  const classified = classifyFrontmatter(markdown);
  if (classified.wikiConflict) {
    return {
      ok: false,
      reason: "wiki namespace conflict or invalid frontmatter; refusing to overwrite",
      classified,
    };
  }

  const nextWiki: WikiPluginProperties = { ...classified.wiki };
  if ("documentId" in patch) {
    if (patch.documentId == null || patch.documentId === "") delete nextWiki.documentId;
    else nextWiki.documentId = patch.documentId;
  }
  if ("versionCode" in patch) {
    if (patch.versionCode == null || patch.versionCode === "") delete nextWiki.versionCode;
    else nextWiki.versionCode = patch.versionCode;
  }
  if ("locale" in patch) {
    if (patch.locale == null || patch.locale === "") delete nextWiki.locale;
    else nextWiki.locale = patch.locale;
  }
  if ("publishState" in patch) {
    if (patch.publishState == null) delete nextWiki.publishState;
    else nextWiki.publishState = patch.publishState;
  }

  const data: Record<string, unknown> = { ...(classified.rawFrontmatter ?? {}) };
  for (const [key, value] of Object.entries(classified.obsidian)) {
    data[key] = value;
  }
  for (const [key, value] of Object.entries(classified.legacy)) {
    data[key] = value;
  }

  const wikiObj = toWritableWikiObject(nextWiki, classified.wikiUnknown, {
    includeLegacyPathTitle: false,
  });
  const rawWiki = isRecord(classified.rawFrontmatter?.wiki) ? classified.rawFrontmatter.wiki : {};
  // Keep existing wiki.path / wiki.title if already present; do not require them for new docs.
  if (rawWiki.path != null) wikiObj.path = rawWiki.path;
  if (rawWiki.title != null) wikiObj.title = rawWiki.title;
  data.wiki = wikiObj;

  const body = classified.body.replace(/^\r?\n/, "");
  return { ok: true, markdown: `---\n${stringify(data).trim()}\n---\n${body}` };
}
