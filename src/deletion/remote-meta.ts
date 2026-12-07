import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { normalizeVersionCode } from "../documents/version-code";

/** Parse machine-readable version metadata from remote markdown content. */
export function extractRemoteVersionCode(content: string | null | undefined): string | null {
  if (!content) return null;
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(content);
  if (!match) {
    const marker = /<!--\s*wiki-sync:versionCode=([^\s>]+)\s*-->/.exec(content);
    return marker ? normalizeVersionCode(marker[1]) : null;
  }
  try {
    const data = parseYaml(match[1]);
    if (!data || typeof data !== "object") return null;
    const wiki = (data as Record<string, unknown>).wiki;
    if (wiki && typeof wiki === "object") {
      const nested = (wiki as Record<string, unknown>).versionCode ?? (wiki as Record<string, unknown>).version;
      const normalized = normalizeVersionCode(
        typeof nested === "string" || typeof nested === "number" ? String(nested) : null,
      );
      if (normalized) return normalized;
    }
    const top = (data as Record<string, unknown>).versionCode;
    return normalizeVersionCode(typeof top === "string" || typeof top === "number" ? String(top) : null);
  } catch {
    return null;
  }
}

/**
 * Ensure pushed markdown carries versionCode in frontmatter for other devices.
 * Does not invent ids; only writes provided fields.
 */
export function embedVersionMetadata(
  markdown: string,
  meta: { documentId?: string; versionCode?: string; pageKey?: string; locale?: string },
): string {
  if (!meta.versionCode && !meta.documentId && !meta.pageKey) return markdown;
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(markdown);
  let data: Record<string, unknown> = {};
  let body = markdown;
  if (match) {
    try {
      const parsed = parseYaml(match[1]);
      if (parsed && typeof parsed === "object") data = { ...(parsed as Record<string, unknown>) };
    } catch {
      data = {};
    }
    body = markdown.slice(match[0].length);
  }
  const wiki = isRecord(data.wiki) ? { ...data.wiki } : {};
  if (meta.documentId) wiki.documentId = meta.documentId;
  if (meta.versionCode) {
    wiki.versionCode = meta.versionCode;
    if (wiki.version == null) wiki.version = meta.versionCode;
  }
  if (meta.pageKey) wiki.pageKey = meta.pageKey;
  if (meta.locale) wiki.locale = meta.locale;
  data.wiki = wiki;
  const fm = stringifyYaml(data).trimEnd();
  return `---\n${fm}\n---\n${body.replace(/^\r?\n/, "")}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
