import { AssetsApi } from "./assets-api";
import type { SyncOperator } from "../types/collaboration";
import type { PageWrite, WikiAsset, WikiPage, WikiSite } from "./api-types";
import { WikiHttpClient, type WikiHttpTransport } from "./http-client";
import { obsidianTransport } from "./obsidian-transport";
import { PagesApi } from "./pages-api";
import { SitesApi } from "./sites-api";

export { WikiHttpError, explainWikiError, isSystemApiKey } from "./http-client";
export { siteLabel } from "./sites-api";
export type { PageWrite, WikiAsset, WikiPage, WikiSite, WikiSiteLocales } from "./api-types";

/** Facade over the REST helpers. Call sites keep using this class. */
export class WikiJsClient {
  readonly http: WikiHttpClient;
  readonly sites: SitesApi;
  readonly pages: PagesApi;
  readonly assets: AssetsApi;

  constructor(baseUrl: string, apiToken: string, transport: WikiHttpTransport = obsidianTransport) {
    this.http = new WikiHttpClient(baseUrl, apiToken, transport);
    this.sites = new SitesApi(this.http);
    this.pages = new PagesApi(this.http);
    this.assets = new AssetsApi(this.http);
  }

  whoami(): Promise<string> {
    return this.sites.whoami();
  }

  whoamiProfile(): Promise<SyncOperator> {
    return this.sites.whoamiProfile();
  }

  getSite(siteIdOrHostname: string): Promise<WikiSite> {
    return this.sites.getSite(siteIdOrHostname);
  }

  listSites(): Promise<WikiSite[]> {
    return this.sites.listSites();
  }

  getPage(siteId: string, pageId: string, options?: { locale?: string; path?: string }): Promise<WikiPage> {
    return this.pages.getPage(siteId, pageId, options);
  }

  createPage(siteId: string, page: PageWrite): Promise<WikiPage> {
    return this.pages.createPage(siteId, page);
  }

  updatePage(siteId: string, pageId: string, page: PageWrite): Promise<WikiPage> {
    return this.pages.updatePage(siteId, pageId, page);
  }

  queueRender(siteId: string, pageId: string): Promise<void> {
    return this.pages.queueRender(siteId, pageId);
  }

  findPage(siteId: string, wikiPath: string, locale: string): Promise<WikiPage | null> {
    return this.pages.findPage(siteId, wikiPath, locale);
  }

  deletePage(siteId: string, pageId: string): Promise<void> {
    return this.pages.deletePage(siteId, pageId);
  }

  uploadAsset(
    siteId: string,
    fileName: string,
    bytes: ArrayBuffer,
    mime: string,
    folderPath: string,
    locale: string,
  ): Promise<WikiAsset> {
    return this.assets.uploadAsset(siteId, fileName, bytes, mime, folderPath, locale);
  }
}
