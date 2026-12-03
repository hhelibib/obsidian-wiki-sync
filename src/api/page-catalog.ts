import type { SearchResult, TreeItem } from "./api-types";
import { WikiHttpClient, WikiHttpError } from "./http-client";

export interface PageCatalogEntry {
  pageId: string;
  path: string;
  locale: string;
  title?: string;
  folderPath?: string;
  fileName?: string;
}

export type PageCatalogIssue =
  | "limit-reached"
  | "permission-denied"
  | "not-found"
  | "unparseable"
  | "search-fallback"
  | "request-failed";

export interface PageCatalogScan {
  siteId: string;
  locale: string;
  rootPath: string;
  entries: PageCatalogEntry[];
  complete: boolean;
  issues: Array<{ issue: PageCatalogIssue; path?: string; message: string }>;
  truncated: boolean;
}

export interface PageCatalogOptions {
  /** Max Tree items requested per directory. Wiki.js tree queries currently cap at this value. */
  treeLimit?: number;
  /** Max directories to visit, as a safety bound. */
  maxDirectories?: number;
  /** Max Search results requested when Tree does not expose folder nodes. */
  searchLimit?: number;
  signal?: AbortSignal;
}

const DEFAULT_TREE_LIMIT = 1000;
const DEFAULT_MAX_DIRECTORIES = 500;
const DEFAULT_SEARCH_LIMIT = 1000;

/**
 * Enumerates Wiki.js pages under a root path using official Tree and Search
 * endpoints only. An incomplete scan is marked explicitly and must not be
 * treated as proof that missing pages were deleted.
 */
export class PageCatalogApi {
  constructor(private readonly http: WikiHttpClient) {}

  async scan(siteId: string, locale: string, rootPath = "", options: PageCatalogOptions = {}): Promise<PageCatalogScan> {
    const treeLimit = options.treeLimit ?? DEFAULT_TREE_LIMIT;
    const maxDirectories = options.maxDirectories ?? DEFAULT_MAX_DIRECTORIES;
    const searchLimit = options.searchLimit ?? DEFAULT_SEARCH_LIMIT;
    const root = normalizeWikiPath(rootPath);
    const scan: PageCatalogScan = {
      siteId,
      locale,
      rootPath: root,
      entries: [],
      complete: true,
      issues: [],
      truncated: false,
    };
    const seen = new Set<string>();
    const queue = [root];
    const visited = new Set<string>();
    let usedSearch = false;

    while (queue.length > 0) {
      if (options.signal?.aborted) {
        markIncomplete(scan, "request-failed", "扫描已取消");
        break;
      }
      if (visited.size >= maxDirectories) {
        markIncomplete(scan, "limit-reached", `已达到目录遍历上限 ${maxDirectories}`);
        break;
      }
      const parentPath = queue.shift() as string;
      if (visited.has(parentPath)) continue;
      visited.add(parentPath);

      const tree = await this.readTree(siteId, locale, parentPath, treeLimit, scan);
      if (!tree) continue;
      if (tree.items.length >= treeLimit) {
        markIncomplete(scan, "limit-reached", `目录 ${parentPath || "/"} 的 Tree 结果达到 limit=${treeLimit}，可能不完整`, parentPath);
      }

      let folderCount = 0;
      for (const item of tree.items) {
        if (item.type === "folder" || isFolderItem(item)) {
          folderCount += 1;
          const child = folderPathOf(item, parentPath);
          if (child && isSafeChildPath(root, child)) queue.push(child);
          continue;
        }
        if (item.type && item.type !== "page") continue;
        const path = pagePathOf(item, parentPath);
        if (!path || !item.id) continue;
        if (!isUnderRoot(root, path)) continue;
        const key = `${locale}:${item.id}:${path}`;
        if (seen.has(key)) continue;
        seen.add(key);
        scan.entries.push({
          pageId: item.id,
          path,
          locale,
          title: "title" in item && typeof item.title === "string" ? item.title : undefined,
          folderPath: item.folderPath,
          fileName: item.fileName,
        });
      }

      if (folderCount === 0 && tree.items.some((item) => item.type === "page" || !item.type)) {
        // Tree may only return pages in the current directory. Use Search to
        // discover deeper paths when folder nodes are absent.
        if (!usedSearch) {
          usedSearch = true;
          const found = await this.searchUnder(siteId, locale, root, searchLimit, scan);
          for (const entry of found) {
            const key = `${entry.locale}:${entry.pageId}:${entry.path}`;
            if (seen.has(key)) continue;
            seen.add(key);
            scan.entries.push(entry);
          }
        }
      }
    }

    scan.entries.sort((a, b) => a.path.localeCompare(b.path) || a.pageId.localeCompare(b.pageId));
    return scan;
  }

