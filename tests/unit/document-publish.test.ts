import { describe, expect, it } from "vitest";
import { applyVersionPublishResult, notesForVersionPublish, versionPublishSucceeded } from "../../src/documents/publish";
import { inspectVersionNotes, removeMissingVersionPages, validateVersionManifest } from "../../src/documents/integrity";
import { parseDocumentManifest } from "../../src/documents/manifest";
import { archiveVersion } from "../../src/documents/status";
import type { SyncItemResult } from "../../src/types/sync";

function manifest() {
  return parseDocumentManifest(`documentId: kotlin
defaultVersion: "2.2"
sourceLocale: zh-CN
locales: [zh-CN, en]
versions:
  - id: "2.2"
    status: active
    createdAt: 1
    locales:
      zh-CN: { stale: false, publishStatus: published }
      en: { stale: false, publishStatus: published }
    pages:
      - pageKey: kotlin/2.2/intro
        locales:
          zh-CN:
            localPath: docs/kotlin/2.2/zh-CN/intro.md
            remotePath: kotlin/2.2/intro
            stale: false
          en:
            localPath: docs/kotlin/2.2/en/intro.md
            remotePath: kotlin/2.2/intro
            stale: false
  - id: "2.3"
    status: draft
    createdAt: 2
    copiedFrom: "2.2"
    locales:
      zh-CN: { stale: false, publishStatus: unpublished }
      en: { stale: false, publishStatus: unpublished }
    pages:
      - pageKey: kotlin/2.3/intro
        locales:
          zh-CN:
            localPath: docs/kotlin/2.3/zh-CN/intro.md
            remotePath: kotlin/2.3/intro
            stale: false
          en:
            localPath: docs/kotlin/2.3/en/intro.md
            remotePath: kotlin/2.3/intro
            stale: false
`);
}

const notes = notesForVersionPublish(manifest(), "2.3");

function report(items: SyncItemResult[], ignored = 0) {
  return { items, ignored };
}

