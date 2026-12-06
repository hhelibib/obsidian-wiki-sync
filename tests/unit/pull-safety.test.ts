import { describe, expect, it } from "vitest";
import { WikiHttpClient } from "../../src/api/http-client";
import { mockTransport } from "../helpers/mock-transport";
import { buildPullPlan, executePullPlan, markLocalPathCollisions } from "../../src/pull/engine";
import { executePullItem } from "../../src/pull/executor";
import { decidePull } from "../../src/pull/planner";
import { findPullRecord, findPullRecordsByLocalPath, pullRecordKey, upsertPullRecord } from "../../src/pull/records";
import { hashPullLocal, hashPullRemote } from "../../src/pull/hash";
import { normalizeLocalPathKey, resolvePullPath, UnsafePullPathError } from "../../src/pull/resolver";
import type { PullVault } from "../../src/pull/vault";
import type { PullPlanItem, PullRecord } from "../../src/types/pull";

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

function mutableClient(pages: Array<{ id: string; path: string; locale: string; content: string; title?: string }>) {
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
    pages,
    http,
    async getPage(_siteId: string, pageId: string) {
      const page = pages.find((item) => item.id === pageId);
      if (!page) throw new Error("missing " + pageId);
      return { id: page.id, path: page.path, locale: page.locale, title: page.title, content: page.content };
    },
  };
}

