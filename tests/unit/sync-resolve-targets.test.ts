import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseMappingConfig } from "../../src/mapping/config";
import { buildMappingPreview } from "../../src/mapping/preview";
import { applyMappingDefaults } from "../../src/mapping/vault";
import { decideSync } from "../../src/sync/planner";
import { groupTargetsBySite, resolveSyncTargets } from "../../src/sync/resolve-targets";
import { DEFAULT_MAPPING_CONFIG } from "../../src/types";

const documentsFixture = readFileSync(new URL("../fixtures/wiki-config-documents.yaml", import.meta.url), "utf8");
const rulesFixture = readFileSync(new URL("../fixtures/wiki-config.yaml", import.meta.url), "utf8");

describe("resolveSyncTargets", () => {
  const documentsConfig = parseMappingConfig(documentsFixture);
  const rulesConfig = parseMappingConfig(rulesFixture);

  it("resolves a collection note without a frontmatter path and includes it in the sync plan", () => {
    const resolved = resolveSyncTargets(
      [
        { localPath: "docs/kotlin/intro.md", frontmatter: {} },
        { localPath: "notes/ignored.md", frontmatter: { title: "No path" } },
      ],
      documentsConfig,
    );
    expect(resolved.skippedCount).toBe(1);
    expect(resolved.targets).toHaveLength(1);
    expect(resolved.targets[0]).toMatchObject({
      localPath: "docs/kotlin/intro.md",
      remotePath: "kotlin/intro",
      siteId: "example-site",
      locale: "zh-CN",
      version: "2.0",
      documentId: "path:kotlin/intro",
      source: "collection",
    });
    expect(resolved.targets[0].issue).toBeUndefined();
  });

  it("resolves a rule match without a frontmatter path", () => {
    const resolved = resolveSyncTargets([{ localPath: "journal/2024/Day Note.md", frontmatter: {} }], rulesConfig);
    expect(resolved.targets[0]).toMatchObject({
      remotePath: "diary/2024/day-note",
      siteId: "example-site",
      locale: "zh-CN",
      source: "rule",
    });
  });

  it("keeps an explicit wikiPath ahead of collection and rule mapping", () => {
    const resolved = resolveSyncTargets(
      [
        {
          localPath: "docs/kotlin/intro.md",
          frontmatter: { wikiPath: "Guides/Vue_Notes", wikiLocale: "en" },
        },
        {
          localPath: "journal/2024/Day Note.md",
          frontmatter: { wiki: { path: "pinned/journal-day" } },
        },
      ],
      documentsConfig,
    );
    expect(resolved.targets).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          localPath: "docs/kotlin/intro.md",
          remotePath: "guides/vue-notes",
          locale: "en",
          source: "explicit-path",
        }),
        expect.objectContaining({
          localPath: "journal/2024/Day Note.md",
          remotePath: "pinned/journal-day",
          source: "explicit-path",
        }),
      ]),
    );
  });

  it("groups ready targets by their mapped siteId and does not collapse them onto one settings site", () => {
    const config = applyMappingDefaults(rulesConfig, { siteId: "setting-site", locale: "en" });
    const resolved = resolveSyncTargets(
      [
        { localPath: "notes/Vue Notes.md", frontmatter: {} },
        { localPath: "archive/Old_Post.md", frontmatter: {} },
        { localPath: "journal/2024/Day Note.md", frontmatter: {} },
      ],
      config,
    );
    expect(resolved.targets.map((item) => item.siteId).sort()).toEqual(["archive-site", "example-site", "example-site"]);
    const groups = groupTargetsBySite(resolved.targets);
    expect([...groups.keys()].sort()).toEqual(["archive-site", "example-site"]);
    expect(groups.get("archive-site")?.map((item) => item.localPath)).toEqual(["archive/Old_Post.md"]);
    expect(groups.get("example-site")?.map((item) => item.localPath)).toEqual([
      "notes/Vue Notes.md",
      "journal/2024/Day Note.md",
    ]);
    expect(groups.has("setting-site")).toBe(false);
  });

  it("produces the same ready plan as mapping preview", () => {
    const notes = [
      { localPath: "docs/kotlin/intro.md", frontmatter: {} },
      { localPath: "a/one.md", frontmatter: { wikiPath: "guides/same" } },
      { localPath: "b/two.md", frontmatter: { wiki: { path: "Guides/Same" } } },
      { localPath: "notes/ignored.md", frontmatter: { title: "No path" } },
    ];
    const preview = buildMappingPreview(notes, documentsConfig);
    const resolved = resolveSyncTargets(notes, documentsConfig);
    expect(preview.items.map(planFields)).toEqual(resolved.targets.map(planFields));
    expect(preview.conflicts).toEqual(resolved.conflicts);
    expect(preview.skippedCount).toBe(resolved.skippedCount);
  });

  it("flags mapping conflicts, missing paths, missing sites, and overlong paths before a write", () => {
    const conflicts = resolveSyncTargets(
      [
        { localPath: "a/one.md", frontmatter: { wikiPath: "guides/same" } },
        { localPath: "b/two.md", frontmatter: { wikiPath: "Guides/Same" } },
      ],
      documentsConfig,
    );
    expect(conflicts.targets).toEqual([]);
    expect(conflicts.blocked.every((item) => item.issue === "mapping-conflict")).toBe(true);

    const missingPath = resolveSyncTargets([{ localPath: "docs/kotlin/blank.md", frontmatter: { wikiPath: "/" } }], documentsConfig);
    // An explicit slash stays in scope but normalizes to an empty remote path.
    expect(missingPath.rows[0]?.issue).toBe("missing-path");

    const missingSite = resolveSyncTargets(
      [{ localPath: "notes/legacy.md", frontmatter: { wikiPath: "Tech/Vue_Notes" } }],
      DEFAULT_MAPPING_CONFIG,
    );
    expect(missingSite.blocked[0]).toMatchObject({ issue: "missing-site", remotePath: "tech/vue-notes" });

    const longPath = `guides/${"a".repeat(255)}`;
    const tooLong = resolveSyncTargets([{ localPath: "notes/long.md", frontmatter: { wikiPath: longPath } }], documentsConfig);
    expect(tooLong.blocked[0]?.issue).toBe("path-too-long");
    expect(tooLong.targets).toEqual([]);
  });

  it("accepts a path hint so version publish can resolve a note without frontmatter path", () => {
    const resolved = resolveSyncTargets(
      [{ localPath: "export/chapter.md", frontmatter: {}, pathHint: "guides/chapter" }],
      applyMappingDefaults(DEFAULT_MAPPING_CONFIG, { siteId: "setting-site", locale: "zh-CN" }),
    );
    expect(resolved.targets[0]).toMatchObject({
      localPath: "export/chapter.md",
      remotePath: "guides/chapter",
      siteId: "setting-site",
      source: "explicit-path",
    });
  });

  it("still applies conflict baseline protection to a mapping-resolved target", () => {
    const resolved = resolveSyncTargets([{ localPath: "docs/kotlin/intro.md", frontmatter: {} }], documentsConfig);
    const target = resolved.targets[0];
    const plan = decideSync({
      identity: target.identity,
      localPath: target.localPath,
      remotePath: target.remotePath,
      localHash: "local-new",
      remoteHash: "remote-new",
      remoteExists: true,
      baseline: {
        lastSyncedLocalHash: "local-old",
        lastSyncedRemoteHash: "remote-new",
        lastSyncedAt: 10,
        remotePageId: "page-1",
      },
      previousStatus: "conflict",
    });
    expect(plan).toMatchObject({ action: "conflict", reason: "unresolved-pending" });
    expect(plan.action).not.toBe("update");
  });
});

function planFields(item: { localPath: string; remotePath: string; siteId: string; locale: string; version: string; source: string }) {
  return {
    localPath: item.localPath,
    remotePath: item.remotePath,
    siteId: item.siteId,
    locale: item.locale,
    version: item.version,
    source: item.source,
  };
}
