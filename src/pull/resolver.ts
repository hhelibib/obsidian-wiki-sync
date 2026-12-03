import type { LocaleLayout } from "../types/pull";

const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
const UNSAFE_CHARS = /[<>:"|?*\\]/g;

export class UnsafePullPathError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnsafePullPathError";
  }
}

export interface ResolvePullPathInput {
  remotePath: string;
  remoteRoot: string;
  localRoot: string;
  locale: string;
  localeLayout: LocaleLayout;
}

export interface ResolvedPullPath {
  localPath: string;
  relativePath: string;
  sanitized: boolean;
  originalRemotePath: string;
}

/**
 * Map a Wiki.js page path onto a vault path. The local root is required and
 * must not be the vault root.
 */
export function resolvePullPath(input: ResolvePullPathInput): ResolvedPullPath {
  const localRoot = normalizeDir(input.localRoot);
  if (!localRoot) {
    throw new UnsafePullPathError("全量和文件夹拉取都必须指定本地根目录，不能写入库根目录");
  }
  if (localRoot.split("/").includes("..") || localRoot === "." || localRoot.startsWith("../")) {
    throw new UnsafePullPathError("本地根目录越界或包含非法路径段");
  }
  const remotePath = normalizeWiki(input.remotePath);
  const remoteRoot = normalizeWiki(input.remoteRoot);
  if (!remotePath) throw new UnsafePullPathError("远端路径为空");
  if (remoteRoot && remotePath !== remoteRoot && !remotePath.startsWith(`${remoteRoot}/`)) {
    throw new UnsafePullPathError(`页面 ${remotePath} 不在所选远端目录 ${remoteRoot} 下`);
  }
  const remainder = remoteRoot && remotePath === remoteRoot
    ? lastSegment(remotePath) || "index"
    : remoteRoot
      ? remotePath.slice(remoteRoot.length).replace(/^\/+/, "")
      : remotePath;
  const segments = remainder.split("/").filter(Boolean);
  if (segments.length === 0) throw new UnsafePullPathError("映射后的相对路径为空");
  let sanitized = false;
  const safe = segments.map((segment) => {
    const next = sanitizeSegment(segment);
    if (next !== segment) sanitized = true;
    return next;
  });
  const relativePath = safe.join("/");
  const withLocale = applyLocaleLayout(localRoot, relativePath, input.locale, input.localeLayout);
  return {
    localPath: `${withLocale}.md`,
    relativePath,
    sanitized,
    originalRemotePath: remotePath,
  };
}

export function sanitizeSegment(segment: string): string {
  const trimmed = segment.trim();
  if (!trimmed || trimmed === "." || trimmed === "..") {
    throw new UnsafePullPathError("路径段包含空段或 . / ..，已拒绝");
  }
  let value = trimmed.replace(UNSAFE_CHARS, "_").replace(/[. ]+$/g, "_");
  if (!value) value = "_";
  if (WINDOWS_RESERVED.test(value)) value = `${value}_`;
  return value;
}

function applyLocaleLayout(localRoot: string, relativePath: string, locale: string, layout: LocaleLayout): string {
  const code = locale.trim() || "und";
  if (layout === "folder") return `${localRoot}/${code}/${relativePath}`;
  if (layout === "suffix") return `${localRoot}/${relativePath}.${code}`;
  return `${localRoot}/${relativePath}`;
}

function normalizeWiki(path: string): string {
  return path.replace(/\\/g, "/").replace(/^\/+/, "").replace(/\/+$/, "");
}

function normalizeDir(path: string): string {
  return normalizeWiki(path);
}

function lastSegment(path: string): string {
  const parts = path.split("/").filter(Boolean);
  return parts[parts.length - 1] ?? "";
}
