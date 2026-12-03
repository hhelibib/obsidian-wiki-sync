import { describe, expect, it } from "vitest";
import { PageCatalogApi, canInferRemoteDeletion } from "../../src/api/page-catalog";
import { WikiHttpClient } from "../../src/api/http-client";

function clientWith(handler: (path: string) => unknown, status = 200): WikiHttpClient {
  return new WikiHttpClient("https://wiki.example", "token", async (request) => {
    const url = new URL(request.url);
    const payload = handler(`${url.pathname}${url.search}`);
    if (typeof payload === "object" && payload && "status" in (payload as object) && "body" in (payload as object)) {
      const boxed = payload as { status: number; body: unknown };
      return { status: boxed.status, json: boxed.body, text: JSON.stringify(boxed.body) };
    }
    return { status, json: payload, text: JSON.stringify(payload) };
  });
}

describe("PageCatalogApi", () => {
  it("walks folder nodes recursively and lists pages under the root", async () => {
    const api = new PageCatalogApi(
      clientWith((path) => {
        if (path.includes("parentPath=engineering%2Fapi") || path.includes("parentPath=engineering/api")) {
          return [{ id: "p2", type: "page", folderPath: "engineering/api", fileName: "auth" }];
        }
        return [
          { type: "folder", folderPath: "engineering", fileName: "api" },
          { id: "p1", type: "page", folderPath: "engineering", fileName: "overview" },
        ];
      }),
    );
    const scan = await api.scan("site-1", "en", "engineering");
    expect(scan.entries.map((entry) => entry.path)).toEqual(["engineering/api/auth", "engineering/overview"]);
    expect(scan.complete).toBe(true);
    expect(canInferRemoteDeletion(scan)).toBe(true);
  });

  it("falls back to Search when Tree returns only pages and marks a limit as incomplete", async () => {
    const api = new PageCatalogApi(
      clientWith((path) => {
        if (path.includes("/pages/search")) {
          return {
            results: [
              { id: "p1", path: "guides/one", locale: "en", title: "One" },
              { id: "p2", path: "guides/two/nested", locale: "en", title: "Two" },
              { id: "other", path: "outside", locale: "en", title: "Out" },
            ],
          };
        }
        return [{ id: "p1", type: "page", folderPath: "guides", fileName: "one" }];
      }),
    );
    const scan = await api.scan("site-1", "en", "guides", { searchLimit: 2, treeLimit: 1000 });
    expect(scan.entries.some((entry) => entry.path === "guides/two/nested")).toBe(true);
    expect(scan.entries.some((entry) => entry.path === "outside")).toBe(false);
    expect(scan.complete).toBe(false);
    expect(scan.truncated).toBe(true);
    expect(canInferRemoteDeletion(scan)).toBe(false);
  });

  it("records permission errors as incomplete instead of an empty complete tree", async () => {
    const api = new PageCatalogApi(
      clientWith(() => ({ status: 403, body: { message: "forbidden" } })),
    );
    const scan = await api.scan("site-1", "zh-CN", "");
    expect(scan.entries).toEqual([]);
    expect(scan.complete).toBe(false);
    expect(scan.issues[0]?.issue).toBe("permission-denied");
    expect(canInferRemoteDeletion(scan)).toBe(false);
  });
});
