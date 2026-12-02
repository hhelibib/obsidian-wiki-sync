import { parseOperator } from "../collaboration/operator";
import type { SyncOperator } from "../types/collaboration";
import type { WikiSite } from "./api-types";
import { WikiHttpClient } from "./http-client";

export class SitesApi {
  constructor(private readonly http: WikiHttpClient) {}

  async whoami(): Promise<string> {
    return (await this.whoamiProfile()).name;
  }

  async whoamiProfile(): Promise<SyncOperator> {
    const data = await this.http.request<Record<string, unknown>>("GET", "/_api/users/whoami");
    return parseOperator(data) ?? { name: "已认证" };
  }

  async getSite(siteIdOrHostname: string): Promise<WikiSite> {
    const data = await this.http.request<WikiSite>("GET", `/_api/sites/${encodeURIComponent(siteIdOrHostname)}`);
    if (!data?.id) throw new Error("站点响应里没有 id");
    return data;
  }

  async listSites(): Promise<WikiSite[]> {
    const data = await this.http.request<unknown>("GET", "/_api/sites");
    if (!Array.isArray(data)) throw new Error("站点列表格式无法识别");
    return data.filter(isWikiSite).sort((a, b) => siteLabel(a).localeCompare(siteLabel(b), "zh"));
  }
}

export function isWikiSite(value: unknown): value is WikiSite {
  return typeof value === "object" && value !== null && typeof (value as WikiSite).id === "string" && (value as WikiSite).id.trim() !== "";
}

export function siteLabel(site: WikiSite): string {
  const title = site.title?.trim();
  const hostname = site.hostname?.trim();
  const name = title && hostname && title !== hostname ? `${title}（${hostname}）` : title || hostname || site.id;
  return site.isEnabled === false ? `${name}（已停用）` : name;
}

function stringField(data: Record<string, unknown>, key: string): string | undefined {
  const value = data[key];
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}
