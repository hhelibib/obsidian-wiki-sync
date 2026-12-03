import { describe, expect, it } from "vitest";
import { WikiHttpClient } from "../../src/api/http-client";
import { mockTransport } from "../helpers/mock-transport";
import { buildPullPlan, executePullPlan, itemKey } from "../../src/pull/engine";
import type { PullVault } from "../../src/pull/vault";
import type { PullRecord } from "../../src/types/pull";
import type { DocumentIdentity, PageRecord } from "../../src/types";

class MemoryPullVault implements PullVault {
  files = new Map<string, string>();
  async exists(path: string): Promise<boolean> {
    return this.files.has(path.replace(/\\/g, "/"));
  }
  async read(path: string): Promise<string> {
    const data = this.files.get(path.replace(/\\/g, "/"));
    if (data == null) throw new Error(`missing ${path}`);
    return data;
  }
  async write(path: string, data: string): Promise<void> {
    this.files.set(path.replace(/\\/g, "/"), data);
  }
}

function clientWithPages(pages: Array<{ id: string; path: string; locale: string; content: string; title?: string }>) {
  const { transport } = mockTransport(async (request) => {
    const url = new URL(request.url);
    if (url.pathname.endsWith("/tree")) {
      const locale = url.searchParams.get("locale");
      const parent = url.searchParams.get("parentPath") ?? "";
      const items: Array<Record<string, unknown>> = [];
      const folders = new Set<string>();
      for (const page of pages.filter((item) => item.locale === locale)) {
        const slash = page.path.lastIndexOf("/");
        const folder = slash === -1 ? "" : page.path.slice(0, slash);
        if (folder === parent) {
          items.push({
            id: page.id,
            type: "page",
            folderPath: folder,
            fileName: slash === -1 ? page.path : page.path.slice(slash + 1),
            title: page.title,
          });
        } else if (folder === parent || (parent && folder.startsWith(parent + "/"))) {
          const rest = parent ? folder.slice(parent.length).replace(/^\//, "") : folder;
          const child = rest.split("/")[0];
          if (child) folders.add(parent ? parent + "/" + child : child);
        } else if (!parent && folder) {
          folders.add(folder.split("/")[0]);
        }
      }
      for (const folder of folders) {
        const slash = folder.lastIndexOf("/");
        items.push({
          type: "folder",
          folderPath: slash === -1 ? "" : folder.slice(0, slash),
          fileName: slash === -1 ? folder : folder.slice(slash + 1),
        });
      }
      return { status: 200, json: items, text: JSON.stringify(items) };
    }
    const match = url.pathname.match(/\/pages\/([^/?]+)/);
    if (match && request.method === "GET") {
      const page = pages.find((item) => item.id === decodeURIComponent(match[1]));
      if (!page) return { status: 404, json: { message: "missing" }, text: "missing" };
      return { status: 200, json: { id: page.id, path: page.path, locale: page.locale, title: page.title, content: page.content }, text: "{}" };
    }
    return { status: 404, json: { message: "no" }, text: "no" };
  });
  const http = new WikiHttpClient("https://wiki.example", "token", transport);
  return {
    http,
    async getPage(siteId: string, pageId: string, options?: { locale?: string; path?: string }) {
      const page = pages.find((item) => item.id === pageId);
      if (!page) throw new Error("missing " + pageId);
      return { id: page.id, path: page.path, locale: page.locale, title: page.title, content: page.content };
    },
  };
}

describe("buildPullPlan and executePullPlan", () => {
  it("previews a folder pull, writes only selected safe items, and leaves out-of-range files alone", async () => {
    const client = clientWithPages([
      { id: "p1", path: "engineering/api/auth", locale: "en", title: "Auth", content: "# Auth\n" },
      { id: "p2", path: "engineering/api/oauth/overview", locale: "en", title: "OAuth", content: "# OAuth\n" },
    ]);
    const vault = new MemoryPullVault();
    await vault.write("Other/outside.md", "leave me");
    const pullRecords: Record<string, PullRecord> = {};
    const built = await buildPullPlan({
      client,
      vault,
      pullRecords,
      request: {
        siteId: "site-1",
        locales: ["en"],
        mode: "folder",
        remoteRoot: "engineering/api",
        localRoot: "Knowledge/Wiki/API",
        localeLayout: "single",
      },
    });
    expect(built.plan.items.map((item) => item.remotePath).sort()).toEqual([
      "engineering/api/auth",
      "engineering/api/oauth/overview",
    ]);
    expect(built.plan.items.every((item) => item.action === "create-local" && item.selected)).toBe(true);

    const report = await executePullPlan({
      plan: built.plan,
      contents: built.contents,
      vault,
      pullRecords,
    });
    expect(report.created).toBe(2);
    expect(report.failed).toBe(0);
    expect(await vault.exists("Knowledge/Wiki/API/auth.md")).toBe(true);
    expect(await vault.exists("Knowledge/Wiki/API/oauth/overview.md")).toBe(true);
    expect(await vault.read("Other/outside.md")).toBe("leave me");
  });

  it("does not infer remote deletion when the catalog is incomplete", async () => {
    const { transport } = mockTransport(async (request) => {
      const url = new URL(request.url);
      if (url.pathname.endsWith("/tree")) {
        return { status: 403, json: { message: "forbidden" }, text: "forbidden" };
      }
      return { status: 404, json: {}, text: "" };
    });
    const http = new WikiHttpClient("https://wiki.example", "token", transport);
    const client = {
      http,
      async getPage() { throw new Error("should not fetch pages when tree is forbidden"); },
    };
    const vault = new MemoryPullVault();
    const existing: PullRecord = {
      siteId: "site-1",
      remotePageId: "old",
      remotePath: "engineering/api/auth",
      locale: "en",
      localPath: "Knowledge/Wiki/API/auth.md",
      lastPulledRemoteHash: "r",
      lastPulledLocalHash: "l",
      lastPulledAt: 1,
      status: "pulled",
    };
    const pullRecords = { [ "site-1::old::en" ]: existing };
    await vault.write(existing.localPath, "# still here\n");
    const built = await buildPullPlan({
      client,
      vault,
      pullRecords,
      request: {
        siteId: "site-1",
        locales: ["en"],
        mode: "folder",
        remoteRoot: "engineering/api",
        localRoot: "Knowledge/Wiki/API",
        localeLayout: "single",
      },
    });
    const missing = built.plan.items.filter((item) => item.remotePageId === "old");
    expect(missing[0]?.action).toBe("unknown");
    expect(built.plan.complete).toBe(false);
  });

  it("blocks a path already managed by a push record", async () => {
    const client = clientWithPages([
      { id: "p1", path: "guides/auth", locale: "en", content: "# Auth\n" },
    ]);
    const vault = new MemoryPullVault();
    const identity: DocumentIdentity = { documentId: "g", version: "1", locale: "en", pageKey: "g/1/en" };
    const pushRecords: Record<string, PageRecord> = {
      "Wiki/auth.md": {
        identity,
        localPath: "Wiki/auth.md",
        siteId: "site-1",
        remotePath: "guides/auth",
        lastSyncedLocalHash: "x",
        lastSyncedRemoteHash: "y",
        lastSyncedAt: 1,
        status: "synced",
      },
    };
    const built = await buildPullPlan({
      client,
      vault,
      pullRecords: {},
      pushRecords,
      request: {
        siteId: "site-1",
        locales: ["en"],
        mode: "full",
        remoteRoot: "guides",
        localRoot: "Wiki",
        localeLayout: "single",
      },
    });
    expect(built.plan.items[0]?.reason).toBe("push-pull-overlap");
    const report = await executePullPlan({
      plan: { ...built.plan, items: built.plan.items.map((item) => ({ ...item, selected: true })) },
      contents: built.contents,
      vault,
      pullRecords: {},
      resolutions: { [itemKey(built.plan.items[0])]: { resolution: "overwrite-local", confirmOverwriteLocal: true } },
    });
    expect(report.failed).toBe(1);
    expect(await vault.exists("Wiki/auth.md")).toBe(false);
  });
});
