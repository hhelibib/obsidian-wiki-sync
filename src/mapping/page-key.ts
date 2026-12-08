/** pageKey is derived from site + remote path + locale; not a documentId substitute. */
export function buildPageKey(siteId: string, remotePath: string, locale: string): string {
  const site = siteId.trim();
  const path = remotePath.trim() || "/";
  const loc = locale.trim();
  return `${site}:${path}:${loc}`;
}
