import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { WikiPage } from "../../src/api/api-types";
import { WikiHttpClient, WikiHttpError } from "../../src/api/http-client";
import { PagesApi } from "../../src/api/pages-api";
import { mockTransport } from "../helpers/mock-transport";

const TOKEN = "test-token-placeholder";
const SITE = "00000000-0000-4000-8000-000000000000";
const remotePage = JSON.parse(readFileSync(new URL("../fixtures/remote-page.json", import.meta.url), "utf8")) as WikiPage;

function clientFor(handler: Parameters<typeof mockTransport>[0]) {
  const mocked = mockTransport(handler);
  const http = new WikiHttpClient("https://wiki.example.com/", TOKEN, mocked.transport);
  return { pages: new PagesApi(http), requests: mocked.requests };
}

const pageWrite = {
  path: "guides/example",
  title: "Example Page",
  editor: "markdown" as const,
  content: "hello",
  render: "<p>hello</p>",
  locale: "zh-CN",
  publishState: "published" as const,
};

describe("pages api", () => {
  it("loads a page from the fixture without calling a live host", async () => {
    const { pages, requests } = clientFor(() => ({ status: 200, json: remotePage, text: "" }));
    await expect(pages.getPage(SITE, remotePage.id)).resolves.toEqual(remotePage);
    expect(requests[0]?.url).toBe(`https://wiki.example.com/_api/sites/${SITE}/pages/${remotePage.id}?withContent=true`);
    expect(requests[0]?.headers.Authorization).toBe(`Bearer ${TOKEN}`);
  });

  it("creates and updates through the mutation envelope", async () => {
    const { pages, requests } = clientFor((request) => {
      expect(request.url.startsWith("https://wiki.example.com/_api/")).toBe(true);
      return { status: 200, json: { page: remotePage }, text: "" };
    });
    await expect(pages.createPage(SITE, pageWrite)).resolves.toEqual(remotePage);
    await expect(pages.updatePage(SITE, remotePage.id, pageWrite)).resolves.toEqual(remotePage);
    expect(requests.map((request) => request.method)).toEqual(["POST", "PATCH"]);
    expect(JSON.parse(String(requests[0]?.body))).toMatchObject({ path: "guides/example", locale: "zh-CN" });
  });

  it("finds a page in the tree and falls back to search", async () => {
    const tree = clientFor(() => ({
      status: 200,
      json: [{ id: remotePage.id, type: "page", folderPath: "guides", fileName: "example" }],
      text: "",
    }));
    await expect(tree.pages.findPage(SITE, "guides/example", "zh-CN")).resolves.toEqual({
      id: remotePage.id,
      path: "guides/example",
    });
    expect(tree.requests).toHaveLength(1);
    expect(tree.requests[0]?.url).toContain("/tree?");

    const search = clientFor((request) => {
      if (request.url.includes("/tree?")) return { status: 404, json: { message: "missing" }, text: "" };
      return { status: 200, json: { results: [remotePage] }, text: "" };
    });
    await expect(search.pages.findPage(SITE, "guides/example", "zh-CN")).resolves.toEqual({
      id: remotePage.id,
      path: "guides/example",
    });
    expect(search.requests[1]?.url).toContain("/pages/search?");
  });

  it("matches a tree entry that differs only by case and returns the stored path", async () => {
    const tree = clientFor(() => ({
      status: 200,
      json: [{ id: remotePage.id, type: "page", folderPath: "guides", fileName: "Example" }],
      text: "",
    }));
    await expect(tree.pages.findPage(SITE, "guides/example", "zh-CN")).resolves.toEqual({
      id: remotePage.id,
      path: "guides/Example",
    });
  });

  it("prefers the exact-case tree entry when both cases are listed", async () => {
    const tree = clientFor(() => ({
      status: 200,
      json: [
        { id: "upper-id", type: "page", folderPath: "guides", fileName: "EXAMPLE" },
        { id: remotePage.id, type: "page", folderPath: "guides", fileName: "example" },
      ],
      text: "",
    }));
    await expect(tree.pages.findPage(SITE, "guides/example", "zh-CN")).resolves.toEqual({
      id: remotePage.id,
      path: "guides/example",
    });
  });

  it("queues a render and surfaces HTTP errors", async () => {
    const { pages, requests } = clientFor((request) => {
      if (request.url.endsWith("/render")) return { status: 200, json: {}, text: "" };
      return { status: 401, json: { message: "use a personal access token" }, text: "" };
    });
    await pages.queueRender(SITE, remotePage.id);
    expect(requests[0]?.method).toBe("POST");
    await expect(pages.getPage(SITE, remotePage.id)).rejects.toBeInstanceOf(WikiHttpError);
    await expect(pages.getPage(SITE, remotePage.id)).rejects.toThrow(/个人访问令牌/);
  });

  it("asks for source with withContent and optional locale", async () => {
    const { pages, requests } = clientFor(() => ({ status: 200, json: remotePage, text: "" }));
    await pages.getPage(SITE, remotePage.id, { locale: "zh-CN", path: "guides/example" });
    const url = requests[0]?.url ?? "";
    expect(url).toContain("withContent=true");
    expect(url).toContain("locale=zh-CN");
    expect(url).toContain("path=guides");
  });
});
