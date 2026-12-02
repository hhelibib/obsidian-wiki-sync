import { migrateLegacyFrontmatter } from "../types/identity";
import type { PageOwnership } from "../types/collaboration";

export function ownershipFromFrontmatter(frontmatter: Record<string, unknown> | null | undefined): PageOwnership {
  const meta = migrateLegacyFrontmatter(frontmatter);
  const ownership: PageOwnership = {};
  if (meta.owner) ownership.pageOwner = meta.owner;
  if (meta.languageOwner) ownership.languageOwner = meta.languageOwner;
  if (meta.localeOwners && Object.keys(meta.localeOwners).length > 0) ownership.localeOwners = { ...meta.localeOwners };
  return ownership;
}

export function resolveOwnership(
  ownership: PageOwnership | undefined,
  locale?: string,
  fallback?: PageOwnership,
): { pageOwner?: string; languageOwner?: string } {
  const pageOwner = firstText(ownership?.pageOwner, fallback?.pageOwner);
  const languageOwner = firstText(
    ownership?.languageOwner,
    locale ? ownership?.localeOwners?.[locale] : undefined,
    locale ? fallback?.localeOwners?.[locale] : undefined,
    fallback?.languageOwner,
  );
  const result: { pageOwner?: string; languageOwner?: string } = {};
  if (pageOwner) result.pageOwner = pageOwner;
  if (languageOwner) result.languageOwner = languageOwner;
  return result;
}

function firstText(...values: Array<string | undefined>): string | undefined {
  for (const value of values) {
    const trimmed = value?.trim();
    if (trimmed) return trimmed;
  }
  return undefined;
}
