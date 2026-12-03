import { describe, expect, it } from "vitest";
import { lookupCachedAsset, storeCachedAsset } from "../../src/content/assets";
import { pageLinkFromFrontmatter } from "../../src/content/links";
import { publishBlockedReason, transformMarkdown } from "../../src/content/markdown";
import { headingSlug, pageHref } from "../../src/content/paths";
import { extractMarkdownSection, stripMarkdownFrontmatter } from "../../src/content/sections";
import type { AssetRecord } from "../../src/types";

async function convert(
  source: string,
  wiki: Parameters<typeof transformMarkdown>[1] = async (target, heading) => ({
    href: pageHref("zh-CN", target.toLowerCase().replace(/\s+/g, "-"), heading),
    asPageLink: true,
  }),
  local: Parameters<typeof transformMarkdown>[2] = async (href, embed) => ({
    href: `/zh-CN/attachments/${href.split("#")[0]}`,
    media: href.endsWith(".pdf") ? "pdf" : href.match(/\.(png|jpg|gif|webp)$/i) ? "image" : "file",
    title: undefined,
  }),
) {
  return transformMarkdown(source, wiki, local);
}

describe("markdown compatibility", () => {
  it("preserves common markdown structure", async () => {
    const source = [
      "# Title",
      "",
      "- item",
      "  - nested",
      "",
      "> quote",
      "",
      "| A | B |",
      "| --- | --- |",
      "| 1 | 2 |",
      "",
      "- [ ] task",
      "",
      "**bold** and *em*",
    ].join("\n");
    const result = await convert(source);
    expect(result.markdown).toBe(source);
    expect(result.errors).toEqual([]);
  });

  it("does not rewrite link-like syntax in fenced or inline code, including multiple backticks", async () => {
    const source = [
      "```ts",
      "const x = '[[Wiki]]';",
      "![img](a.png)",
      "```",
      "",
      "~~~",
      "[[keep]]",
      "~~~",
      "",
      "Use `` [[tick]] and `code` `` here.",
    ].join("\n");
    const result = await convert(source);
    expect(result.markdown).toContain("```ts\nconst x = '[[Wiki]]';\n![img](a.png)\n```");
    expect(result.markdown).toContain("~~~\n[[keep]]\n~~~");
    expect(result.markdown).toContain("Use `` [[tick]] and `code` `` here.");
    expect(result.markdown).not.toContain("[Wiki](");
  });

  it("converts wiki.path and wikiPath targets, including heading anchors", async () => {
    const result = await transformMarkdown(
      "See [[Other#Installation]] and [also](Other.md#Installation).",
      async (target, heading) => pageLinkFromFrontmatter(
        { wiki: { path: "guides/other", locale: "zh-CN", title: "Other" } },
        "Other.md",
        "Other",
        "zh-CN",
        heading,
      ),
      async (href) => pageLinkFromFrontmatter(
        { wikiPath: "guides/other", wikiLocale: "zh-CN", wikiTitle: "Other" },
        "Other.md",
        "Other",
        "zh-CN",
        href.includes("#") ? href.split("#")[1] : undefined,
      ),
    );
    expect(result.markdown).toContain("[Other](/zh-CN/guides/other#installation)");
    expect(result.markdown).toContain("[also](/zh-CN/guides/other#installation)");
    expect(pageLinkFromFrontmatter({ wikiPath: "Tech/Vue" }, "a.md", "Vue", "en").href).toBe("/en/tech/vue");
    expect(headingSlug("Installation Guide")).toBe("installation-guide");
    expect(headingSlug("安装说明")).toBe(encodeURIComponent("安装说明"));
  });

  it("inlines embedded markdown pages instead of emitting an image", async () => {
    const result = await transformMarkdown(
      "Intro\n\n![[Child#Part]]\n\nOutro",
      async (_target, heading, embed) => {
        if (embed) return { transclusion: heading === "Part" ? "Section body." : "All body." };
        return { href: "/zh-CN/child", asPageLink: true, label: "Child" };
      },
      async () => undefined,
    );
    expect(result.markdown).toBe("Intro\n\nSection body.\n\nOutro");
    expect(result.markdown).not.toContain("![Child]");
  });

  it("extracts a heading section and strips frontmatter", () => {
    const markdown = "---\ntitle: x\n---\n\n# Keep\n\nIntro\n\n## Part\n\nSection body.\n\n## Next\n\nLater\n";
    expect(stripMarkdownFrontmatter(markdown)).not.toContain("title: x");
    expect(extractMarkdownSection(markdown, "Part")).toBe("Section body.");
    expect(extractMarkdownSection(markdown, "Missing")).toBeNull();
  });

  it("renders images as images and PDFs as links or iframe embeds", async () => {
    const result = await convert("![[diagram.png]] and ![[spec.pdf]] and [[spec.pdf]]", async (target, _h, embed) => ({
      href: `/zh-CN/attachments/${target}`,
      media: target.endsWith(".pdf") ? "pdf" : "image",
      label: target,
    }), async () => undefined);
    expect(result.markdown).toContain("![diagram.png](/zh-CN/attachments/diagram.png)");
    expect(result.markdown).toContain('<iframe src="/zh-CN/attachments/spec.pdf"');
    expect(result.markdown).toContain("[spec.pdf](/zh-CN/attachments/spec.pdf)");
    expect(result.markdown).not.toContain("![spec.pdf]");
  });

  it("keeps markdown link titles and destinations with parentheses", async () => {
    const result = await convert('![pic](images/a(1).png "Alt")');
    expect(result.markdown).toBe('![pic](/zh-CN/attachments/images/a(1).png "Alt")');
  });
});

  it("keeps tables, task lists, callouts and mermaid fences without inventing Wiki syntax", async () => {
    const source = [
      "| A | B |",
      "| --- | --- |",
      "| 1 | 2 |",
      "",
      "- [x] done",
      "- [ ] todo",
      "",
      "> [!note] Hint",
      "> body",
      "",
      "```mermaid",
      "graph TD; A-->B;",
      "```",
    ].join("\n");
    const result = await convert(source);
    expect(result.markdown).toContain("| A | B |");
    expect(result.markdown).toContain("- [x] done");
    expect(result.markdown).toContain("> [!note] Hint");
    expect(result.markdown).toContain("```mermaid");
    expect(result.markdown).toContain("graph TD; A-->B;");
    expect(result.warnings).toEqual([]);
  });

