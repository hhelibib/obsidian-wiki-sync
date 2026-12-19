import { describe, expect, it } from "vitest";
import { ConfigPathMapper } from "../../src/mapping/path-mapper";
import { encodeMetadataBlock } from "../../src/metadata/metadata-codec";
import { MemoryBaseSnapshotStore } from "../../src/storage/base-snapshot-store";
import { runSyncOrchestrator } from "../../src/sync/sync-orchestrator";

const mapper = new ConfigPathMapper([
  {
    mappingId: "docs",
    siteId: "wiki-main",
    localRoot: "技术文档",
    remoteRoot: "/docs",
    locale: "zh-CN",
    enabled: true,
  },
]);

describe("runSyncOrchestrator", () => {
  it("commits push and advances base only on success", async () => {
    const store = new MemoryBaseSnapshotStore();
    let writes = 0;
    const result = await runSyncOrchestrator(
      { pathMapper: mapper, baseStore: store, hashContent: async (t) => `h:${t.length}` },
      {
        direction: "push",
        siteId: "wiki-main",
        localPath: "技术文档/guide.md",
        markdown: `---
title: Guide
wiki:
  documentId: doc_g
  versionCode: 1.0.0
  locale: zh-CN
  publishState: published
---
Hi
`,
        remoteExists: false,
        writeRemote: async () => {
          writes += 1;
          return { remoteRevisionId: "rev1", remotePageId: "p1" };
        },
      },
    );
    expect(result.fullySucceeded).toBe(true);
    expect(writes).toBe(1);
    expect(result.transaction?.phase).toBe("base-committed");
    expect(
      store.getLatest({
        siteId: "wiki-main",
        documentId: "doc_g",
        pageKey: result.identity?.identity?.pageKey || "",
        locale: "zh-CN",
        versionCode: "1.0.0",
      })?.remoteRevisionId,
    ).toBe("rev1");
  });

  it("does not mark success or advance base when remote write fails", async () => {
    const store = new MemoryBaseSnapshotStore();
    const result = await runSyncOrchestrator(
      { pathMapper: mapper, baseStore: store, hashContent: async () => "h" },
      {
        direction: "push",
        siteId: "wiki-main",
        localPath: "技术文档/fail.md",
        markdown: `---
title: Fail
wiki:
  documentId: doc_f
  versionCode: 1.0.0
  locale: zh-CN
---
x
`,
        remoteExists: false,
        writeRemote: async () => {
          throw new Error("network");
        },
      },
    );
    expect(result.fullySucceeded).toBe(false);
    expect(result.ok).toBe(false);
    expect(
      store.getLatest({
        siteId: "wiki-main",
        documentId: "doc_f",
        pageKey: "x",
        locale: "zh-CN",
      }),
    ).toBeUndefined();
  });

  it("blocks push downgrade before write", async () => {
    let writes = 0;
    const result = await runSyncOrchestrator(
      { pathMapper: mapper, baseStore: new MemoryBaseSnapshotStore(), hashContent: async () => "h" },
      {
        direction: "push",
        siteId: "wiki-main",
        localPath: "技术文档/down.md",
        markdown: `---
title: Down
wiki:
  documentId: doc_d
  versionCode: 1.0.0
  locale: zh-CN
---
x
`,
        remoteExists: true,
        remoteVersion: "2.0.0",
        writeRemote: async () => {
          writes += 1;
          return {};
        },
      },
    );
    expect(result.fullySucceeded).toBe(false);
    expect(result.versionGate).toMatchObject({ ok: false, code: "downgrade-blocked" });
    expect(writes).toBe(0);
  });

  it("pulls remote page through orchestrator when versions allow", async () => {
    const store = new MemoryBaseSnapshotStore();
    const remoteContent = `${encodeMetadataBlock({ title: "Pulled", tags: ["t"] })}\n\nBody\n`;
    let localWrite: { localPath: string; markdown: string } | undefined;
    const result = await runSyncOrchestrator(
      { pathMapper: mapper, baseStore: store, hashContent: async (t) => `h:${t.length}` },
      {
        direction: "pull",
        siteId: "wiki-main",
        remotePath: "/docs/pulled",
        remoteContent,
        title: "Pulled",
        locale: "zh-CN",
        remoteWiki: { documentId: "doc_p", versionCode: "1.0.0", locale: "zh-CN" },
        localFileExists: false,
        writeLocal: async (payload) => {
          localWrite = payload;
        },
      },
    );
    expect(result.fullySucceeded).toBe(true);
    expect(localWrite?.localPath).toBe("技术文档/pulled.md");
    expect(localWrite?.markdown).toContain("title: Pulled");
    expect(result.transaction?.phase).toBe("base-committed");
  });

  it("blocks Pull when local and remote differ and no shared Base exists", async () => {
    let writes = 0;
    const result = await runSyncOrchestrator(
      { pathMapper: mapper, baseStore: new MemoryBaseSnapshotStore() },
      {
        direction: "pull",
        siteId: "wiki-main",
        remotePath: "/docs/conflict",
        remoteContent: `${encodeMetadataBlock({ title: "Remote" })}\n\nRemote body\n`,
        title: "Remote",
        locale: "zh-CN",
        remoteWiki: { documentId: "doc_conflict", versionCode: "1.0.0", locale: "zh-CN" },
        existingLocalMarkdown: `---\ntitle: Local\nwiki:\n  documentId: doc_conflict\n  versionCode: 1.0.0\n  locale: zh-CN\n---\n\nLocal body\n`,
        localFileExists: true,
        writeLocal: async () => { writes += 1; },
      },
    );
    expect(result.fullySucceeded).toBe(false);
    expect(result.conflict).toMatchObject({ outcome: "no-base", canAutoApply: false });
    expect(writes).toBe(0);
  });
});
