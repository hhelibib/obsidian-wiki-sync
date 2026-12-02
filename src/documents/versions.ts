import { normalizeWikiPath } from "../content/paths";
import type { DocumentManifest, DocumentVersion, VersionLocaleState, VersionPage } from "../types/documents";
import { applyWikiFrontmatter, readWikiMetaFromMarkdown } from "./frontmatter-rewrite";
import { cloneManifest, findVersion } from "./manifest";
import { buildSharedPageKey, sharedPageKey } from "./translations";

export interface VersionCreateInput {
  versionId: string;
  localRoot?: string;
  remoteRoot?: string;
  locales?: string[];
  at?: number;
}

export interface SourceFile {
  localPath: string;
  markdown: string;
}

export interface VersionCopyFilePlan {
  fromPath: string;
  toPath: string;
  nextMarkdown: string;
  previousPageKey: string;
  nextPageKey: string;
  previousRemotePath: string;
  nextRemotePath: string;
  locale: string;
}

export interface VersionCopyPlan {
  documentId: string;
  sourceVersion: string;
  targetVersion: string;
  files: VersionCopyFilePlan[];
  sourcePaths: string[];
  nextManifest: DocumentManifest;
}

/** Create an empty technical version. Does not copy pages or change defaultVersion. */
export function createDocumentVersion(manifest: DocumentManifest, input: VersionCreateInput): DocumentManifest {
  const versionId = input.versionId.trim();
  if (!versionId) throw new Error("版本号不能为空");
  if (manifest.versions.some((version) => version.id === versionId)) {
    throw new Error(`文档 ${manifest.documentId} 已有版本 ${versionId}`);
  }
  const locales = unique(input.locales ?? manifest.locales);
  const next = cloneManifest(manifest);
  next.versions.push(emptyVersion(versionId, {
    localRoot: input.localRoot,
    remoteRoot: input.remoteRoot,
    locales,
    at: input.at ?? Date.now(),
  }));
  if (locales.length > 0) next.locales = unique([...next.locales, ...locales]);
  return next;
}

/**
 * Plan a version copy. The new version gets its own paths and pageKeys.
 * Source files are never listed as write targets, so Kotlin 2.3 cannot mutate 2.2.
 */
export function planVersionCopy(
  manifest: DocumentManifest,
  input: {
    sourceVersion: string;
    targetVersion: string;
    files: SourceFile[];
    localRoot?: string;
    remoteRoot?: string;
    at?: number;
  },
): VersionCopyPlan {
  const source = findVersion(manifest, input.sourceVersion);
  const targetId = input.targetVersion.trim();
  if (!targetId) throw new Error("目标版本号不能为空");
  if (targetId === source.id) throw new Error("目标版本不能与源版本相同");

  let next = cloneManifest(manifest);
  if (!next.versions.some((version) => version.id === targetId)) {
    next = createDocumentVersion(next, {
      versionId: targetId,
      localRoot: input.localRoot ?? rewritePath(source.localRoot ?? "", source.id, targetId),
      remoteRoot: input.remoteRoot ?? rewritePath(source.remoteRoot ?? "", source.id, targetId),
      locales: Object.keys(source.locales),
      at: input.at,
    });
    findVersion(next, targetId).copiedFrom = source.id;
  } else if (findVersion(next, targetId).pages.length > 0) {
    throw new Error(`版本 ${targetId} 已有页面，拒绝覆盖`);
  } else {
    findVersion(next, targetId).copiedFrom = source.id;
  }

  const target = findVersion(next, targetId);
  const files: VersionCopyFilePlan[] = [];
  const sourcePaths: string[] = [];

  for (const file of input.files) {
    const fromPath = normalizeLocal(file.localPath);
    const locale = localeForFile(source, fromPath, readWikiMetaFromMarkdown(file.markdown).locale);
    if (!locale) continue;
    sourcePaths.push(fromPath);
    const meta = readWikiMetaFromMarkdown(file.markdown);
    const previousRemotePath = normalizeWikiPath(meta.path ?? "") || fallbackRemotePath(source, fromPath, locale);
    const nextRemotePath = rewritePath(
      previousRemotePath,
      source.id,
      targetId,
      target.remoteRoot ?? rewritePath(source.remoteRoot ?? "", source.id, targetId),
    );
    const toPath = rewritePath(fromPath, source.id, targetId, localeRoot(target, locale, source, fromPath, targetId));
    const previousPageKey = meta.pageKey?.trim()
      ? sharedPageKey({
          documentId: meta.documentId ?? manifest.documentId,
          version: meta.version ?? source.id,
          locale,
          pageKey: meta.pageKey,
        })
      : buildSharedPageKey(manifest.documentId, source.id, pageSlug(source, fromPath, locale, previousRemotePath));
    const nextPageKey = retargetPageKey(previousPageKey, source.id, targetId, manifest.documentId, pageSlug(source, fromPath, locale, previousRemotePath));
    const nextMarkdown = applyWikiFrontmatter(file.markdown, {
      path: nextRemotePath,
      locale,
      documentId: meta.documentId ?? manifest.documentId,
      version: targetId,
      pageKey: nextPageKey,
    });
    files.push({
      fromPath,
      toPath,
      nextMarkdown,
      previousPageKey,
      nextPageKey,
      previousRemotePath,
      nextRemotePath,
      locale,
    });
  }

  if (files.some((file) => sourcePaths.includes(file.toPath))) {
    throw new Error("版本复制会覆盖源版本文件，已中止");
  }
  const destinations = files.map((file) => file.toPath);
  if (new Set(destinations).size !== destinations.length) {
    throw new Error("版本复制后出现重复的目标路径");
  }

  target.pages = mergeCopiedPages(files);
  for (const locale of unique(files.map((file) => file.locale))) {
    const state = target.locales[locale] ?? emptyLocale(locale);
    state.publishStatus = "unpublished";
    delete state.publishedAt;
    delete state.lastError;
    state.stale = false;
    delete state.staleSince;
    const sourceState = source.locales[locale];
    state.localRoot = rewritePath(sourceState?.localRoot ?? localeRootHint(source, locale, files, locale), source.id, targetId);
    target.locales[locale] = state;
  }

  return {
    documentId: manifest.documentId,
    sourceVersion: source.id,
    targetVersion: targetId,
    files,
    sourcePaths,
    nextManifest: next,
  };
}

