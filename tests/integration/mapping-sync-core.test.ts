import { describe, expect, it } from "vitest";
import { ConfigPathMapper } from "../../src/mapping/path-mapper";
import { MemoryBaseSnapshotStore } from "../../src/storage/base-snapshot-store";
import { guardPushVersion, pathMapperFromV1Config, prepareV2PushContent } from "../../src/sync/core-bridge";
import { runSyncOrchestrator } from "../../src/sync/sync-orchestrator";
import { decodeMetadataBlock } from "../../src/metadata/metadata-codec";
import type { WikiMappingConfig } from "../../src/types/mapping";

describe("0.9.0 mapping + sync core integration", () => {
  it("builds PathMapper from v1 config and prepares v2 push content with metadata block", () => {
    const v1: WikiMappingConfig = {
      schemaVersion: 1,
      strategy: "separate",
      siteId: "wiki-main",
      defaultLocale: "zh-CN",
      documents: [{ localRoot: "技术文档", remoteRoot: "docs", strategy: "separate", locale: "zh-CN" }],
      rules: [],
    };
    const built = pathMapperFromV1Config(v1, { baseUrl: "https://wiki.example.com" });
    expect(built).not.toBeNull();
    const prepared = prepareV2PushContent({
      markdown: `---
title: Guide
aliases: [g]
wiki:
  documentId: doc_1
  versionCode: 1.0.0
  locale: zh-CN
  publishState: published
---
Hello
`,
      localPath: "技术文档/guide.md",
      siteId: "wiki-main",
      transformedBody: "Hello",
      pathMapper: built!.mapper,
    });
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;
    expect(prepared.remotePath).toBe("/docs/guide");
    const decoded = decodeMetadataBlock(prepared.content);
    expect(decoded.status).toBe("ok");
    expect(decoded.properties).toMatchObject({ title: "Guide", aliases: ["g"] });
  });

  it("shares version gate via core-bridge (downgrade blocked)", () => {
    const gate = guardPushVersion({
      mode: "v2",
      localVersion: "1.0.0",
      remoteVersion: "2.0.0",
      remoteExists: true,
      scope: {
        siteId: "wiki-main",
        documentId: "doc_1",
        pageKey: "k",
        locale: "zh-CN",
      },
    });
    expect(gate.ok).toBe(false);
    if (gate.ok) return;
    expect(gate.code).toBe("downgrade-blocked");
  });

  it("orchestrator push+pull round uses shared core", async () => {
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
    const store = new MemoryBaseSnapshotStore();
    let remoteContent = "";
    const push = await runSyncOrchestrator(
      { pathMapper: mapper, baseStore: store, hashContent: async (t) => `h:${t.length}` },
      {
        direction: "push",
        siteId: "wiki-main",
        localPath: "技术文档/core.md",
        markdown: `---
title: Core
wiki:
  documentId: doc_core
  versionCode: 1.0.0
  locale: zh-CN
  publishState: published
---
Body
`,
        remoteExists: false,
        writeRemote: async (payload) => {
          remoteContent = payload.content;
          return { remoteRevisionId: "r1", remotePageId: "p1" };
        },
      },
    );
    expect(push.fullySucceeded).toBe(true);
    const pull = await runSyncOrchestrator(
      { pathMapper: mapper, baseStore: store, hashContent: async (t) => `h:${t.length}` },
      {
        direction: "pull",
        siteId: "wiki-main",
        remotePath: "/docs/core",
        remoteContent,
        title: "Core",
        remoteWiki: { documentId: "doc_core", versionCode: "1.0.0", locale: "zh-CN" },
        localFileExists: false,
        writeLocal: async () => undefined,
      },
    );
    expect(pull.fullySucceeded).toBe(true);
  });
});