describe("version and locale batch publish", () => {
  it("lists notes for every locale of a version", () => {
    expect(notes.map((note) => `${note.locale}:${note.localPath}`)).toEqual([
      "zh-CN:docs/kotlin/2.3/zh-CN/intro.md",
      "en:docs/kotlin/2.3/en/intro.md",
    ]);
    expect(notesForVersionPublish(manifest(), "2.3", ["en"])).toHaveLength(1);
  });

  it("switches defaultVersion only after a successful publish", () => {
    const successItems: SyncItemResult[] = [
      { localPath: "docs/kotlin/2.3/zh-CN/intro.md", wikiPath: "kotlin/2.3/intro", action: "created" },
      { localPath: "docs/kotlin/2.3/en/intro.md", wikiPath: "kotlin/2.3/intro", action: "created" },
    ];
    expect(versionPublishSucceeded(report(successItems))).toBe(true);
    const success = applyVersionPublishResult(manifest(), {
      versionId: "2.3",
      notes,
      report: report(successItems),
      setAsDefault: true,
      sourceLocale: "zh-CN",
      at: 50,
    });
    expect(success.success).toBe(true);
    expect(success.defaultVersionSwitched).toBe(true);
    expect(success.defaultVersion).toBe("2.3");
    expect(success.previousDefaultVersion).toBe("2.2");
    expect(success.manifest.defaultVersion).toBe("2.3");
    expect(success.manifest.pendingDefaultVersion).toBeUndefined();
    expect(success.locales.map((locale) => locale.locale + ":" + locale.publishStatus)).toEqual([
      "zh-CN:published",
      "en:published",
    ]);
  });

  it("does not switch defaultVersion when a version publish fails", () => {
    const failedItems: SyncItemResult[] = [
      { localPath: "docs/kotlin/2.3/zh-CN/intro.md", wikiPath: "kotlin/2.3/intro", action: "created" },
      { localPath: "docs/kotlin/2.3/en/intro.md", wikiPath: "kotlin/2.3/intro", action: "error", message: "pages:write denied" },
    ];
    expect(versionPublishSucceeded(report(failedItems))).toBe(false);
    const failed = applyVersionPublishResult(manifest(), {
      versionId: "2.3",
      notes,
      report: report(failedItems),
      setAsDefault: true,
      at: 51,
    });
    expect(failed.success).toBe(false);
    expect(failed.defaultVersionSwitched).toBe(false);
    expect(failed.defaultVersion).toBe("2.2");
    expect(failed.manifest.defaultVersion).toBe("2.2");
    expect(failed.manifest.pendingDefaultVersion).toBe("2.3");
    expect(failed.reason).toBe("publish-failed-default-unchanged");
    expect(failed.locales.find((locale) => locale.locale === "en")?.publishStatus).toBe("failed");
    expect(failed.locales.find((locale) => locale.locale === "zh-CN")?.publishStatus).toBe("published");
  });

  it("treats ignored notes and conflicts as a failed publish", () => {
    expect(versionPublishSucceeded(report([], 1))).toBe(false);
    expect(
      versionPublishSucceeded(
        report([{ localPath: "docs/kotlin/2.3/zh-CN/intro.md", action: "conflict", message: "both changed" }]),
      ),
    ).toBe(false);
    const blocked = applyVersionPublishResult(manifest(), {
      versionId: "2.3",
      notes,
      report: report([
        { localPath: "docs/kotlin/2.3/zh-CN/intro.md", action: "conflict" },
        { localPath: "docs/kotlin/2.3/en/intro.md", action: "skipped" },
      ]),
      setAsDefault: true,
    });
    expect(blocked.manifest.defaultVersion).toBe("2.2");
    expect(blocked.defaultVersionSwitched).toBe(false);
  });

  it("keeps historical content when an old version is archived after a newer default", () => {
    const published = applyVersionPublishResult(manifest(), {
      versionId: "2.3",
      notes,
      report: report([
        { localPath: "docs/kotlin/2.3/zh-CN/intro.md", wikiPath: "kotlin/2.3/intro", action: "created" },
        { localPath: "docs/kotlin/2.3/en/intro.md", wikiPath: "kotlin/2.3/intro", action: "created" },
      ]),
      setAsDefault: true,
    });
    const archived = archiveVersion(published.manifest, "2.2");
    const old = archived.versions.find((version) => version.id === "2.2")!;
    expect(archived.defaultVersion).toBe("2.3");
    expect(old.status).toBe("archived");
    expect(old.pages[0].locales["zh-CN"].remotePath).toBe("kotlin/2.2/intro");
    expect(old.pages[0].locales.en.localPath).toBe("docs/kotlin/2.2/en/intro.md");
  });

  it("marks sibling locales stale after a successful source-locale publish", () => {
    const outcome = applyVersionPublishResult(manifest(), {
      versionId: "2.3",
      notes,
      report: report([
        { localPath: "docs/kotlin/2.3/zh-CN/intro.md", action: "updated" },
        { localPath: "docs/kotlin/2.3/en/intro.md", action: "skipped" },
      ]),
      setAsDefault: false,
      sourceLocale: "zh-CN",
      at: 99,
    });
    const page = outcome.manifest.versions.find((version) => version.id === "2.3")!.pages[0];
    expect(page.locales["zh-CN"].stale).toBe(false);
    expect(page.locales.en.stale).toBe(true);
    expect(page.locales.en.localPath).toBe("docs/kotlin/2.3/en/intro.md");
    expect(outcome.defaultVersion).toBe("2.2");
    expect(outcome.defaultVersionSwitched).toBe(false);
  });

  it("fails the publish and keeps defaultVersion when a listed page is missing", () => {
    const three = parseDocumentManifest(`documentId: kotlin
defaultVersion: "2.2"
locales: [zh-CN]
versions:
  - id: "2.2"
    status: active
    createdAt: 1
    locales:
      zh-CN: { stale: false, publishStatus: published }
    pages:
      - pageKey: kotlin/2.2/intro
        locales:
          zh-CN:
            localPath: docs/kotlin/2.2/zh-CN/intro.md
            remotePath: kotlin/2.2/intro
            stale: false
  - id: "2.3"
    status: draft
    createdAt: 2
    locales:
      zh-CN: { stale: false, publishStatus: unpublished }
    pages:
      - pageKey: kotlin/2.3/intro
        locales:
          zh-CN:
            localPath: docs/kotlin/2.3/zh-CN/intro.md
            remotePath: kotlin/2.3/intro
            stale: false
      - pageKey: kotlin/2.3/setup
        locales:
          zh-CN:
            localPath: docs/kotlin/2.3/zh-CN/setup.md
            remotePath: kotlin/2.3/setup
            stale: false
      - pageKey: kotlin/2.3/guide
        locales:
          zh-CN:
            localPath: docs/kotlin/2.3/zh-CN/guide.md
            remotePath: kotlin/2.3/guide
            stale: false
`);
    const threeNotes = notesForVersionPublish(three, "2.3");
    expect(threeNotes).toHaveLength(3);
    const integrity = inspectVersionNotes(threeNotes, [
      "docs/kotlin/2.3/zh-CN/intro.md",
      "docs/kotlin/2.3/zh-CN/setup.md",
    ]);
    expect(integrity).toMatchObject({ expected: 3, found: 2, missing: 1 });
    expect(integrity.missingFiles).toEqual(["docs/kotlin/2.3/zh-CN/guide.md"]);
    expect(
      versionPublishSucceeded(report([], 0), {
        expectedCount: 3,
        notes: threeNotes,
        missingFiles: integrity.missingFiles,
      }),
    ).toBe(false);
    const failed = applyVersionPublishResult(three, {
      versionId: "2.3",
      notes: threeNotes,
      report: report([], 0),
      setAsDefault: true,
      missingFiles: integrity.missingFiles,
      attempted: 0,
    });
    expect(failed.success).toBe(false);
    expect(failed.defaultVersionSwitched).toBe(false);
    expect(failed.defaultVersion).toBe("2.2");
    expect(failed.manifest.defaultVersion).toBe("2.2");
    expect(failed.reason).toBe("publish-failed-missing-files");
    expect(failed.counts).toEqual({
      expected: 3,
      found: 2,
      attempted: 0,
      succeeded: 0,
      failed: 0,
      missing: 1,
      unavailable: 0,
      notAttempted: 2,
    });
    expect(failed.missingFiles).toEqual(["docs/kotlin/2.3/zh-CN/guide.md"]);
  });

  it("requires the result count to match every expected page", () => {
    expect(versionPublishSucceeded(report([
      { localPath: "docs/kotlin/2.3/zh-CN/intro.md", action: "created" },
    ], 0), { expectedCount: 2, notes })).toBe(false);
    expect(versionPublishSucceeded(report([
      { localPath: "docs/kotlin/2.3/zh-CN/intro.md", action: "created" },
      { localPath: "docs/kotlin/2.3/en/intro.md", action: "created" },
    ], 0), { expectedCount: 2, notes })).toBe(true);
  });

  it("rejects manifests with duplicate paths or page keys, and can drop missing pages", () => {
    const broken = parseDocumentManifest(`documentId: kotlin
locales: [zh-CN]
versions:
  - id: "2.3"
    status: draft
    createdAt: 1
    pages:
      - pageKey: kotlin/2.3/intro
        locales:
          zh-CN:
            localPath: docs/kotlin/2.3/zh-CN/intro.md
            remotePath: kotlin/2.3/intro
            stale: false
      - pageKey: kotlin/2.3/intro
        locales:
          zh-CN:
            localPath: docs/kotlin/2.3/zh-CN/other.md
            remotePath: kotlin/2.3/other
            stale: false
`);
    const issues = validateVersionManifest(broken, "2.3");
    expect(issues.some((issue) => issue.kind === "duplicate-page-key")).toBe(true);

    const dupPath = parseDocumentManifest(`documentId: kotlin
locales: [zh-CN, en]
versions:
  - id: "2.3"
    status: draft
    createdAt: 1
    pages:
      - pageKey: kotlin/2.3/intro
        locales:
          zh-CN:
            localPath: docs/same.md
            remotePath: kotlin/a
            stale: false
          en:
            localPath: docs/same.md
            remotePath: kotlin/b
            stale: false
`);
    expect(validateVersionManifest(dupPath, "2.3").some((issue) => issue.kind === "duplicate-local-path")).toBe(true);

    const removed = removeMissingVersionPages(manifest(), "2.3", ["docs/kotlin/2.3/zh-CN/intro.md"]);
    expect(removed.removed.map((note) => note.localPath)).toEqual(["docs/kotlin/2.3/en/intro.md"]);
    expect(removed.manifest.versions.find((version) => version.id === "2.3")?.pages[0].locales.en).toBeUndefined();
    expect(removed.manifest.versions.find((version) => version.id === "2.3")?.pages[0].locales["zh-CN"]).toBeDefined();
  });
});
