import { describe, expect, it } from "vitest";
import { captureRemoteBaseline, pendingPageRecord, syncedPageRecord } from "../../src/storage/records";
import { blockedConflictResult, planMessage, resultActionFor } from "../../src/sync/executor";
import { decideSync } from "../../src/sync/planner";
import { hashRemoteSnapshot, remoteSnapshotFromPage, remoteSnapshotFromWrite } from "../../src/sync/remote-hash";
import { findDuplicateTargets } from "../../src/sync/targets";
import { buildDocumentIdentity, buildSyncReport, migrateLegacyFrontmatter, type DocumentIdentity, type PageRecord } from "../../src/types";

const identity: DocumentIdentity = {
  documentId: "doc-1",
  version: "1",
  locale: "zh-CN",
  pageKey: "doc-1/1/zh-CN",
};

describe("remote hashes", () => {
  it("hashes remote page content and does not use the local hash", async () => {
    const snapshot = remoteSnapshotFromPage({
      id: "page-1",
      path: "guides/example",
      title: "Example Page",
      locale: "zh-CN",
      description: "A sanitized example",
      content: "hello",
      publishState: "published",
      tags: ["Guide"],
    });
    expect(snapshot).not.toBeNull();
    const remoteHash = await hashRemoteSnapshot(snapshot!);
    const written = await hashRemoteSnapshot(
      remoteSnapshotFromWrite({
        path: "guides/example",
        title: "Example Page",
        editor: "markdown",
        content: "hello",
        render: "<p>hello</p>",
        description: "A sanitized example",
        locale: "zh-CN",
        tags: ["Guide"],
        publishState: "published",
      }),
    );
    expect(remoteHash).toBe(written);
    expect(remoteHash).not.toBe("local-hash");
    expect(remoteSnapshotFromPage({ id: "page-1", path: "guides/example", title: "Example" })).toBeNull();
  });
});

describe("duplicate path conflicts", () => {
  it("blocks two notes that resolve to the same site, path, and locale", () => {
    const duplicates = findDuplicateTargets([
      { localPath: "a/one.md", siteId: "site", remotePath: "guides/same", locale: "zh-CN" },
      { localPath: "b/two.md", siteId: "site", remotePath: "guides/same", locale: "zh-CN" },
      { localPath: "c/ok.md", siteId: "site", remotePath: "guides/ok", locale: "zh-CN" },
    ]);
    expect(duplicates).toEqual([
      {
        siteId: "site",
        locale: "zh-CN",
        remotePath: "guides/same",
        localPaths: ["a/one.md", "b/two.md"],
      },
    ]);
    const result = blockedConflictResult("a/one.md", "guides/same", ["a/one.md", "b/two.md"]);
    expect(result).toMatchObject({ action: "conflict", localPath: "a/one.md", wikiPath: "guides/same" });
    expect(result.message).toContain("b/two.md");
  });

  it("does not treat a different locale as a conflict", () => {
    expect(
      findDuplicateTargets([
        { localPath: "a.md", siteId: "site", remotePath: "guides/same", locale: "en" },
        { localPath: "b.md", siteId: "site", remotePath: "guides/same", locale: "zh-CN" },
      ]),
    ).toEqual([]);
  });
});

