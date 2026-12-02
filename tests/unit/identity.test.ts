import { readFileSync } from "node:fs";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";
import { buildDocumentIdentity, migrateLegacyFrontmatter, parseDocumentIdentity } from "../../src/types/identity";

describe("document identity", () => {
  it("parses a complete identity and rejects incomplete ones", () => {
    expect(
      parseDocumentIdentity({
        documentId: "doc-1",
        version: "3",
        locale: "zh-CN",
        pageKey: "doc-1/3/zh-CN",
      }),
    ).toEqual({
      documentId: "doc-1",
      version: "3",
      locale: "zh-CN",
      pageKey: "doc-1/3/zh-CN",
    });
    expect(parseDocumentIdentity({ documentId: "doc-1", version: "3", locale: "", pageKey: "key" })?.locale).toBe("");
    expect(parseDocumentIdentity({ documentId: "doc-1", version: "3", pageKey: "key" })).toBeNull();
    expect(parseDocumentIdentity(null)).toBeNull();
  });

  it("migrates legacy frontmatter into wiki fields without dropping an explicit wiki object", () => {
    const meta = migrateLegacyFrontmatter({
      wikiPath: "old/path",
      wikiTitle: "Legacy title",
      wikiLocale: "zh",
      wikiDescription: "Legacy description",
      wikiTags: ["Old"],
      title: "Fallback title",
      wiki: { path: "new/path", version: 2, documentId: "doc-9", locale: "zh-CN", pageKey: "custom-key" },
    });
    expect(meta).toMatchObject({
      path: "new/path",
      title: "Legacy title",
      locale: "zh-CN",
      description: "Legacy description",
      documentId: "doc-9",
      version: "2",
      pageKey: "custom-key",
      tags: ["Old"],
    });

    expect(buildDocumentIdentity(meta)).toEqual({
      documentId: "doc-9",
      version: "2",
      locale: "zh-CN",
      pageKey: "custom-key",
    });
  });

  it("derives an identity from a legacy path", () => {
    const meta = migrateLegacyFrontmatter({
      wikiPath: "Tech/Vue_Notes",
      wikiTitle: "Vue",
      wikiPublished: false,
    });
    expect(meta.path).toBe("Tech/Vue_Notes");
    expect(meta.title).toBe("Vue");
    expect(meta.publishState).toBe("draft");
    expect(buildDocumentIdentity(meta, "zh-CN")).toEqual({
      documentId: "path:tech/vue-notes",
      version: "1",
      locale: "zh-CN",
      pageKey: "path:tech/vue-notes/1/zh-CN",
    });
  });

  it("reads wiki.status and lets publishState win", () => {
    expect(migrateLegacyFrontmatter({ wiki: { status: "draft" } }).publishState).toBe("draft");
    expect(
      migrateLegacyFrontmatter({ wiki: { status: "draft", publishState: "published" } }).publishState,
    ).toBe("published");
  });

  it("reads the sanitized local page fixture", () => {
    const markdown = readFileSync(new URL("../fixtures/local-page.md", import.meta.url), "utf8");
    const meta = migrateLegacyFrontmatter(frontmatter(markdown));
    expect(meta).toMatchObject({
      path: "guides/example",
      title: "Example Page",
      locale: "zh-CN",
      description: "A sanitized example",
      tags: ["Guide"],
    });
    expect(buildDocumentIdentity(meta)?.documentId).toBe("path:guides/example");
  });
});

function frontmatter(markdown: string): Record<string, unknown> {
  const match = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) throw new Error("fixture missing frontmatter");
  const parsed = parse(match[1]);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("fixture frontmatter is not a map");
  return parsed as Record<string, unknown>;
}
