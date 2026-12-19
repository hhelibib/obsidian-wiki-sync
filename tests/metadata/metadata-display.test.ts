import { describe, expect, it } from "vitest";
import { decodeMetadataBlock, encodeMetadataBlock } from "../../src/metadata/metadata-codec";
import {
  DISPLAY_COMMENT_START,
  renderMetadataDisplay,
  stripMetadataDisplay,
  upsertMetadataDisplay,
} from "../../src/metadata/metadata-display";
import { ConfigPathMapper } from "../../src/mapping/path-mapper";
import { obsidianToUnified } from "../../src/transformer/obsidian-to-unified";
import { unifiedToWikiJs } from "../../src/transformer/unified-to-wikijs";
import { wikiJsToUnified } from "../../src/transformer/wikijs-to-unified";

describe("metadata display layer (07 §6.4)", () => {
  it("renders display from machine properties", () => {
    const display = renderMetadataDisplay({ aliases: ["a"], tags: ["t"], custom: { ok: true } });
    expect(display).toContain(DISPLAY_COMMENT_START);
    expect(display).toContain("<details>");
    expect(display).toContain("aliases");
    expect(display).toContain("a");
    expect(display).toContain("tags");
  });

  it("strip removes display and decode ignores display-only content", () => {
    const block = encodeMetadataBlock({ title: "T", score: 1 });
    const display = renderMetadataDisplay({ title: "T", score: 1 });
    const md = block + "\n\n" + display + "\n\nBody\n";
    const stripped = stripMetadataDisplay(md);
    expect(stripped.hadDisplay).toBe(true);
    expect(stripped.content).not.toContain(DISPLAY_COMMENT_START);
    expect(stripped.content).toContain("Body");
    const decoded = decodeMetadataBlock(stripped.content);
    expect(decoded.status).toBe("ok");
    expect(decoded.properties).toEqual({ title: "T", score: 1 });
  });

  it("editing only the display layer does not change decoded properties", () => {
    const block = encodeMetadataBlock({ title: "Keep", flag: true });
    const original = upsertMetadataDisplay(block + "\n\nHello\n", { title: "Keep", flag: true });
    const before = decodeMetadataBlock(stripMetadataDisplay(original).content);
    // Mutate display table text only
    const edited = original.replace("| title | Keep |", "| title | HACKED |");
    expect(edited).not.toEqual(original);
    const after = decodeMetadataBlock(stripMetadataDisplay(edited).content);
    expect(after.status).toBe("ok");
    expect(after.properties).toEqual(before.properties);
    expect(after.properties).toMatchObject({ title: "Keep", flag: true });
  });

  it("upsert regenerates display from properties (discards display-only edits)", () => {
    const block = encodeMetadataBlock({ a: 1 });
    const once = upsertMetadataDisplay(block, { a: 1 });
    const hacked = once.replace("| a | 1 |", "| a | 999 |");
    const restored = upsertMetadataDisplay(hacked, { a: 1 });
    expect(restored).toContain("| a | 1 |");
    expect(restored).not.toContain("| a | 999 |");
  });

  it("push path emits display and pull ignores display-only edits", () => {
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
    const md = `---
title: Guide
aliases:
  - g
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
    const wiki = unifiedToWikiJs(unified.value);
    expect(wiki.ok).toBe(true);
    if (!wiki.ok) return;
    expect(wiki.value.content).toContain(DISPLAY_COMMENT_START);
    expect(wiki.value.content).toContain("<details>");

    const hacked = wiki.value.content.replace(
      /\| aliases \|[^|]+\|/,
      "| aliases | HACKED |",
    );
    const pull = wikiJsToUnified({
      content: hacked,
      remotePath: wiki.value.path,
      siteId: "wiki-main",
      pathMapper: mapper,
      title: wiki.value.title,
      locale: wiki.value.locale,
      remoteWiki: {
        documentId: "doc_1",
        versionCode: "1.0.0",
        locale: "zh-CN",
        publishState: "published",
      },
    });
    expect(pull.ok).toBe(true);
    if (!pull.ok) return;
    expect(pull.value.frontmatter.obsidian.aliases).toEqual(["g"]);
    expect(pull.value.body.trim()).toBe("Hello");
  });
});
