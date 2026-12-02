import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseMappingConfig } from "../../src/mapping/config";
import { MappingResolver } from "../../src/mapping/resolver";
import type { WikiMappingConfig } from "../../src/types";

const fixture = readFileSync(new URL("../fixtures/wiki-config.yaml", import.meta.url), "utf8");
const documentsFixture = readFileSync(new URL("../fixtures/wiki-config-documents.yaml", import.meta.url), "utf8");

describe("mapping config", () => {
  it("loads the fixture yaml", () => {
    expect(parseMappingConfig(fixture)).toEqual({
      schemaVersion: 1,
      strategy: "hybrid",
      siteId: "example-site",
      defaultLocale: "zh-CN",
      remotePrefix: "docs",
      documents: [],
      rules: [
        { match: "journal/**", strategy: "separate", remotePrefix: "diary", locale: "zh-CN" },
        { match: "notes/**", strategy: "same" },
        { match: "archive/**", strategy: "separate", siteId: "archive-site" },
      ],
    });
  });

  it("loads document collections and accepts site as an alias of siteId", () => {
    expect(parseMappingConfig(documentsFixture)).toEqual({
      schemaVersion: 1,
      strategy: "hybrid",
      siteId: "example-site",
      defaultLocale: "zh-CN",
      documents: [
        { localRoot: "docs/kotlin", remoteRoot: "kotlin", strategy: "separate", version: "2.0", locale: "zh-CN" },
        { localRoot: "journal", remoteRoot: "diary", strategy: "separate", locale: "zh-CN" },
      ],
      rules: [{ match: "special/override.md", strategy: "separate", remotePrefix: "pinned", version: "9" }],
    });
  });

  it("defaults an empty file and rejects an unknown strategy", () => {
    expect(parseMappingConfig("")).toEqual({
      schemaVersion: 1,
      strategy: "same",
      documents: [],
      rules: [],
    });
    expect(() => parseMappingConfig("strategy: sideways\n")).toThrow(/strategy/);
  });
});

describe("mapping resolver", () => {
  const config = parseMappingConfig(fixture);
  const resolver = new MappingResolver(config);

  it("applies same, separate, and explicit wiki paths", () => {
    expect(resolver.resolve({ localPath: "journal/2024/Day Note.md" })).toMatchObject({
      strategy: "separate",
      siteId: "example-site",
      locale: "zh-CN",
      remotePath: "diary/2024/day-note",
      source: "rule",
    });
    expect(resolver.resolve({ localPath: "notes/Vue Notes.md" })).toMatchObject({
      strategy: "same",
      remotePath: "notes/vue-notes",
      locale: "zh-CN",
      source: "rule",
    });
    expect(resolver.resolve({ localPath: "archive/Old_Post.md" })).toMatchObject({
      strategy: "separate",
      siteId: "archive-site",
      remotePath: "docs/old-post",
    });
    expect(resolver.resolve({ localPath: "notes/explicit.md", wikiPath: "Guides/Vue_Notes" })).toMatchObject({
      remotePath: "guides/vue-notes",
      source: "explicit-path",
    });
    expect(resolver.resolve({ localPath: "loose/Page.md" }).remotePath).toBe("loose/page");
  });

  it("lets the note override site and locale", () => {
    expect(
      resolver.resolve({ localPath: "notes/a.md", siteId: "other-site", locale: "en" }),
    ).toMatchObject({ siteId: "other-site", locale: "en", remotePath: "notes/a" });
  });

  it("reports two notes that resolve to the same site, path, and locale", () => {
    const batch = resolver.resolveAll([
      { localPath: "a/one.md", wikiPath: "guides/same" },
      { localPath: "b/two.md", wikiPath: "Guides/Same" },
      { localPath: "notes/ok.md" },
    ]);
    expect(batch.items.map((item) => item.localPath)).toEqual(["notes/ok.md"]);
    expect(batch.conflicts).toEqual([
      {
        siteId: "example-site",
        locale: "zh-CN",
        remotePath: "guides/same",
        localPaths: ["a/one.md", "b/two.md"],
      },
    ]);
  });

  it("does not treat a different locale or site as a conflict", () => {
    const batch = resolver.resolveAll([
      { localPath: "a.md", wikiPath: "guides/same", locale: "en" },
      { localPath: "b.md", wikiPath: "guides/same", locale: "zh-CN" },
      { localPath: "c.md", wikiPath: "guides/same", siteId: "other-site" },
    ]);
    expect(batch.conflicts).toEqual([]);
    expect(batch.items).toHaveLength(3);
  });

  it("matches only the first glob", () => {
    const narrow: WikiMappingConfig = {
      schemaVersion: 1,
      strategy: "same",
      documents: [],
      rules: [
        { match: "notes/*.md", strategy: "separate", remotePrefix: "flat" },
        { match: "notes/**", strategy: "separate", remotePrefix: "nested" },
      ],
    };
    const nested = new MappingResolver(narrow);
    expect(nested.resolve({ localPath: "notes/a.md" }).remotePath).toBe("flat/a");
    expect(nested.resolve({ localPath: "notes/sub/a.md" }).remotePath).toBe("nested/sub/a");
  });

  it("gives per-page rules priority over document collections, and collections over the default strategy", () => {
    const resolverWithDocs = new MappingResolver(parseMappingConfig(documentsFixture));
    expect(resolverWithDocs.resolve({ localPath: "special/override.md" })).toMatchObject({
      source: "rule",
      remotePath: "pinned/override",
      version: "9",
    });
    expect(resolverWithDocs.resolve({ localPath: "docs/kotlin/intro.md" })).toMatchObject({
      source: "collection",
      remotePath: "kotlin/intro",
      version: "2.0",
      locale: "zh-CN",
    });
    expect(resolverWithDocs.resolve({ localPath: "loose/Page.md" })).toMatchObject({
      source: "default",
      remotePath: "loose/page",
      version: "1",
    });
  });
});