describe("attachment cache and failed uploads", () => {
  it("reuses a cached attachment only when site, hash, folder, file name and locale match", () => {
    const assets: Record<string, AssetRecord> = {};
    const record: AssetRecord = {
      localPath: "images/a.png",
      siteId: "site",
      assetId: "asset-1",
      folderPath: "attachments/images",
      fileName: "a.png",
      locale: "zh-CN",
      hash: "abc",
      lastUploadTime: 1,
    };
    storeCachedAsset(assets, record);
    const sameDest = { folderPath: "attachments/images", fileName: "a.png", locale: "zh-CN" };
    expect(lookupCachedAsset(assets, "site", "images/a.png", "abc", sameDest)?.assetId).toBe("asset-1");
    expect(lookupCachedAsset(assets, "site", "copies/a.png", "abc", sameDest)?.assetId).toBe("asset-1");
    expect(lookupCachedAsset(assets, "site", "copies/a.png", "abc", { folderPath: "attachments/other", fileName: "a.png", locale: "zh-CN" })).toBeUndefined();
    expect(lookupCachedAsset(assets, "site", "images/a.png", "other", sameDest)).toBeUndefined();
    expect(lookupCachedAsset(assets, "other-site", "images/a.png", "abc", sameDest)).toBeUndefined();
  });

  it("still accepts a legacy hash:site:hash key when the stored destination matches", () => {
    const assets: Record<string, AssetRecord> = {
      "hash:site:abc": {
        localPath: "images/a.png",
        siteId: "site",
        assetId: "legacy-1",
        folderPath: "attachments/images",
        fileName: "a.png",
        locale: "zh-CN",
        hash: "abc",
        lastUploadTime: 1,
      },
    };
    const dest = { folderPath: "attachments/images", fileName: "a.png", locale: "zh-CN" };
    expect(lookupCachedAsset(assets, "site", "images/moved.png", "abc", dest)?.assetId).toBe("legacy-1");
    expect(lookupCachedAsset(assets, "site", "images/moved.png", "abc", { ...dest, folderPath: "attachments/elsewhere" })).toBeUndefined();
  });

  it("does not treat a failed upload as a publishable rewrite", async () => {
    const result = await transformMarkdown(
      "Here is ![[shot.png]]",
      async () => ({ failed: true, warning: "上传 shot.png 失败" }),
      async () => undefined,
    );
    expect(result.markdown).toBe("Here is ![[shot.png]]");
    expect(publishBlockedReason(result)).toMatch(/已取消发布/);
  });
});
