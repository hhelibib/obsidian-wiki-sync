/**
 * Path normalization for mapping v2 (ISSUE-090-011).
 * Does NOT change case; does NOT URL-encode (API layer only).
 * `.md` exists only on local file paths.
 */

export class PathNormalizeError extends Error {
  readonly code = "invalid-path" as const;
  constructor(message: string) {
    super(message);
    this.name = "PathNormalizeError";
  }
}

/** Vault-relative local path: `/` separators, no `.` segments, reject `..`. */
export function normalizeLocalPath(path: string): string {
  if (typeof path !== "string") throw new PathNormalizeError("local path must be a string");
  const trimmed = path.trim();
  if (!trimmed) throw new PathNormalizeError("local path is empty");
  const unified = trimmed.replace(/\\/g, "/");
  const segments = collapseSegments(unified.split("/"), { allowAbsolute: false });
  return segments.join("/");
}

/** Wiki.js page path: leading `/`, no trailing `/` (except root `/`), no `.md`. */
export function normalizeRemotePath(path: string): string {
  if (typeof path !== "string") throw new PathNormalizeError("remote path must be a string");
  const trimmed = path.trim();
  if (!trimmed) throw new PathNormalizeError("remote path is empty");
  let unified = trimmed.replace(/\\/g, "/");
  if (unified.toLowerCase().endsWith(".md")) {
    unified = unified.slice(0, -3);
  }
  const segments = collapseSegments(unified.split("/"), { allowAbsolute: true });
  if (segments.length === 0) return "/";
  return `/${segments.join("/")}`;
}

/** Relative markdown path under a local root → remote page path segment (no leading `/`, no `.md`). */
export function toRemotePagePath(relativeMarkdownPath: string): string {
  const local = normalizeLocalPath(relativeMarkdownPath);
  const withoutMd = local.toLowerCase().endsWith(".md") ? local.slice(0, -3) : local;
  if (!withoutMd) throw new PathNormalizeError("remote page path is empty after removing .md");
  // Re-normalize without inventing a leading slash; keep case of remaining segments.
  const segments = collapseSegments(withoutMd.split("/"), { allowAbsolute: false });
  return segments.join("/");
}

/** Relative remote path → local markdown path (adds `.md` if missing). */
export function toLocalMarkdownPath(relativeRemotePath: string): string {
  if (typeof relativeRemotePath !== "string") throw new PathNormalizeError("relative remote path must be a string");
  const trimmed = relativeRemotePath.trim().replace(/\\/g, "/").replace(/^\/+/, "");
  if (!trimmed || trimmed === ".") throw new PathNormalizeError("relative remote path is empty");
  const segments = collapseSegments(trimmed.split("/"), { allowAbsolute: false });
  let joined = segments.join("/");
  if (!joined.toLowerCase().endsWith(".md")) joined = `${joined}.md`;
  return joined;
}

function collapseSegments(parts: string[], options: { allowAbsolute: boolean }): string[] {
  const out: string[] = [];
  for (const raw of parts) {
    if (raw === "" || raw === ".") continue;
    if (raw === "..") {
      throw new PathNormalizeError("path escapes vault/root via ..");
    }
    out.push(raw);
  }
  return out;
}