  private async readTree(
    siteId: string,
    locale: string,
    parentPath: string,
    limit: number,
    scan: PageCatalogScan,
  ): Promise<{ items: Array<TreeItem & { title?: string }> } | null> {
    const query = new URLSearchParams({
      locale,
      depth: "1",
      limit: String(limit),
    });
    if (parentPath) query.set("parentPath", parentPath);
    try {
      const items = await this.http.request<unknown>("GET", `/_api/sites/${siteId}/tree?${query.toString()}`);
      if (!Array.isArray(items)) {
        markIncomplete(scan, "unparseable", `目录 ${parentPath || "/"} 的 Tree 响应无法解析`, parentPath);
        return null;
      }
      return { items: items as Array<TreeItem & { title?: string }> };
    } catch (error) {
      if (error instanceof WikiHttpError && (error.status === 401 || error.status === 403)) {
        markIncomplete(scan, "permission-denied", `没有权限读取目录 ${parentPath || "/"}`, parentPath);
        return null;
      }
      if (error instanceof WikiHttpError && error.status === 404) {
        markIncomplete(scan, "not-found", `目录 ${parentPath || "/"} 不存在`, parentPath);
        return null;
      }
      markIncomplete(scan, "request-failed", error instanceof Error ? error.message : String(error), parentPath);
      return null;
    }
  }

  private async searchUnder(
    siteId: string,
    locale: string,
    rootPath: string,
    limit: number,
    scan: PageCatalogScan,
  ): Promise<PageCatalogEntry[]> {
    const query = new URLSearchParams({
      path: rootPath || "/",
      locales: locale,
      limit: String(limit),
      orderBy: "path",
      orderByDirection: "asc",
    });
    try {
      const data = await this.http.request<SearchResult>("GET", `/_api/sites/${siteId}/pages/search?${query.toString()}`);
      const results = Array.isArray(data?.results) ? data.results : [];
      if (results.length >= limit) {
        markIncomplete(scan, "limit-reached", `Search 结果达到 limit=${limit}，可能不完整`, rootPath);
      }
      scan.issues.push({ issue: "search-fallback", path: rootPath, message: "Tree 未提供文件夹节点，已使用 Search 按路径前缀补齐" });
      const entries: PageCatalogEntry[] = [];
      for (const item of results) {
        if (!item.id || !item.path || item.locale !== locale || !isUnderRoot(rootPath, item.path)) continue;
        entries.push({
          pageId: item.id,
          path: item.path,
          locale: item.locale ?? locale,
          title: "title" in item && typeof (item as { title?: string }).title === "string" ? (item as { title?: string }).title : undefined,
        });
      }
      return entries;
    } catch (error) {
      if (error instanceof WikiHttpError && (error.status === 401 || error.status === 403)) {
        markIncomplete(scan, "permission-denied", "没有权限执行页面搜索", rootPath);
      } else {
        markIncomplete(scan, "request-failed", error instanceof Error ? error.message : String(error), rootPath);
      }
      return [];
    }
  }
}

export function canInferRemoteDeletion(scan: PageCatalogScan): boolean {
  return scan.complete && !scan.truncated && scan.issues.every((item) => item.issue === "search-fallback");
}

function markIncomplete(scan: PageCatalogScan, issue: PageCatalogIssue, message: string, path?: string): void {
  scan.complete = false;
  if (issue === "limit-reached") scan.truncated = true;
  scan.issues.push({ issue, path, message });
}

function normalizeWikiPath(path: string): string {
  return path.replace(/\\/g, "/").replace(/^\/+/, "").replace(/\/+$/, "");
}

function isFolderItem(item: TreeItem): boolean {
  const type = item.type?.toLowerCase();
  return type === "folder" || type === "directory" || (!item.id && Boolean(item.folderPath && !item.fileName));
}

function folderPathOf(item: TreeItem, parentPath: string): string {
  if (item.folderPath && item.fileName && item.type !== "page") {
    return normalizeWikiPath([item.folderPath, item.fileName].filter(Boolean).join("/"));
  }
  if (item.folderPath && item.type !== "page" && !item.fileName) return normalizeWikiPath(item.folderPath);
  const anyItem = item as TreeItem & { path?: string; name?: string };
  if (typeof anyItem.path === "string" && anyItem.path) return normalizeWikiPath(anyItem.path);
  if (typeof anyItem.name === "string" && anyItem.name) {
    return normalizeWikiPath([parentPath, anyItem.name].filter(Boolean).join("/"));
  }
  return "";
}

function pagePathOf(item: TreeItem, parentPath: string): string {
  const composed = [item.folderPath, item.fileName].filter(Boolean).join("/");
  if (composed) return normalizeWikiPath(composed);
  const anyItem = item as TreeItem & { path?: string };
  if (typeof anyItem.path === "string" && anyItem.path) return normalizeWikiPath(anyItem.path);
  if (item.fileName) return normalizeWikiPath([parentPath, item.fileName].filter(Boolean).join("/"));
  return "";
}

function isSafeChildPath(root: string, child: string): boolean {
  if (!child || child === "." || child === ".." || child.split("/").includes("..")) return false;
  return isUnderRoot(root, child) && child !== root;
}

function isUnderRoot(root: string, path: string): boolean {
  const normalized = normalizeWikiPath(path);
  if (!root) return Boolean(normalized);
  return normalized === root || normalized.startsWith(`${root}/`);
}
