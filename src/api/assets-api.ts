import type { MutationResult, WikiAsset } from "./api-types";
import { DEFAULT_UPLOAD_TIMEOUT_MS, WikiHttpClient } from "./http-client";

export class AssetsApi {
  constructor(private readonly http: WikiHttpClient) {}

  async uploadAsset(
    siteId: string,
    fileName: string,
    bytes: ArrayBuffer,
    mime: string,
    folderPath: string,
    locale: string,
  ): Promise<WikiAsset> {
    const query = new URLSearchParams({ fileName, locale });
    if (folderPath) query.set("folderPath", folderPath);
    const data = await this.http.request<MutationResult>(
      "POST",
      `/_api/sites/${siteId}/assets?${query.toString()}`,
      bytes,
      { "Content-Type": mime },
      { timeoutMs: DEFAULT_UPLOAD_TIMEOUT_MS },
    );
    if (!data.asset?.id || !data.asset.fileName) {
      throw new Error(data.message || "附件上传没有返回 asset");
    }
    return data.asset;
  }
}
