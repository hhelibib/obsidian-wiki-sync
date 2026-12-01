import { describe, expect, it } from "vitest";
import { AssetsApi } from "../../src/api/assets-api";
import { WikiHttpClient } from "../../src/api/http-client";
import { mockTransport } from "../helpers/mock-transport";

const TOKEN = "test-token-placeholder";
const SITE = "00000000-0000-4000-8000-000000000000";

describe("assets api", () => {
  it("uploads bytes with the folder query and returns the asset", async () => {
    const { transport, requests } = mockTransport(() => ({
      status: 200,
      json: { asset: { id: "asset-1", fileName: "shot.png", folderPath: "attachments" } },
      text: "",
    }));
    const assets = new AssetsApi(new WikiHttpClient("https://wiki.example.com", TOKEN, transport));
    const bytes = new Uint8Array([1, 2, 3]).buffer;
    await expect(assets.uploadAsset(SITE, "shot.png", bytes, "image/png", "attachments", "zh-CN")).resolves.toEqual({
      id: "asset-1",
      fileName: "shot.png",
      folderPath: "attachments",
    });
    const request = requests[0];
    expect(request?.method).toBe("POST");
    expect(request?.url).toContain(`/_api/sites/${SITE}/assets?`);
    expect(request?.url).toContain("fileName=shot.png");
    expect(request?.url).toContain("folderPath=attachments");
    expect(request?.url).toContain("locale=zh-CN");
    expect(request?.headers["Content-Type"]).toBe("image/png");
    expect(request?.headers.Authorization).toBe(`Bearer ${TOKEN}`);
    expect(request?.body).toBe(bytes);
  });

  it("omits an empty folder and rejects a response without an asset", async () => {
    const { transport, requests } = mockTransport((request) => {
      if (request.url.includes("folderPath=")) {
        return { status: 200, json: { message: "unexpected folder" }, text: "" };
      }
      return { status: 200, json: { message: "附件上传没有返回 asset" }, text: "" };
    });
    const assets = new AssetsApi(new WikiHttpClient("https://wiki.example.com", TOKEN, transport));
    await expect(assets.uploadAsset(SITE, "shot.png", new ArrayBuffer(0), "image/png", "", "zh-CN")).rejects.toThrow(
      /asset/,
    );
    expect(requests[0]?.url.includes("folderPath=")).toBe(false);
  });
});
