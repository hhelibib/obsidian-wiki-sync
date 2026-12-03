import { describe, expect, it } from "vitest";
import type { DocumentManifest } from "../../src/types/documents";
import { parseDocumentManifest, stringifyDocumentManifest } from "../../src/documents/manifest";
import { buildVersionDocChecklist, versionPublishAllowsDefaultSwitch } from "../../src/release-docs/checklist";

function manifest(): DocumentManifest {
  return {
    schemaVersion: 1,
    documentId: "atlas-service",
    title: "Atlas Service",
    locales: ["zh-CN"],
    versions: [
      {
        id: "2.4.0",
        status: "draft",
        createdAt: 1,
        localRoot: "Docs/2.4.0",
        remoteRoot: "products/atlas-service/2-4-0",
        changeRecordRoot: "Changes",
        releaseNotesPageKey: "atlas-service/2.4.0/release-notes",
        locales: {},
        pages: [
          {
            pageKey: "atlas-service/2.4.0/release-notes",
            locales: {
              "zh-CN": { locale: "zh-CN", localPath: "Docs/2.4.0/release-notes.md", remotePath: "products/atlas-service/2-4-0/release-notes", stale: false },
            },
          },
          {
            pageKey: "atlas-service/2.4.0/intro",
            locales: {
              "zh-CN": { locale: "zh-CN", localPath: "Docs/2.4.0/index.md", remotePath: "products/atlas-service/2-4-0/index", stale: true },
            },
          },
        ],
      },
    ],
  };
}

describe("version doc checklist and defaultVersion guard", () => {
  it("round-trips optional release-doc fields and reports missing suggested pages plus stale translations", () => {
    const parsed = parseDocumentManifest(stringifyDocumentManifest(manifest()), "atlas-service");
    expect(parsed.versions[0]?.changeRecordRoot).toBe("Changes");
    expect(parsed.versions[0]?.releaseNotesPageKey).toBe("atlas-service/2.4.0/release-notes");
    const checklist = buildVersionDocChecklist(parsed, "2.4.0");
    expect(checklist.missingPages.some((item) => item.kind === "migration")).toBe(true);
    expect(checklist.missingPages.some((item) => item.kind === "breaking-changes")).toBe(true);
    expect(checklist.staleTranslations).toHaveLength(1);
    expect(checklist.items.some((item) => item.kind === "release-notes" && item.present)).toBe(true);
  });

  it("allows switching defaultVersion only when every expected page published successfully", () => {
    expect(versionPublishAllowsDefaultSwitch({ expectedCount: 3, publishedCount: 3, failedCount: 0 })).toBe(true);
    expect(versionPublishAllowsDefaultSwitch({ expectedCount: 3, publishedCount: 2, failedCount: 0 })).toBe(false);
    expect(versionPublishAllowsDefaultSwitch({ expectedCount: 3, publishedCount: 3, failedCount: 1 })).toBe(false);
    expect(versionPublishAllowsDefaultSwitch({ expectedCount: 0, publishedCount: 0, failedCount: 0 })).toBe(false);
  });
});
