import type { MutationResult, PageWrite, SearchResult, TreeItem, WikiPage } from "./api-types";
import { WikiHttpClient, WikiHttpError } from "./http-client";

export class PagesApi {
  constructor(private readonly http: WikiHttpClient) {}

  async getPage(siteId: string, pageId: string, options?: { locale?: string; path?: string }): Promise<WikiPage> {
    const query = new URLSearchParams({ withContent: "true" });
    if (options?.locale) query.set("locale", options.locale);
    if (options?.path) query.set("path", options.path);
    const data = await this.http.request<WikiPage>("GET", `/_api/sites/${siteId}/pages/${pageId}?${query.toString()}`);
    if (!data?.id) throw new Error("页面响应里没有 id");
    return data;
  }

  async createPage(siteId: string, page: PageWrite): Promise<WikiPage> {
    const data = await this.http.request<MutationResult>("POST", `/_api/sites/${siteId}/pages`, JSON.stringify(page), {
      "Content-Type": "application/json",
    });
    if (!data.page?.id) throw new Error(data.message || "创建页面没有返回 page.id");
    return data.page;
  }

  async updatePage(siteId: string, pageId: string, page: PageWrite): Promise<WikiPage> {
    const data = await this.http.request<MutationResult>(
      "PATCH",
      `/_api/sites/${siteId}/pages/${pageId}`,
      JSON.stringify(page),
      { "Content-Type": "application/json" },
    );
    if (!data.page?.id) throw new Error(data.message || "更新页面没有返回 page.id");
    return data.page;
  }

  async queueRender(siteId: string, pageId: string): Promise<void> {
    await this.http.request("POST", `/_api/sites/${siteId}/pages/${pageId}/render`);
  }

  /** Wiki.js 3.x: DELETE returns 204. Requires delete:pages. */
  async deletePage(siteId: string, pageId: string): Promise<void> {
    await this.http.request("DELETE", `/_api/sites/${siteId}/pages/${pageId}`);
  }

  async findPage(siteId: string, wikiPath: string, locale: string): Promise<WikiPage | null> {
    const fromTree = await this.findPageInTree(siteId, wikiPath, locale);
    if (fromTree) return fromTree;
    return this.findPageBySearch(siteId, wikiPath, locale);
  }

  private async findPageInTree(siteId: string, wikiPath: string, locale: string): Promise<WikiPage | null> {
    const slash = wikiPath.lastIndexOf("/");
    const parent = slash === -1 ? "" : wikiPath.slice(0, slash);
    const query = new URLSearchParams({
      locale,
      types: "page",
      depth: "1",
      limit: "1000",
    });
    if (parent) query.set("parentPath", parent);

    let items: TreeItem[];
    try {
      items = await this.http.request<TreeItem[]>("GET", `/_api/sites/${siteId}/tree?${query.toString()}`);
    } catch (error) {
      if (error instanceof WikiHttpError && (error.status === 404 || error.status === 400)) return null;
      throw error;
    }
    if (!Array.isArray(items)) return null;

    const composedOf = (item: TreeItem) => [item.folderPath, item.fileName].filter(Boolean).join("/");
    const candidates = items.filter((item) => item.type === "page" && item.id);
    // Exact match wins; Wiki.js 3.6.0 treats paths that differ only by case as the same
    // path (creating the other case returns 409 pageDuplicatePath), so fall back to a
    // case-insensitive match and report the path as stored on the instance.
    const match =
      candidates.find((item) => composedOf(item) === wikiPath) ??
      candidates.find((item) => composedOf(item).toLowerCase() === wikiPath.toLowerCase());
    return match?.id ? { id: match.id, path: composedOf(match) || wikiPath } : null;
  }

  private async findPageBySearch(siteId: string, wikiPath: string, locale: string): Promise<WikiPage | null> {
    const query = new URLSearchParams({
      path: wikiPath,
      locales: locale,
      limit: "20",
      orderBy: "path",
      orderByDirection: "asc",
    });
    const data = await this.http.request<SearchResult>("GET", `/_api/sites/${siteId}/pages/search?${query.toString()}`);
    const sameLocale = (data.results ?? []).filter((item) => item.locale === locale && item.id && typeof item.path === "string");
    // Search itself is case-sensitive on Wiki.js 3.6.0, so this fallback only helps when the
    // server did return a case variant.
    const hit =
      sameLocale.find((item) => item.path === wikiPath) ??
      sameLocale.find((item) => (item.path ?? "").toLowerCase() === wikiPath.toLowerCase());
    return hit?.id ? { id: hit.id, path: hit.path ?? wikiPath } : null;
  }
}