export function assertCopyDoesNotMutateSource(plan: VersionCopyPlan): void {
  const writes = new Set(plan.files.map((file) => file.toPath));
  for (const sourcePath of plan.sourcePaths) {
    if (writes.has(sourcePath)) {
      throw new Error(`版本复制会写入源文件 ${sourcePath}`);
    }
  }
  for (const file of plan.files) {
    if (file.nextPageKey === file.previousPageKey) {
      throw new Error(`新版本仍复用了旧 pageKey ${file.previousPageKey}`);
    }
    if (file.nextRemotePath === file.previousRemotePath) {
      throw new Error(`新版本仍复用了旧 Wiki 路径 ${file.previousRemotePath}`);
    }
    if (file.toPath === file.fromPath) {
      throw new Error(`新版本仍复用了旧本地路径 ${file.fromPath}`);
    }
  }
}

export function rewritePath(path: string, fromVersion: string, toVersion: string, fallbackPrefix?: string): string {
  const normalized = normalizeLocal(path);
  if (!normalized) {
    return normalizeLocal([fallbackPrefix, toVersion].filter(Boolean).join("/"));
  }
  const from = fromVersion.trim();
  const to = toVersion.trim();
  const parts = normalized.split("/").filter(Boolean);
  const index = parts.findIndex((part) => part === from);
  if (index !== -1) {
    parts[index] = to;
    return parts.join("/");
  }
  if (fallbackPrefix) {
    const prefix = normalizeLocal(fallbackPrefix);
    if (prefix && (normalized === prefix || normalized.startsWith(`${prefix}/`))) {
      const rest = normalized.slice(prefix.length).replace(/^\/+/, "");
      return [prefix, rest].filter(Boolean).join("/");
    }
  }
  const last = parts.pop() ?? "";
  const hasExt = /\.[A-Za-z0-9]+$/.test(last);
  if (hasExt) return [...parts, to, last].filter(Boolean).join("/");
  return [...parts, last, to].filter(Boolean).join("/");
}

function mergeCopiedPages(files: VersionCopyFilePlan[]): VersionPage[] {
  const pages = new Map<string, VersionPage>();
  for (const file of files) {
    const page = pages.get(file.nextPageKey) ?? { pageKey: file.nextPageKey, locales: {} };
    page.locales[file.locale] = {
      locale: file.locale,
      localPath: file.toPath,
      remotePath: file.nextRemotePath,
      stale: false,
    };
    pages.set(file.nextPageKey, page);
  }
  return [...pages.values()];
}

