import { describe, expect, it } from "vitest";
import { MemoryBaseSnapshotStore } from "../../src/storage/base-snapshot-store";
import { runSyncCommitTransaction } from "../../src/sync/sync-transaction";

describe("BaseSnapshotStore / commit transaction", () => {
  it("advances base only after successful write", async () => {
    const store = new MemoryBaseSnapshotStore();
    const ok = await runSyncCommitTransaction({
      siteId: "wiki-main",
      lockKey: "doc_1",
      write: async () => ({ remoteRevisionId: "r1" }),
      baseStore: store,
      buildBaseSnapshot: () => ({
        siteId: "wiki-main",
        documentId: "doc_1",
        pageKey: "k",
        locale: "zh-CN",
        versionCode: "1.0.0",
        contentHash: "hash-ok",
        normalizedContent: "body",
        pluginProperties: { documentId: "doc_1", versionCode: "1.0.0", locale: "zh-CN" },
        obsidianProperties: { title: "T" },
        wikiPageFields: { title: "T", path: "/docs/t", locale: "zh-CN" },
        capturedAt: Date.now(),
      }),
    });
    expect(ok.fullySucceeded).toBe(true);
    expect(ok.phase).toBe("base-committed");
    expect(store.getLatest({
      siteId: "wiki-main",
      documentId: "doc_1",
      pageKey: "k",
      locale: "zh-CN",
      versionCode: "1.0.0",
    })?.contentHash).toBe("hash-ok");
  });

  it("does not advance base when write fails", async () => {
    const store = new MemoryBaseSnapshotStore();
    const failed = await runSyncCommitTransaction({
      siteId: "wiki-main",
      lockKey: "doc_2",
      write: async () => {
        throw new Error("remote 500");
      },
      baseStore: store,
      buildBaseSnapshot: () => ({
        siteId: "wiki-main",
        documentId: "doc_2",
        pageKey: "k2",
        locale: "zh-CN",
        contentHash: "should-not-exist",
        normalizedContent: "x",
        pluginProperties: {},
        obsidianProperties: {},
        wikiPageFields: { title: "x", path: "/x", locale: "zh-CN" },
        capturedAt: Date.now(),
      }),
    });
    expect(failed.fullySucceeded).toBe(false);
    expect(failed.phase).toBe("failed");
    expect(
      store.getLatest({
        siteId: "wiki-main",
        documentId: "doc_2",
        pageKey: "k2",
        locale: "zh-CN",
      }),
    ).toBeUndefined();
  });

  it("persists and restores complete v2 snapshots", () => {
    const store = new MemoryBaseSnapshotStore();
    store.commitSuccess({
      siteId: "wiki-main",
      documentId: "doc-rich",
      pageKey: "key-rich",
      locale: "zh-CN",
      versionCode: "1.0.0",
      contentHash: "rich-hash",
      normalizedContent: "body",
      pluginProperties: { documentId: "doc-rich", versionCode: "1.0.0", locale: "zh-CN" },
      obsidianProperties: { aliases: ["alias"], nested: { value: true } },
      wikiPageFields: { title: "Rich", path: "/docs/rich", locale: "zh-CN", pageId: "page-rich" },
      capturedAt: 123,
      propertyBaselineKnown: true,
    });
    const restored = new MemoryBaseSnapshotStore();
    restored.load(store.serialize());
    expect(restored.getLatest({
      siteId: "wiki-main",
      documentId: "doc-rich",
      pageKey: "key-rich",
      locale: "zh-CN",
      versionCode: "1.0.0",
    })).toMatchObject({
      obsidianProperties: { aliases: ["alias"], nested: { value: true } },
      wikiPageFields: { title: "Rich", pageId: "page-rich" },
      propertyBaselineKnown: true,
    });
  });
});
