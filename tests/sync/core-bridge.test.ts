import { describe, expect, it } from "vitest";
import { guardPushVersion, normalizeSyncCoreMode, prepareV2PushContent, useV2SyncCore } from "../../src/sync/core-bridge";
import { decodeMetadataBlock } from "../../src/metadata/metadata-codec";

describe("core-bridge", () => {
  it("defaults sync core mode to v2", () => {
    expect(normalizeSyncCoreMode(undefined)).toBe("v2");
    expect(useV2SyncCore({})).toBe(true);
    expect(useV2SyncCore({ syncCoreMode: "legacy" })).toBe(false);
  });

  it("prepareV2PushContent encodes user props without path mapper", () => {
    const prepared = prepareV2PushContent({
      markdown: `---
title: T
tags: [a]
wiki:
  documentId: d
  versionCode: 1.0.0
---
body
`,
      localPath: "n.md",
      siteId: "s",
      transformedBody: "body",
    });
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;
    expect(decodeMetadataBlock(prepared.content).properties).toMatchObject({ title: "T", tags: ["a"] });
  });

  it("v2 gate reports needs-version-initialization", () => {
    const gate = guardPushVersion({
      mode: "v2",
      localVersion: undefined,
      remoteVersion: "1.0.0",
      scope: { siteId: "s", documentId: "d", pageKey: "k", locale: "zh-CN" },
    });
    expect(gate.ok).toBe(false);
    if (gate.ok) return;
    expect(gate.code).toBe("needs-version-initialization");
  });
});
