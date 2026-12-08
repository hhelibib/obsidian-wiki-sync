import { describe, expect, it } from "vitest";
import {
  convertObsidianSyntaxForWikiJs,
  convertWikiJsSyntaxForObsidian,
} from "../../src/transformer/obsidian-syntax";
import { findWikiLinks, isAttachmentTarget, parseWikiLinkBody } from "../../src/transformer/markdown-links";
import { ConfigPathMapper } from "../../src/mapping/path-mapper";
import { obsidianToUnified } from "../../src/transformer/obsidian-to-unified";
import { unifiedToWikiJs } from "../../src/transformer/unified-to-wikijs";

describe("parseWikiLinkBody / findWikiLinks", () => {
  it("parses alias, heading, and size hint", () => {
    expect(parseWikiLinkBody("Folder/Note#Heading|Label")).toEqual({
      target: "Folder/Note",
      heading: "Heading",
      alias: "Label",
      sizeHint: undefined,
    });
    expect(parseWikiLinkBody("pic.png|100")).toMatchObject({ target: "pic.png", sizeHint: "100" });
    expect(isAttachmentTarget("a/b.png")).toBe(true);
    expect(isAttachmentTarget("note")).toBe(false);
  });

  it("finds embeds and links", () => {
    const links = findWikiLinks("See [[Page]] and ![[img.png]]");
    expect(links).toHaveLength(2);
    expect(links[0].embed).toBe(false);
    expect(links[1].embed).toBe(true);
  });
});

describe("convertObsidianSyntaxForWikiJs", () => {
  it("converts page links and image embeds; leaves fences alone", () => {
    const input = [
      "Hello [[Docs/Guide|Guide]] and [[Other#Sec]].",
      "![[shot.png|alt text]]",
      "```",
      "[[kept-in-fence]]",
      "```",
      "plain markdown [ok](/x)",
    ].join("\n");
    const result = convertObsidianSyntaxForWikiJs(input);
    expect(result.transformed).toBe(true);
    expect(result.content).toContain("[Guide](/Docs/Guide)");
    expect(result.content).toContain("[Other](/Other#sec)");
    expect(result.content).toContain("![alt text](attachments/shot.png)");
    expect(result.content).toContain("[[kept-in-fence]]");
    expect(result.content).toContain("[ok](/x)");
  });

  it("keeps sized embeds as-is with diagnostic", () => {
    const result = convertObsidianSyntaxForWikiJs("![[x.png|120]]");
    expect(result.content).toBe("![[x.png|120]]");
    expect(result.diagnostics.some((d) => d.message.includes("unsupported sized embed"))).toBe(true);
  });

  it("round-trips page links through reverse converter", () => {
    const forward = convertObsidianSyntaxForWikiJs("See [[Alpha/Beta|My Label]]");
    expect(forward.content).toContain("[My Label](/Alpha/Beta)");
    const back = convertWikiJsSyntaxForObsidian(forward.content);
    expect(back.content).toContain("[[Alpha/Beta|My Label]]");
  });
});

describe("unifiedToWikiJs applies syntax conversion", () => {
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

  it("rewrites wiki-links in body while keeping metadata block", () => {
    const md = `---
title: Guide
wiki:
  documentId: doc_1
  versionCode: 1.0.0
  locale: zh-CN
---
See [[技术文档/other|Other]] and ![[diagram.png]].
`;
    const unified = obsidianToUnified({
      markdown: md,
      localPath: "技术文档/guide.md",
      pathMapper: mapper,
      siteId: "wiki-main",
    });
    expect(unified.ok).toBe(true);
    if (!unified.ok) return;
    const out = unifiedToWikiJs(unified.value);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.value.content).toContain("[Other](/技术文档/other)");
    expect(out.value.content).toContain("![diagram.png](attachments/diagram.png)");
    expect(out.value.content).toContain("obsidian-wiki-sync-metadata");
  });
});
