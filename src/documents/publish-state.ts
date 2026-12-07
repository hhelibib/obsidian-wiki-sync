/**
 * Publish / recycle states (design 05 §7).
 * `drop` is a local recycle request; it is never sent as Wiki.js publishState.
 */

export const PLUGIN_PUBLISH_STATES = ["published", "drop", "draft", "scheduled"] as const;
export type PluginPublishState = (typeof PLUGIN_PUBLISH_STATES)[number];

export const WIKI_PUBLISH_STATES = ["draft", "published", "scheduled"] as const;
export type WikiPublishState = (typeof WIKI_PUBLISH_STATES)[number];

export interface PublishStateReadResult {
  state: PluginPublishState | null;
  conflict: boolean;
  sources: { nested?: string; legacy?: string };
  message?: string;
}

export function normalizePluginPublishState(value: unknown): PluginPublishState | null {
  if (typeof value !== "string") return null;
  const text = value.trim().toLowerCase();
  if ((PLUGIN_PUBLISH_STATES as readonly string[]).includes(text)) return text as PluginPublishState;
  return null;
}

export function toWikiPublishState(
  state: PluginPublishState | null | undefined,
  fallback: WikiPublishState = "published",
): WikiPublishState {
  if (state === "drop") return "draft";
  if (state === "draft" || state === "published" || state === "scheduled") return state;
  return fallback;
}

/**
 * Prefer nested wiki.publishState. When legacy wikiPublishState disagrees, surface a conflict
 * instead of silently picking one (design 05 §7.1).
 */
export function readPluginPublishState(
  frontmatter: Record<string, unknown> | null | undefined,
): PublishStateReadResult {
  const source = frontmatter ?? {};
  const wiki = isRecord(source.wiki) ? source.wiki : {};
  const nested = scalar(wiki.publishState) ?? scalar(wiki.status);
  const legacy = scalar(source.wikiPublishState) ?? scalar(source.wikiStatus);
  const nestedNorm = normalizePluginPublishState(nested);
  const legacyNorm = normalizePluginPublishState(legacy);
  if (nestedNorm && legacyNorm && nestedNorm !== legacyNorm) {
    return {
      state: null,
      conflict: true,
      sources: { nested: nestedNorm, legacy: legacyNorm },
      message: `wiki.publishState=${nestedNorm} 与 wikiPublishState=${legacyNorm} 冲突，请手动统一后再同步`,
    };
  }
  const state = nestedNorm ?? legacyNorm;
  if (state) {
    return {
      state,
      conflict: false,
      sources: { nested: nestedNorm ?? undefined, legacy: legacyNorm ?? undefined },
    };
  }
  if (source.wikiPublished === true) return { state: "published", conflict: false, sources: {} };
  if (source.wikiPublished === false) return { state: "draft", conflict: false, sources: {} };
  return { state: null, conflict: false, sources: {} };
}

export function isDropRequested(state: PluginPublishState | null | undefined): boolean {
  return state === "drop";
}

function scalar(value: unknown): string | undefined {
  if (typeof value === "string" && value.trim()) return value.trim();
  return undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
