import { describe, expect, it } from "vitest";
import { ConfigPathMapper } from "../../src/mapping/path-mapper";
import { decodeMetadataBlock } from "../../src/metadata/metadata-codec";
import { obsidianToUnified } from "../../src/transformer/obsidian-to-unified";
import { unifiedToWikiJs } from "../../src/transformer/unified-to-wikijs";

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

describe("unifiedToWikiJs", () => {
  it("is idempotent and embeds a single metadata block", () => {
    const md = `---
title: Guide
aliases:
  - g
custom:
  ok: true
wiki:
  documentId: doc_1
  versionCode: 1.0.0
  locale: zh-CN
  publishState: published
---
Hello
`;
    const unified = obsidianToUnified({
      markdown: md,
      localPath: "技术文档/guide.md",
      pathMapper: mapper,
      siteId: "wiki-main",
    });
    expect(unified.ok).toBe(true);
    if (!unified.ok) return;

    const a = unifiedToWikiJs(unified.value);
    const b = unifiedToWikiJs(unified.value);
    expect(a.ok && b.ok).toBe(true);
    if (!a.ok || !b.ok) return;
    expect(a.value).toEqual(b.value);
    expect(a.value.title).toBe("Guide");
    expect(a.value.path).toBe("/docs/guide");
    expect(a.value.locale).toBe("zh-CN");

    const decoded = decodeMetadataBlock(a.value.content);
    expect(decoded.status).toBe("ok");
    expect(decoded.properties).toMatchObject({
      title: "Guide",
      aliases: ["g"],
      custom: { ok: true },
    });
    // plugin fields must not appear as user properties
    expect(decoded.properties).not.toHaveProperty("documentId");
    expect(a.value.content).toContain("Hello");
  });
});
