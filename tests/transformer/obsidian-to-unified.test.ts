import { describe, expect, it } from "vitest";
import { ConfigPathMapper } from "../../src/mapping/path-mapper";
import { obsidianToUnified } from "../../src/transformer/obsidian-to-unified";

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

describe("obsidianToUnified", () => {
  it("prepares push without wikiPath/wikiTitle", () => {
    const md = `---
title: 部署指南
aliases:
  - deploy
tags:
  - ops
count: 2
wiki:
  documentId: doc_1
  versionCode: 1.2.0
  locale: zh-CN
  publishState: published
---
正文
`;
    const result = obsidianToUnified({
      markdown: md,
      localPath: "技术文档/advanced/deployment.md",
      pathMapper: mapper,
      siteId: "wiki-main",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.wikiPage.path).toBe("/docs/advanced/deployment");
    expect(result.value.wikiPage.title).toBe("部署指南");
    expect(result.value.frontmatter.obsidian).toMatchObject({
      title: "部署指南",
      aliases: ["deploy"],
      tags: ["ops"],
      count: 2,
    });
    expect(result.value.frontmatter.wiki.documentId).toBe("doc_1");
    expect(result.value.body.trim()).toBe("正文");
  });

  it("fails closed when mapping misses", () => {
    const result = obsidianToUnified({
      markdown: "---\ntitle: X\n---\n",
      localPath: "other/x.md",
      pathMapper: mapper,
      siteId: "wiki-main",
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("mapping-failed");
  });
});
