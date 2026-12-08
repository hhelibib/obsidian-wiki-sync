import { describe, expect, it } from "vitest";
import { ConfigPathMapper } from "../../src/mapping/path-mapper";
import { classifyFrontmatter } from "../../src/metadata/frontmatter-parser";
import {
  applyFrontmatterMigration,
  previewFrontmatterMigration,
} from "../../src/metadata/frontmatter-migration-preview";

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

describe("frontmatter migration preview/apply", () => {
  it("migrates safe fields and preserves legacy wikiPath by default", () => {
    const md = `---
title: A
wikiPath: /docs/a
wiki:
  documentId: doc_a
  locale: zh-CN
---
body
`;
    const preview = previewFrontmatterMigration({
      files: [{ localPath: "技术文档/a.md", markdown: md }],
      pathMapper: mapper,
      siteId: "wiki-main",
      defaults: { publishState: "published" },
    });
    expect(preview.items[0].action).toBe("migrate");
    const applied = applyFrontmatterMigration({
      markdown: md,
      mappedRemotePath: "/docs/a",
      defaults: { publishState: "published" },
    });
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;
    const classified = classifyFrontmatter(applied.markdown);
    expect(classified.legacy.wikiPath).toBe("/docs/a");
    expect(classified.wiki.publishState).toBe("published");
    expect(classified.wiki.versionCode).toBeUndefined();
    expect(classified.obsidian.title).toBe("A");
  });

  it("requires confirmation on legacy path mismatch", () => {
    const md = `---
wikiPath: /old
wiki:
  documentId: doc_1
  versionCode: 1.0.0
  locale: zh-CN
---
`;
    const preview = previewFrontmatterMigration({
      files: [{ localPath: "技术文档/a.md", markdown: md }],
      pathMapper: mapper,
      siteId: "wiki-main",
    });
    expect(preview.items[0].action).toBe("confirm-required");
    expect(applyFrontmatterMigration({ markdown: md, mappedRemotePath: "/docs/a" }).ok).toBe(false);
    const confirmed = applyFrontmatterMigration({
      markdown: md,
      mappedRemotePath: "/docs/a",
      confirm: true,
    });
    expect(confirmed.ok).toBe(true);
    if (!confirmed.ok) return;
    expect(classifyFrontmatter(confirmed.markdown).legacy.wikiPath).toBe("/old");
  });

  it("blocks wiki namespace conflicts", () => {
    const md = `---
wiki: []
---
`;
    expect(
      previewFrontmatterMigration({
        files: [{ localPath: "技术文档/x.md", markdown: md }],
        pathMapper: mapper,
        siteId: "wiki-main",
      }).items[0].action,
    ).toBe("blocked");
    expect(applyFrontmatterMigration({ markdown: md, confirm: true }).ok).toBe(false);
  });
});
