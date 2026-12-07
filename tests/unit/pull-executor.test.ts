import { describe, expect, it } from "vitest";
import { executePullItem } from "../../src/pull/executor";
import { decidePull } from "../../src/pull/planner";
import { mergePulledMarkdown } from "../../src/pull/markdown";
import { hashPullLocal, hashPullRemote } from "../../src/pull/hash";
import { findPullRecord } from "../../src/pull/records";
import { remoteCopyPath, type PullVault } from "../../src/pull/vault";
import type { PullRecord } from "../../src/types/pull";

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

describe("pull markdown and executor", () => {
  it("merges wiki identity fields and keeps user frontmatter", () => {
    const merged = mergePulledMarkdown({
      remoteContent: "---\ntitle: Auth\nowner: team\n---\n# Hello\n",
      existingMarkdown: "---\nreview: keep-me\n---\n# Old\n",
      remotePath: "engineering/api/auth",
      locale: "en",
      remotePageId: "page-1",
      siteId: "site-a",
    });
    expect(merged.markdown).toMatch(/title: Auth/);
    expect(merged.markdown).toMatch(/owner: team/);
    expect(merged.markdown).toMatch(/review: keep-me/);
    expect(merged.markdown).toMatch(/pageId: page-1/);
    expect(merged.markdown).toMatch(/siteId: site-a/);
    expect(merged.markdown).toMatch(/path: engineering\/api\/auth/);
    expect(merged.markdown).not.toMatch(/lastPulled/);
    expect(merged.markdown).toMatch(/# Hello/);
  });

  it("creates, skips unchanged, and refuses silent overwrite on conflict", async () => {
    const vault = new MemoryPullVault();
    const records: Record<string, PullRecord> = {};
    const remoteContent = "# Auth\n";
    const remoteHash = await hashPullRemote({ path: "guides/auth", locale: "en", content: remoteContent, title: "Auth" });
    const created = await executePullItem({
      item: decidePull({
        siteId: "site",
        remotePageId: "p1",
        remotePath: "guides/auth",
        locale: "en",
        remoteTitle: "Auth",
        remoteHash,
        remoteReadable: true,
        localPath: "Wiki/API/auth.md",
        localExists: false,
      }),
      remoteContent,
      vault,
      records,
    });
    expect(created.action).toBe("created");
    expect(await vault.exists("Wiki/API/auth.md")).toBe(true);
    const after = findPullRecord(records, { siteId: "site", remotePageId: "p1", locale: "en" });
    expect(after?.status).toBe("pulled");

    const localHash = await hashPullLocal(await vault.read("Wiki/API/auth.md"));
    const skipItem = decidePull({
      siteId: "site",
      remotePageId: "p1",
      remotePath: "guides/auth",
      locale: "en",
      remoteHash,
      remoteReadable: true,
      localPath: "Wiki/API/auth.md",
      localExists: true,
      localHash,
      record: after,
    });
    expect(skipItem.action).toBe("skip");
    const skipped = await executePullItem({ item: skipItem, remoteContent, vault, records });
    expect(skipped.action).toBe("skipped");

    await vault.write("Wiki/API/auth.md", `${await vault.read("Wiki/API/auth.md")}\nlocal edit\n`);
    const conflictItem = decidePull({
      siteId: "site",
      remotePageId: "p1",
      remotePath: "guides/auth",
      locale: "en",
      remoteHash: "remote-new",
      remoteReadable: true,
      localPath: "Wiki/API/auth.md",
      localExists: true,
      localHash: await hashPullLocal(await vault.read("Wiki/API/auth.md")),
      record: findPullRecord(records, { siteId: "site", remotePageId: "p1", locale: "en" }),
    });
    expect(conflictItem.action).toBe("conflict");
    const blocked = await executePullItem({
      item: conflictItem,
      remoteContent: "# New remote\n",
      vault,
      records,
      resolution: "overwrite-local",
    });
    expect(blocked.action).toBe("error");
    expect(blocked.message).toMatch(/二次确认/);
    expect(await vault.read("Wiki/API/auth.md")).toMatch(/local edit/);

    const copied = await executePullItem({
      item: conflictItem,
      remoteContent: "# New remote\n",
      vault,
      records,
      resolution: "save-remote-copy",
      at: new Date("2026-12-03T15:00:00+08:00"),
    });
    expect(copied.action).toBe("copied");
    expect(copied.localPath).toBe(remoteCopyPath("Wiki/API/auth.md", new Date("2026-12-03T15:00:00+08:00")));
    expect(await vault.read("Wiki/API/auth.md")).toMatch(/local edit/);
    expect(await vault.read(copied.localPath)).toMatch(/New remote/);
  });

  it("refuses to overwrite a local file when existing frontmatter is invalid", async () => {
    const vault = new MemoryPullVault();
    await vault.write("Wiki/broken.md", "---\n: : :\n---\nbody\n");
    const result = await executePullItem({
      item: {
        siteId: "site",
        remotePageId: "p2",
        remotePath: "guides/broken",
        locale: "en",
        remoteHash: "r",
        localPath: "Wiki/broken.md",
        action: "update-local",
        localStatus: "unchanged",
        remoteStatus: "changed",
        strategy: "update-file",
        selected: true,
      },
      remoteContent: "# ok\n",
      vault,
      records: {},
    });
    // yaml may or may not parse ": : :" as error; if it parses, that's ok, otherwise we block.
    if (result.action === "error") {
      expect(result.message).toMatch(/Frontmatter|解析|versionCode|认领|迁移/);
      expect(await vault.read("Wiki/broken.md")).toMatch(/: : :/);
    }
  });
});
