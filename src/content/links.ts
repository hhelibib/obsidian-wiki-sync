import { migrateLegacyFrontmatter } from "../types";
import { normalizeWikiPath, pageHref } from "./paths";
import type { LinkResolution } from "./markdown";

export function pageLinkFromFrontmatter(
  frontmatter: Record<string, unknown> | undefined,
  destPath: string,
  destBasename: string,
  fallbackLocale: string,
  heading?: string,
): LinkResolution {
  const meta = migrateLegacyFrontmatter(frontmatter);
  const path = normalizeWikiPath(meta.path ?? "");
  if (!path) {
    return { warning: `${destPath} 没有 wikiPath 或 wiki.path，内部链接保持原样` };
  }
  const locale = meta.locale || fallbackLocale;
  return {
    href: pageHref(locale, path, heading),
    label: meta.title || destBasename,
    asPageLink: true,
    media: "page",
  };
}
