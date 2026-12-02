import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseMarkdownFrontmatter } from "../../src/content/frontmatter";
import { parseMappingConfig } from "../../src/mapping/config";
import { applyMappingDefaults, loadVaultMappingConfig, type VaultTextAdapter } from "../../src/mapping/vault";
import { buildMappingPreview } from "../../src/mapping/preview";
import { DEFAULT_MAPPING_CONFIG, explicitWikiPath, migrateLegacyFrontmatter } from "../../src/types";

const documentsFixture = readFileSync(new URL("../fixtures/wiki-config-documents.yaml", import.meta.url), "utf8");
const versionedPage = readFileSync(new URL("../fixtures/versioned-page.md", import.meta.url), "utf8");
const localPage = readFileSync(new URL("../fixtures/local-page.md", import.meta.url), "utf8");

function memoryAdapter(files: Record<string, string>): VaultTextAdapter {
  return {
    async exists(path) {
      return Object.prototype.hasOwnProperty.call(files, path);
    },
    async read(path) {
      if (!Object.prototype.hasOwnProperty.call(files, path)) throw new Error(`missing ${path}`);
      return files[path];
    },
  };
}

describe("vault mapping config", () => {
  it("loads .wiki-sync/config.yaml through a vault adapter", async () => {
    const loaded = await loadVaultMappingConfig(memoryAdapter({ ".wiki-sync/config.yaml": documentsFixture }));
    expect(loaded.found).toBe(true);
    expect(loaded.path).toBe(".wiki-sync/config.yaml");
    expect(loaded.error).toBeUndefined();
    expect(loaded.config.documents[0]?.localRoot).toBe("docs/kotlin");
  });

  it("falls back to a default config when the file is missing", async () => {
    const loaded = await loadVaultMappingConfig(memoryAdapter({}));
    expect(loaded).toMatchObject({ found: false, path: null, config: DEFAULT_MAPPING_CONFIG });
  });

  it("keeps a parse error off the project file and uses the default config", async () => {
    const loaded = await loadVaultMappingConfig(memoryAdapter({ ".wiki-sync/config.yaml": "strategy: sideways\n" }));
    expect(loaded.found).toBe(true);
    expect(loaded.error).toMatch(/strategy/);
    expect(loaded.config).toEqual(DEFAULT_MAPPING_CONFIG);
  });

  it("fills site and locale from plugin settings only when the project config omits them", () => {
    const filled = applyMappingDefaults(DEFAULT_MAPPING_CONFIG, { siteId: "setting-site", locale: "en" });
    expect(filled.siteId).toBe("setting-site");
    expect(filled.defaultLocale).toBe("en");
    const kept = applyMappingDefaults(parseMappingConfig(documentsFixture), { siteId: "setting-site", locale: "en" });
    expect(kept.siteId).toBe("example-site");
    expect(kept.defaultLocale).toBe("zh-CN");
  });
});

describe("mapping preview", () => {
  const config = parseMappingConfig(documentsFixture);

  it("keeps a stable document id when a mapped folder file is moved", () => {
    const frontmatter = {
      wiki: { documentId: "kotlin-intro", locale: "zh-CN" },
    };
    const before = buildMappingPreview([{ localPath: "docs/kotlin/intro.md", frontmatter }], config);
    const after = buildMappingPreview([{ localPath: "docs/kotlin/getting-started/intro.md", frontmatter }], config);

    expect(before.items[0]).toMatchObject({
      remotePath: "kotlin/intro",
      version: "2.0",
      locale: "zh-CN",
      documentId: "kotlin-intro",
      source: "collection",
      status: "mapped",
    });
    expect(after.items[0]).toMatchObject({
      remotePath: "kotlin/getting-started/intro",
      version: "2.0",
      locale: "zh-CN",
      documentId: "kotlin-intro",
      pageKey: "kotlin-intro/2.0/zh-CN",
      source: "collection",
    });
  });

  it("builds identities for versioned locales and does not treat them as a conflict", () => {
    const preview = buildMappingPreview(
      [
        {
          localPath: "docs/kotlin/intro.en.md",
          frontmatter: parseMarkdownFrontmatter(versionedPage),
        },
        {
          localPath: "docs/kotlin/intro.md",
          frontmatter: {
            wiki: { documentId: "kotlin-intro", version: "2.0", locale: "zh-CN", path: "kotlin/intro" },
          },
        },
      ],
      config,
    );
    expect(preview.conflicts).toEqual([]);
    expect(preview.items).toHaveLength(2);
    expect(preview.items.map((item) => item.locale).sort()).toEqual(["en", "zh-CN"]);
    expect(preview.items.every((item) => item.documentId === "kotlin-intro" && item.version === "2.0")).toBe(true);
  });

  it("reports duplicate site + path + locale conflicts as unsyncable", () => {
    const preview = buildMappingPreview(
      [
        { localPath: "a/one.md", frontmatter: { wikiPath: "guides/same" } },
        { localPath: "b/two.md", frontmatter: { wiki: { path: "Guides/Same" } } },
        { localPath: "docs/kotlin/ok.md", frontmatter: {} },
      ],
      config,
    );
    expect(preview.items.map((item) => item.localPath)).toEqual(["docs/kotlin/ok.md"]);
    expect(preview.conflicts).toEqual([
      {
        siteId: "example-site",
        locale: "zh-CN",
        remotePath: "guides/same",
        localPaths: ["a/one.md", "b/two.md"],
      },
    ]);
    expect(preview.rows.filter((row) => row.status === "conflict")).toHaveLength(2);
  });

  it("still resolves legacy wikiPath notes when no project config is present", () => {
    const preview = buildMappingPreview(
      [
        { localPath: "notes/legacy.md", frontmatter: { wikiPath: "Tech/Vue_Notes", wikiLocale: "zh-CN", wikiTitle: "Vue" } },
        { localPath: "notes/ignored.md", frontmatter: { title: "No path" } },
        { localPath: "guides/example.md", frontmatter: parseMarkdownFrontmatter(localPage) },
      ],
      applyMappingDefaults(DEFAULT_MAPPING_CONFIG, { siteId: "setting-site", locale: "en" }),
    );
    expect(preview.skippedCount).toBe(1);
    expect(preview.items).toHaveLength(2);
    expect(preview.items[0]).toMatchObject({
      localPath: "notes/legacy.md",
      remotePath: "tech/vue-notes",
      locale: "zh-CN",
      version: "1",
      documentId: "path:tech/vue-notes",
      source: "explicit-path",
      title: "Vue",
    });
    expect(explicitWikiPath({ wikiPath: "Tech/Vue_Notes" })).toBe("tech/vue-notes");
    expect(explicitWikiPath({ wiki: { path: "Tech/Vue_Notes" } })).toBe("tech/vue-notes");
    expect(explicitWikiPath({ title: "No path" })).toBe("");
  });

  it("reads nested wiki.status without rewriting the note", () => {
    const meta = migrateLegacyFrontmatter(parseMarkdownFrontmatter(versionedPage));
    expect(meta).toMatchObject({
      documentId: "kotlin-intro",
      version: "2.0",
      locale: "en",
      path: "kotlin/intro",
      title: "Kotlin Introduction",
      publishState: "draft",
    });
  });
});