describe("0.5.1 pull data-safety", () => {
  it("blocks create-local when the target file appears after preview", async () => {
    const vault = new MemoryPullVault();
    const records: Record<string, PullRecord> = {};
    const remoteContent = "# New\n";
    const remoteHash = await hashPullRemote({ path: "docs/new", locale: "en", content: remoteContent });
    const item = decidePull({
      siteId: "site",
      remotePageId: "p1",
      remotePath: "docs/new",
      locale: "en",
      remoteHash,
      remoteReadable: true,
      localPath: "Wiki/new.md",
      localExists: false,
    });
    item.plannedLocalExists = false;
    await vault.write("Wiki/new.md", "# sneaky local create\n");
    const result = await executePullItem({ item, remoteContent, vault, records });
    expect(result.action).toBe("error");
    expect(result.message).toMatch(/预览后本地已出现/);
    expect(await vault.read("Wiki/new.md")).toBe("# sneaky local create\n");
  });

  it("blocks update-local when local content changes after preview", async () => {
    const vault = new MemoryPullVault();
    const planned = "---\npageId: p1\n---\n# Auth\n";
    await vault.write("Wiki/auth.md", planned);
    const plannedHash = await hashPullLocal(planned);
    const records: Record<string, PullRecord> = {
      [pullRecordKey("site", "p1", "en")]: {
        siteId: "site",
        remotePageId: "p1",
        remotePath: "guides/auth",
        locale: "en",
        localPath: "Wiki/auth.md",
        lastPulledRemoteHash: "old-remote",
        lastPulledLocalHash: plannedHash,
        lastPulledAt: 1,
        status: "pulled",
      },
    };
    const remoteContent = "# Auth v2\n";
    const remoteHash = await hashPullRemote({ path: "guides/auth", locale: "en", content: remoteContent });
    const item = decidePull({
      siteId: "site",
      remotePageId: "p1",
      remotePath: "guides/auth",
      locale: "en",
      remoteHash,
      remoteReadable: true,
      localPath: "Wiki/auth.md",
      localExists: true,
      localHash: plannedHash,
      record: records[pullRecordKey("site", "p1", "en")],
    });
    expect(item.action).toBe("update-local");
    item.plannedLocalExists = true;
    item.plannedLocalHash = plannedHash;
    await vault.write("Wiki/auth.md", planned + "\nlocal edit after preview\n");
    const result = await executePullItem({ item, remoteContent, vault, records });
    expect(result.action).toBe("error");
    expect(result.message).toMatch(/预览后本地文件内容已变化/);
    expect(await vault.read("Wiki/auth.md")).toContain("local edit after preview");
  });

  it("re-fetches remote and blocks write when content hash changed after preview", async () => {
    const client = mutableClient([
      { id: "p1", path: "guides/auth", locale: "en", title: "Auth", content: "# Auth\n" },
    ]);
    const vault = new MemoryPullVault();
    const built = await buildPullPlan({
      client,
      vault,
      pullRecords: {},
      request: {
        siteId: "site-1",
        locales: ["en"],
        mode: "folder",
        remoteRoot: "guides",
        localRoot: "Wiki",
        localeLayout: "single",
      },
    });
    expect(built.plan.items[0]?.action).toBe("create-local");
    client.pages[0].content = "# Auth CHANGED\n";
    const report = await executePullPlan({
      plan: built.plan,
      contents: built.contents,
      vault,
      pullRecords: {},
      client,
    });
    expect(report.failed).toBe(1);
    expect(report.items[0]?.message).toMatch(/远端页面内容已变化/);
    expect(await vault.exists("Wiki/auth.md")).toBe(false);
  });

  it("blocks write when remote path identity changes after preview", async () => {
    const client = mutableClient([
      { id: "p1", path: "guides/auth", locale: "en", title: "Auth", content: "# Auth\n" },
    ]);
    const vault = new MemoryPullVault();
    const built = await buildPullPlan({
      client,
      vault,
      pullRecords: {},
      request: {
        siteId: "site-1",
        locales: ["en"],
        mode: "folder",
        remoteRoot: "guides",
        localRoot: "Wiki",
        localeLayout: "single",
      },
    });
    client.pages[0].path = "guides/auth-renamed";
    const report = await executePullPlan({
      plan: built.plan,
      contents: built.contents,
      vault,
      pullRecords: {},
      client,
    });
    expect(report.failed).toBe(1);
    expect(report.items[0]?.message).toMatch(/远端页面路径已变化/);
  });

  it("marks every colliding localPath as error (no first-wins)", () => {
    const items: PullPlanItem[] = [
      {
        siteId: "s",
        remotePageId: "a",
        remotePath: "docs/foo:bar",
        locale: "en",
        localPath: "Wiki/foo_bar.md",
        action: "create-local",
        localStatus: "missing",
        remoteStatus: "new",
        strategy: "create-file",
        selected: true,
      },
      {
        siteId: "s",
        remotePageId: "b",
        remotePath: "docs/foo_bar",
        locale: "en",
        localPath: "Wiki/foo_bar.md",
        action: "create-local",
        localStatus: "missing",
        remoteStatus: "new",
        strategy: "create-file",
        selected: true,
      },
    ];
    markLocalPathCollisions(items);
    expect(items.every((item) => item.action === "error" && item.reason === "local-path-collision" && item.selected === false)).toBe(true);
  });

  it("detects case-folded localPath collisions on Windows-style keys", () => {
    const items: PullPlanItem[] = [
      {
        siteId: "s",
        remotePageId: "a",
        remotePath: "docs/Alpha",
        locale: "en",
        localPath: "Wiki/Alpha.md",
        action: "create-local",
        localStatus: "missing",
        remoteStatus: "new",
        strategy: "create-file",
        selected: true,
      },
      {
        siteId: "s",
        remotePageId: "b",
        remotePath: "docs/alpha",
        locale: "en",
        localPath: "Wiki/alpha.md",
        action: "create-local",
        localStatus: "missing",
        remoteStatus: "new",
        strategy: "create-file",
        selected: true,
      },
    ];
    expect(normalizeLocalPathKey("Wiki/Alpha.md")).toBe(normalizeLocalPathKey("Wiki/alpha.md"));
    markLocalPathCollisions(items);
    expect(items.every((item) => item.reason === "local-path-collision")).toBe(true);
  });

  it("rejects malicious locale codes and path escape attempts", () => {
    expect(() => resolvePullPath({
      remotePath: "docs/a",
      remoteRoot: "docs",
      localRoot: "Wiki",
      locale: "../evil",
      localeLayout: "folder",
    })).toThrow(UnsafePullPathError);
    expect(() => resolvePullPath({
      remotePath: "docs/a",
      remoteRoot: "docs",
      localRoot: "Wiki",
      locale: "en/../../x",
      localeLayout: "folder",
    })).toThrow(UnsafePullPathError);
    expect(() => resolvePullPath({
      remotePath: "docs/a",
      remoteRoot: "docs",
      localRoot: "Wiki",
      locale: "en\\..\\x",
      localeLayout: "suffix",
    })).toThrow(UnsafePullPathError);
    expect(() => resolvePullPath({
      remotePath: "docs/a",
      remoteRoot: "docs",
      localRoot: "Wiki",
      locale: ".",
      localeLayout: "folder",
    })).toThrow(UnsafePullPathError);
    // Whitelisted hyphenated locale still works.
    const ok = resolvePullPath({
      remotePath: "docs/a",
      remoteRoot: "docs",
      localRoot: "Wiki",
      locale: "zh-CN",
      localeLayout: "folder",
    });
    expect(ok.localPath).toBe("Wiki/zh-CN/a.md");
  });

  it("upserts pull records by identity without wiping another page that shares a localPath", () => {
    const records: Record<string, PullRecord> = {};
    upsertPullRecord(records, {
      siteId: "site",
      remotePageId: "p1",
      remotePath: "a",
      locale: "en",
      localPath: "Wiki/shared.md",
      lastPulledRemoteHash: "r1",
      lastPulledLocalHash: "l1",
      lastPulledAt: 1,
      status: "pulled",
    });
    upsertPullRecord(records, {
      siteId: "site",
      remotePageId: "p2",
      remotePath: "b",
      locale: "en",
      localPath: "Wiki/shared.md",
      lastPulledRemoteHash: "r2",
      lastPulledLocalHash: "l2",
      lastPulledAt: 2,
      status: "pulled",
    });
    expect(Object.keys(records).sort()).toEqual(["site::p1::en", "site::p2::en"]);
    expect(findPullRecord(records, { siteId: "site", remotePageId: "p1", locale: "en" })?.lastPulledRemoteHash).toBe("r1");
    expect(findPullRecordsByLocalPath(records, "Wiki/shared.md")).toHaveLength(2);
  });

  it("buildPullPlan surfaces sanitization collisions between foo:bar and foo_bar", async () => {
    const client = mutableClient([
      { id: "p1", path: "docs/foo:bar", locale: "en", content: "# A\n" },
      { id: "p2", path: "docs/foo_bar", locale: "en", content: "# B\n" },
    ]);
    const vault = new MemoryPullVault();
    const built = await buildPullPlan({
      client,
      vault,
      pullRecords: {},
      request: {
        siteId: "site-1",
        locales: ["en"],
        mode: "folder",
        remoteRoot: "docs",
        localRoot: "Wiki",
        localeLayout: "single",
      },
    });
    expect(built.plan.items).toHaveLength(2);
    expect(built.plan.items.every((item) => item.reason === "local-path-collision")).toBe(true);
    const report = await executePullPlan({
      plan: { ...built.plan, items: built.plan.items.map((item) => ({ ...item, selected: true })) },
      contents: built.contents,
      vault,
      pullRecords: {},
      client,
    });
    expect(report.failed).toBe(2);
    expect(await vault.exists("Wiki/foo_bar.md")).toBe(false);
  });
});
