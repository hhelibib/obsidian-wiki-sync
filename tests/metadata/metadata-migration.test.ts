import { describe, expect, it } from "vitest";
import { classifyFrontmatter } from "../../src/metadata/frontmatter-parser";
import {
  applyPluginPropertyFill,
  newDocumentNeedsLegacyPaths,
  planPluginPropertyFill,
  planPluginPropertyFillFromMarkdown,
} from "../../src/metadata/metadata-migration";

describe("plugin property migration / fill", () => {
  it("compatibility-reads wikiPath/wikiTitle and does not require them for new docs", () => {
    const classified = classifyFrontmatter(`---
title: New
wiki:
  documentId: doc_new
  versionCode: 1.0.0
  locale: zh-CN
  publishState: published
---
`);
    expect(newDocumentNeedsLegacyPaths(classified)).toBe(false);
    expect(classified.wiki.legacyPath).toBeUndefined();
  });

  it("marks legacyPathMismatch when mapped path differs", () => {
    const classified = classifyFrontmatter(`---
wikiPath: /old/path
wiki:
  documentId: doc_1
  versionCode: 1.0.0
  locale: zh-CN
---
`);
    const fill = planPluginPropertyFill(classified, {
      mappedRemotePath: "/docs/new",
      remote: {},
    });
    expect(fill.flags.legacyPathMismatch).toBe(true);
    expect(fill.flags.requiresConfirmation).toBe(true);
    expect(fill.canAutoWrite).toBe(false);
  });

  it("fills safe remote fields but does not forge versionCode", () => {
    const fill = planPluginPropertyFillFromMarkdown(
      `---
title: Remote page
---
`,
      {
        remote: { documentId: "doc_r", locale: "en" },
        defaults: { publishState: "published" },
      },
    );
    expect(fill.wiki.documentId).toBe("doc_r");
    expect(fill.wiki.locale).toBe("en");
    expect(fill.wiki.publishState).toBe("published");
    expect(fill.wiki.versionCode).toBeUndefined();
    expect(fill.flags.needsVersionInitialization).toBe(true);
    expect(fill.diagnostics.some((d) => d.code === "needs-version-initialization")).toBe(true);
  });

  it("does not overwrite a conflicted wiki namespace", () => {
    const fill = planPluginPropertyFillFromMarkdown(
      `---
wiki: bad
---
`,
      { remote: { documentId: "x", versionCode: "1.0.0" } },
    );
    expect(fill.flags.wikiNamespaceConflict).toBe(true);
    expect(fill.canAutoWrite).toBe(false);
    const applied = applyPluginPropertyFill(`---\nwiki: bad\n---\n`, fill);
    expect(applied.ok).toBe(false);
  });

  it("apply fill preserves legacy keys and omits forged version", () => {
    const md = `---
wikiPath: /docs/a
title: T
wiki:
  documentId: doc_1
  locale: zh-CN
---
body
`;
    const fill = planPluginPropertyFillFromMarkdown(md, {
      mappedRemotePath: "/docs/a",
      remote: {},
      defaults: { publishState: "published" },
    });
    expect(fill.flags.needsVersionInitialization).toBe(true);
    expect(fill.canAutoWrite).toBe(true);
    const applied = applyPluginPropertyFill(md, fill);
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;
    const again = classifyFrontmatter(applied.markdown);
    expect(again.legacy.wikiPath).toBe("/docs/a");
    expect(again.wiki.documentId).toBe("doc_1");
    expect(again.wiki.publishState).toBe("published");
    expect(again.wiki.versionCode).toBeUndefined();
    expect(again.obsidian.title).toBe("T");
  });

  it("repeated planning is stable (idempotent view)", () => {
    const md = `---
wiki:
  documentId: doc_1
  versionCode: 2.0.0
  locale: zh-CN
  publishState: published
---
`;
    const a = planPluginPropertyFillFromMarkdown(md, { remote: {} });
    const b = planPluginPropertyFillFromMarkdown(md, { remote: {} });
    expect(a.wiki).toEqual(b.wiki);
    expect(a.flags).toEqual(b.flags);
  });
});
