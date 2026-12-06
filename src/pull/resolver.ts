import type { LocaleLayout } from "../types/pull";

const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
const UNSAFE_CHARS = /[<>:"|?*\\]/g;
/** Locale codes used in paths: letters, digits, and hyphenated subtags only. */
const LOCALE_CODE = /^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/;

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
  const locale = sanitizeLocale(input.locale);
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
  const withLocale = applyLocaleLayout(localRoot, relativePath, locale, input.localeLayout);
  assertUnderLocalRoot(localRoot, withLocale);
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
  if (trimmed.includes("/") || trimmed.includes("\\")) {
    throw new UnsafePullPathError("路径段包含路径分隔符，已拒绝");
  }
  let value = trimmed.replace(UNSAFE_CHARS, "_").replace(/[. ]+$/g, "_");
  if (!value) value = "_";
  if (WINDOWS_RESERVED.test(value)) value = `${value}_`;
  return value;
}

export function sanitizeLocale(locale: string): string {
  const code = locale.trim();
  if (!code) throw new UnsafePullPathError("Locale 不能为空");
  if (code.includes("/") || code.includes("\\") || code.includes("..") || code === "." || code === "..") {
    throw new UnsafePullPathError(`Locale 含有非法路径字符：${locale}`);
  }
  if (!LOCALE_CODE.test(code)) {
    throw new UnsafePullPathError(`Locale 不符合白名单（仅字母、数字和连字符）：${locale}`);
  }
  return code;
}

/** Collision key for final local paths: NFC + case-fold, Windows-safe. */
export function normalizeLocalPathKey(path: string): string {
  return path.replace(/\\/g, "/").normalize("NFC").toLowerCase();
}

function applyLocaleLayout(localRoot: string, relativePath: string, locale: string, layout: LocaleLayout): string {
  if (layout === "folder") return `${localRoot}/${locale}/${relativePath}`;
  if (layout === "suffix") return `${localRoot}/${relativePath}.${locale}`;
  return `${localRoot}/${relativePath}`;
}

function assertUnderLocalRoot(localRoot: string, candidateWithoutExt: string): void {
  const root = normalizeDir(localRoot);
  const path = normalizeDir(candidateWithoutExt);
  for (const segment of path.split("/")) {
    if (!segment || segment === "." || segment === "..") {
      throw new UnsafePullPathError("规范化后的本地路径包含越界段");
    }
  }
  if (path !== root && !path.startsWith(`${root}/`)) {
    throw new UnsafePullPathError("规范化后的本地路径已越出指定的本地根目录");
  }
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
