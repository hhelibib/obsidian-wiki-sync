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



export interface RemoteIdentityMeta {
  documentId?: string;
  pageKey?: string;
  locale?: string;
  versionCode: string | null;
}

/**
 * Parse machine identity fields embedded in remote markdown (wiki.* frontmatter or legacy markers).
 * Used so version gates compare within the same documentId/pageKey/locale, not version strings alone.
 */
export function extractRemoteIdentityMeta(content: string | null | undefined): RemoteIdentityMeta {
  const versionCode = extractRemoteVersionCode(content);
  if (!content) return { versionCode };
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(content);
  if (!match) return { versionCode };
  try {
    const data = parseYaml(match[1]);
    if (!data || typeof data !== "object") return { versionCode };
    const root = data as Record<string, unknown>;
    const wiki = isRecord(root.wiki) ? root.wiki : {};
    const documentId = asString(wiki.documentId) ?? asString(root.documentId);
    const pageKey = asString(wiki.pageKey) ?? asString(root.pageKey);
    const locale = asString(wiki.locale) ?? asString(root.locale);
    return {
      documentId: documentId || undefined,
      pageKey: pageKey || undefined,
      locale: locale || undefined,
      versionCode,
    };
  } catch {
    return { versionCode };
  }
}

function asString(value: unknown): string | undefined {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
