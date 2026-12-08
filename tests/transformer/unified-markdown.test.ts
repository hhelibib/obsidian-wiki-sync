import { describe, expect, it } from "vitest";
import { createUnifiedMarkdown, derivePageTitle } from "../../src/transformer/unified-markdown";
import type { ResolvedPath } from "../../src/types/mapping-v2";

const resolved: ResolvedPath = {
  siteId: "wiki-main",
  mappingId: "docs",
  localPath: "技术文档/intro.md",
  remotePath: "/docs/intro",
  relativePath: "intro.md",
  pageKey: "wiki-main:/docs/intro:zh-CN",
  locale: "zh-CN",
};

describe("UnifiedMarkdown model", () => {
  it("keeps obsidian props and wiki page fields independent", () => {
    const unified = createUnifiedMarkdown({
      wiki: { documentId: "doc_1", versionCode: "1.0.0", locale: "zh-CN", publishState: "published" },
      obsidian: { title: "Intro", tags: ["a"], custom: { n: 1 } },
      body: "Hello",
      wikiPage: { title: "Intro", path: "/docs/intro", locale: "zh-CN", pageId: "p1" },
      resolvedPath: resolved,
      sourceFormat: "obsidian",
    });
    expect(unified.frontmatter.obsidian.custom).toEqual({ n: 1 });
    expect(unified.wikiPage.pageId).toBe("p1");
    expect(unified.frontmatter.obsidian).not.toHaveProperty("documentId");
    expect(unified.flags.needsVersionInitialization).toBe(false);
    expect(unified.resolvedPath.mappingId).toBe("docs");
  });

  it("flags missing versionCode / documentId", () => {
    const unified = createUnifiedMarkdown({
      wiki: { locale: "en" },
      obsidian: {},
      body: "",
      wikiPage: { title: "X", path: "/x", locale: "en" },
      resolvedPath: resolved,
      sourceFormat: "wikijs",
    });
    expect(unified.flags.needsVersionInitialization).toBe(true);
    expect(unified.flags.needsDocumentId).toBe(true);
  });

  it("derives title from filename when missing", () => {
    expect(derivePageTitle({}, "docs/Hello World.md")).toBe("Hello World");
    expect(derivePageTitle({ title: " Explicit " }, "docs/x.md")).toBe("Explicit");
  });
});
