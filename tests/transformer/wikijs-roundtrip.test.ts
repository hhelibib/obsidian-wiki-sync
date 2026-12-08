import { describe, expect, it } from "vitest";
import { ConfigPathMapper } from "../../src/mapping/path-mapper";
import { classifyFrontmatter } from "../../src/metadata/frontmatter-parser";
import { encodeMetadataBlock } from "../../src/metadata/metadata-codec";
import { obsidianToUnified } from "../../src/transformer/obsidian-to-unified";
import { unifiedToObsidian } from "../../src/transformer/unified-to-obsidian";
import { unifiedToWikiJs } from "../../src/transformer/unified-to-wikijs";
import { wikiJsToUnified } from "../../src/transformer/wikijs-to-unified";
import { passthroughObsidianSyntax } from "../../src/transformer/obsidian-syntax";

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

describe("Wiki.js ↔ Obsidian round-trip", () => {
  it("restores user properties and fills safe wiki fields", () => {
    const local = `---
title: Round
aliases:
  - r
flag: true
wiki:
  documentId: doc_rt
  versionCode: 3.1.0
  locale: zh-CN
  publishState: published
---
Body line
`;
    const push = obsidianToUnified({
      markdown: local,
      localPath: "技术文档/round.md",
      pathMapper: mapper,
      siteId: "wiki-main",
    });
    expect(push.ok).toBe(true);
    if (!push.ok) return;
    const wiki = unifiedToWikiJs(push.value);
    expect(wiki.ok).toBe(true);
    if (!wiki.ok) return;

    const pull = wikiJsToUnified({
      content: wiki.value.content,
      remotePath: wiki.value.path,
      siteId: "wiki-main",
      pathMapper: mapper,
      title: wiki.value.title,
      locale: wiki.value.locale,
      remoteWiki: {
        documentId: "doc_rt",
        versionCode: "3.1.0",
        locale: "zh-CN",
        publishState: "published",
      },
    });
    expect(pull.ok).toBe(true);
    if (!pull.ok) return;
    expect(pull.value.frontmatter.obsidian).toMatchObject({
      title: "Round",
      aliases: ["r"],
      flag: true,
    });
    expect(pull.value.body.trim()).toBe("Body line");

    const note = unifiedToObsidian(pull.value);
    expect(note.ok).toBe(true);
    if (!note.ok) return;
    expect(note.value.localPath).toBe("技术文档/round.md");
    const classified = classifyFrontmatter(note.value.markdown);
    expect(classified.wiki.documentId).toBe("doc_rt");
    expect(classified.wiki.versionCode).toBe("3.1.0");
    expect(classified.obsidian.aliases).toEqual(["r"]);
  });

  it("marks needsVersionInitialization when remote has no versionCode", () => {
    const content = `${encodeMetadataBlock({ title: "New", tags: ["t"] })}\n\nx\n`;
    const pull = wikiJsToUnified({
      content,
      remotePath: "/docs/new",
      siteId: "wiki-main",
      pathMapper: mapper,
      title: "New",
      remoteWiki: { documentId: "doc_new", locale: "zh-CN" },
    });
    expect(pull.ok).toBe(true);
    if (!pull.ok) return;
    expect(pull.value.flags.needsVersionInitialization).toBe(true);
    expect(pull.value.frontmatter.wiki.versionCode).toBeUndefined();

    const note = unifiedToObsidian(pull.value);
    expect(note.ok).toBe(true);
    if (!note.ok) return;
    expect(classifyFrontmatter(note.value.markdown).wiki.versionCode).toBeUndefined();
  });

  it("blocks identity conflict when local documentId differs", () => {
    const remote = wikiJsToUnified({
      content: "Hello only",
      remotePath: "/docs/clash",
      siteId: "wiki-main",
      pathMapper: mapper,
      title: "Clash",
      remoteWiki: { documentId: "doc_remote", versionCode: "1.0.0", locale: "zh-CN" },
      existingLocalMarkdown: `---
wiki:
  documentId: doc_local
  versionCode: 1.0.0
  locale: zh-CN
---
local
`,
    });
    expect(remote.ok).toBe(false);
    if (remote.ok) return;
    expect(remote.code).toBe("identity-conflict");
    const blocked = remote.partial ? unifiedToObsidian(remote.partial) : { ok: false as const };
    expect(blocked.ok).toBe(false);
  });

  it("P1 syntax transformer converts wiki-links (090-034)", () => {
    const result = passthroughObsidianSyntax("See [[Page]] and ![[shot.png]]");
    expect(result.transformed).toBe(true);
    expect(result.content).toContain("[Page](/Page)");
    expect(result.content).toContain("![shot.png](attachments/shot.png)");
  });
});
