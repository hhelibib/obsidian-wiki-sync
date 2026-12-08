import { describe, expect, it } from "vitest";
import { applyWikiPluginPatch, classifyFrontmatter } from "../../src/metadata/frontmatter-parser";

describe("classifyFrontmatter", () => {
  it("separates wiki plugin props, obsidian user props, and body", () => {
    const md = `---
title: Guide
aliases:
  - 插件开发
tags:
  - Obsidian
custom:
  reviewed: true
count: 3
flag: false
empty: null
wiki:
  documentId: doc_1
  versionCode: 1.2.0
  locale: zh-CN
  publishState: published
  extraPlugin: keep-me
---
Body text
`;
    const result = classifyFrontmatter(md);
    expect(result.hasFrontmatter).toBe(true);
    expect(result.wiki).toMatchObject({
      documentId: "doc_1",
      versionCode: "1.2.0",
      locale: "zh-CN",
      publishState: "published",
    });
    expect(result.wikiUnknown).toEqual({ extraPlugin: "keep-me" });
    expect(result.obsidian).toEqual({
      title: "Guide",
      aliases: ["插件开发"],
      tags: ["Obsidian"],
      custom: { reviewed: true },
      count: 3,
      flag: false,
      empty: null,
    });
    expect(result.body.trim()).toBe("Body text");
    expect(result.wikiConflict).toBe(false);
  });

  it("handles missing frontmatter", () => {
    const result = classifyFrontmatter("just body\n");
    expect(result.hasFrontmatter).toBe(false);
    expect(result.obsidian).toEqual({});
    expect(result.diagnostics.some((d) => d.code === "missing-frontmatter")).toBe(true);
  });

  it("flags invalid YAML and wiki-not-object without wiping body", () => {
    const invalid = classifyFrontmatter("---\n[\n---\nkeep\n");
    expect(invalid.diagnostics.some((d) => d.code === "invalid-frontmatter-yaml")).toBe(true);
    expect(invalid.wikiConflict).toBe(true);
    expect(invalid.body).toContain("keep");

    const notObj = classifyFrontmatter("---\nwiki: not-an-object\ntags: [a]\n---\nx\n");
    expect(notObj.wikiConflict).toBe(true);
    expect(notObj.diagnostics.some((d) => d.code === "wiki-not-object")).toBe(true);
    expect(notObj.obsidian).toEqual({ tags: ["a"] });
  });

  it("reads legacy fields without treating them as obsidian user props", () => {
    const result = classifyFrontmatter(`---
wikiPath: /docs/old
wikiTitle: Old Title
wiki:
  documentId: doc_2
  locale: zh-CN
title: User Title
---
`);
    expect(result.legacy.wikiPath).toBe("/docs/old");
    expect(result.obsidian.wikiPath).toBeUndefined();
    expect(result.obsidian.title).toBe("User Title");
    expect(result.wiki.legacyPath).toBe("/docs/old");
    expect(result.wiki.legacyTitle).toBe("Old Title");
  });
});

describe("applyWikiPluginPatch", () => {
  it("updates plugin fields without dropping user unknown fields", () => {
    const md = `---
title: T
aliases:
  - a
wiki:
  documentId: doc_1
  locale: en
  mystery: 1
---
body
`;
    const patched = applyWikiPluginPatch(md, { versionCode: "2.0.0", publishState: "published" });
    expect(patched.ok).toBe(true);
    if (!patched.ok) return;
    const again = classifyFrontmatter(patched.markdown);
    expect(again.wiki.versionCode).toBe("2.0.0");
    expect(again.wiki.documentId).toBe("doc_1");
    expect(again.wikiUnknown.mystery).toBe(1);
    expect(again.obsidian).toMatchObject({ title: "T", aliases: ["a"] });
    expect(again.body.trim()).toBe("body");
  });

  it("refuses to overwrite when wiki is not an object", () => {
    const md = `---
wiki: []
---
`;
    const patched = applyWikiPluginPatch(md, { documentId: "x" });
    expect(patched.ok).toBe(false);
  });
});