function emptyVersion(id: string, input: { localRoot?: string; remoteRoot?: string; locales: string[]; at: number }): DocumentVersion {
  const locales: Record<string, VersionLocaleState> = {};
  for (const locale of input.locales) {
    locales[locale] = emptyLocale(locale, input.localRoot ? `${normalizeLocal(input.localRoot)}/${locale}` : undefined);
  }
  const version: DocumentVersion = {
    id,
    status: "draft",
    createdAt: input.at,
    locales,
    pages: [],
  };
  if (input.localRoot?.trim()) version.localRoot = normalizeLocal(input.localRoot);
  if (input.remoteRoot?.trim()) version.remoteRoot = normalizeLocal(input.remoteRoot);
  return version;
}

function emptyLocale(locale: string, localRoot?: string): VersionLocaleState {
  const state: VersionLocaleState = { locale, stale: false, publishStatus: "unpublished" };
  if (localRoot) state.localRoot = normalizeLocal(localRoot);
  return state;
}

function localeForFile(version: DocumentVersion, localPath: string, frontmatterLocale?: string): string | undefined {
  if (frontmatterLocale?.trim()) {
    return frontmatterLocale.trim();
  }
  for (const [locale, state] of Object.entries(version.locales)) {
    if (state.localRoot && pathUnder(state.localRoot, localPath)) return locale;
  }
  if (version.localRoot && pathUnder(version.localRoot, localPath)) {
    const rest = localPath.slice(version.localRoot.length).replace(/^\/+/, "");
    const first = rest.split("/")[0];
    if (first && version.locales[first]) return first;
  }
  const locales = Object.keys(version.locales);
  return locales.length === 1 ? locales[0] : undefined;
}

function localeRoot(target: DocumentVersion, locale: string, source: DocumentVersion, fromPath: string, targetId: string): string | undefined {
  if (target.locales[locale]?.localRoot) return target.locales[locale].localRoot;
  const sourceRoot = source.locales[locale]?.localRoot;
  if (sourceRoot) return rewritePath(sourceRoot, source.id, targetId);
  if (target.localRoot) return `${target.localRoot}/${locale}`;
  if (source.localRoot) return `${rewritePath(source.localRoot, source.id, targetId)}/${locale}`;
  return rewritePath(parentDir(fromPath), source.id, targetId);
}

function localeRootHint(source: DocumentVersion, locale: string, files: VersionCopyFilePlan[], code: string): string {
  return source.locales[locale]?.localRoot ?? parentDir(files.find((file) => file.locale === code)?.fromPath ?? "") ?? "";
}

function fallbackRemotePath(version: DocumentVersion, localPath: string, locale: string): string {
  const root = version.locales[locale]?.localRoot ?? version.localRoot ?? "";
  const stem = (pathUnder(root, localPath) ? localPath.slice(root.length) : localPath)
    .replace(/^\/+/, "")
    .replace(/\.(md|markdown)$/i, "");
  const prefix = version.remoteRoot ?? "";
  return normalizeWikiPath([prefix, stem].filter(Boolean).join("/"));
}

function pageSlug(version: DocumentVersion, localPath: string, locale: string, remotePath: string): string {
  const root = version.locales[locale]?.localRoot ?? version.localRoot ?? "";
  if (root && pathUnder(root, localPath)) {
    return localPath.slice(root.length).replace(/^\/+/, "").replace(/\.(md|markdown)$/i, "");
  }
  const remoteRoot = version.remoteRoot ?? "";
  if (remoteRoot && (remotePath === remoteRoot || remotePath.startsWith(`${remoteRoot}/`))) {
    return remotePath.slice(remoteRoot.length).replace(/^\/+/, "");
  }
  const parts = remotePath.split("/").filter(Boolean);
  return parts[parts.length - 1] ?? remotePath;
}

function retargetPageKey(previous: string, fromVersion: string, toVersion: string, documentId: string, slug: string): string {
  if (previous.includes(`/${fromVersion}/`) || previous.endsWith(`/${fromVersion}`) || previous.startsWith(`${fromVersion}/`)) {
    return previous.split("/").map((part) => (part === fromVersion ? toVersion : part)).join("/");
  }
  return buildSharedPageKey(documentId, toVersion, slug);
}

function pathUnder(root: string, localPath: string): boolean {
  const prefix = normalizeLocal(root);
  const path = normalizeLocal(localPath);
  return Boolean(prefix) && (path === prefix || path.startsWith(`${prefix}/`));
}

function parentDir(path: string): string {
  const normalized = normalizeLocal(path);
  const slash = normalized.lastIndexOf("/");
  return slash === -1 ? "" : normalized.slice(0, slash);
}

function normalizeLocal(path: string): string {
  return path.replace(/\\/g, "/").replace(/^\/+/, "");
}

function unique(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}