describe("executor records and results", () => {
  it("maps planner actions to report actions and never writes on adopt or remote-changed", () => {
    expect(resultActionFor(decideSync({
      identity,
      localPath: "n.md",
      remotePath: "p",
      localHash: "L",
      remoteExists: true,
      remoteHash: "R",
      baseline: null,
    }))).toBe("adopted");
    expect(resultActionFor(decideSync({
      identity,
      localPath: "n.md",
      remotePath: "p",
      localHash: "local-old",
      remoteExists: true,
      remoteHash: "remote-new",
      baseline: {
        lastSyncedLocalHash: "local-old",
        lastSyncedRemoteHash: "remote-old",
        lastSyncedAt: 1,
        remotePageId: "page-1",
      },
    }))).toBe("remote-changed");
    expect(planMessage({
      identity,
      localPath: "n.md",
      remotePath: "p",
      action: "conflict",
      reason: "both-changed",
    })).toContain("已阻止覆盖");
  });

  it("stores distinct local and remote hashes after a successful sync", () => {
    const record = syncedPageRecord({
      localPath: "notes/legacy.md",
      siteId: "site",
      remotePath: "tech/vue-notes",
      remotePageId: "page-1",
      localHash: "local-hash",
      remoteHash: "remote-hash",
      syncedAt: 10,
    });
    expect(record.lastSyncedLocalHash).toBe("local-hash");
    expect(record.lastSyncedRemoteHash).toBe("remote-hash");
    expect(record.lastSyncedRemoteHash).not.toBe(record.lastSyncedLocalHash);
    expect(record.status).toBe("synced");
  });

  it("captures a remote hash onto a legacy record without changing the local hash", () => {
    const previous: PageRecord = {
      identity: identity,
      localPath: "n.md",
      siteId: "site",
      remotePath: "p",
      remotePageId: "page-1",
      lastSyncedLocalHash: "local-old",
      lastSyncedRemoteHash: "",
      lastSyncedAt: 1,
      status: "synced",
    };
    const captured = captureRemoteBaseline({
      previous,
      siteId: "site",
      remotePath: "p",
      remotePageId: "page-1",
      remoteHash: "remote-now",
      capturedAt: 20,
    });
    expect(captured.lastSyncedLocalHash).toBe("local-old");
    expect(captured.lastSyncedRemoteHash).toBe("remote-now");
  });

  it("records a conflict without treating it as a successful sync", () => {
    const record = pendingPageRecord({
      localPath: "a.md",
      siteId: "site",
      remotePath: "guides/same",
      status: "conflict",
      message: "blocked",
    });
    expect(record.status).toBe("conflict");
    expect(record.lastSyncedAt).toBe(0);
  });

  it("counts conflict and remote-changed results separately from failures", () => {
    const report = buildSyncReport(1, 2, [
      { localPath: "a.md", action: "created" },
      { localPath: "b.md", action: "conflict" },
      { localPath: "c.md", action: "remote-changed" },
      { localPath: "d.md", action: "adopted" },
      { localPath: "e.md", action: "error" },
    ]);
    expect(report).toMatchObject({
      created: 1,
      conflicts: 1,
      remoteChanged: 1,
      adopted: 1,
      failed: 1,
      ignored: 2,
    });
  });

  it("keeps a legacy wikiPath note on the create path when the remote page is missing", () => {
    const meta = migrateLegacyFrontmatter({ wikiPath: "Tech/Vue_Notes", wikiLocale: "zh-CN" });
    const noteIdentity = buildDocumentIdentity(meta, "zh-CN")!;
    const plan = decideSync({
      identity: noteIdentity,
      localPath: "notes/legacy.md",
      remotePath: "tech/vue-notes",
      localHash: "abc",
      remoteExists: false,
      remoteHash: null,
      baseline: null,
    });
    expect(resultActionFor(plan)).toBe("created");
  });

  it("keeps the successful baseline when recording a conflict and only stores the observed remote hash", () => {
    const previous: PageRecord = {
      identity,
      localPath: "a.md",
      siteId: "site",
      remotePath: "guides/same",
      remotePageId: "page-1",
      lastSyncedLocalHash: "local-old",
      lastSyncedRemoteHash: "remote-old",
      lastSyncedAt: 10,
      status: "synced",
    };
    const record = pendingPageRecord({
      previous,
      localPath: "a.md",
      siteId: "site",
      remotePath: "guides/same",
      remotePageId: "page-1",
      observedRemoteHash: "remote-new",
      status: "conflict",
      message: "blocked",
    });
    expect(record.lastSyncedLocalHash).toBe("local-old");
    expect(record.lastSyncedRemoteHash).toBe("remote-old");
    expect(record.observedRemoteHash).toBe("remote-new");
    expect(record.lastSyncedAt).toBe(10);
    expect(record.status).toBe("conflict");
  });

  it("does not rewrite the successful baseline for remote-changed or adopt pending states", () => {
    const previous: PageRecord = {
      identity,
      localPath: "a.md",
      siteId: "site",
      remotePath: "guides/same",
      remotePageId: "page-1",
      lastSyncedLocalHash: "local-old",
      lastSyncedRemoteHash: "remote-old",
      lastSyncedAt: 10,
      status: "synced",
    };
    for (const status of ["remote-changed", "conflict"] as const) {
      const record = pendingPageRecord({
        previous,
        localPath: "a.md",
        siteId: "site",
        remotePath: "guides/same",
        observedRemoteHash: "remote-new",
        status,
        message: "pending",
      });
      expect(record.lastSyncedRemoteHash).toBe("remote-old");
      expect(record.observedRemoteHash).toBe("remote-new");
    }
  });

  it("keeps a second sync as a conflict when the observed remote hash was not adopted", () => {
    const previous: PageRecord = {
      identity,
      localPath: "notes/example.md",
      siteId: "site",
      remotePath: "guides/example",
      remotePageId: "page-1",
      lastSyncedLocalHash: "local-old",
      lastSyncedRemoteHash: "remote-old",
      lastSyncedAt: 10,
      status: "synced",
    };
    const pending = pendingPageRecord({
      previous,
      localPath: "notes/example.md",
      siteId: "site",
      remotePath: "guides/example",
      remotePageId: "page-1",
      observedRemoteHash: "remote-new",
      status: "conflict",
      message: "本地和远端都已修改，已阻止覆盖",
    });
    const again = decideSync({
      identity,
      localPath: "notes/example.md",
      remotePath: "guides/example",
      localHash: "local-new",
      remoteHash: "remote-new",
      remoteExists: true,
      baseline: {
        lastSyncedLocalHash: pending.lastSyncedLocalHash,
        lastSyncedRemoteHash: pending.lastSyncedRemoteHash,
        lastSyncedAt: pending.lastSyncedAt,
        remotePageId: pending.remotePageId ?? "",
      },
      previousStatus: pending.status,
    });
    expect(again).toMatchObject({ action: "conflict", reason: "both-changed" });
  });

  it("still conflicts when a polluted lastSyncedRemoteHash already matches the current remote", () => {
    const plan = decideSync({
      identity,
      localPath: "notes/example.md",
      remotePath: "guides/example",
      localHash: "local-new",
      remoteHash: "remote-new",
      remoteExists: true,
      baseline: {
        lastSyncedLocalHash: "local-old",
        lastSyncedRemoteHash: "remote-new",
        lastSyncedAt: 10,
        remotePageId: "page-1",
      },
      previousStatus: "conflict",
    });
    expect(plan).toMatchObject({ action: "conflict", reason: "unresolved-pending" });
    expect(plan.action).not.toBe("update");
  });

  it("explains an unresolved pending decision to the user", () => {
    expect(
      planMessage({
        identity,
        localPath: "notes/example.md",
        remotePath: "guides/example",
        action: "conflict",
        reason: "unresolved-pending",
      }),
    ).toBe("上次冲突或远端变更尚未解决，已阻止覆盖");
  });
});
