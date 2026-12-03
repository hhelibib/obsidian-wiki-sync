import { describe, expect, it } from "vitest";
import { aggregateDocumentCenter } from "../../src/document-center/aggregate";
import { countDocumentCenterRows, primaryDocumentStatus } from "../../src/document-center/model";
import type { LoadedDocumentManifest } from "../../src/documents";
import type { PageRecord, ReviewBatch } from "../../src/types";
import type { PullRecord } from "../../src/types/pull";

function identity(overrides: Partial<PageRecord["identity"]> = {}): PageRecord["identity"] {
  return { documentId: "guide", version: "1.0.0", locale: "zh-CN", pageKey: "guide/1.0.0/zh-CN/intro", ...overrides };
}

describe("aggregateDocumentCenter", () => {
  it("lists every markdown file, including unmapped notes", () => {
    const rows = aggregateDocumentCenter({
      files: [
        { localPath: "Inbox/scratch.md", title: "草稿" },
        { localPath: "Wiki/intro.md", title: "简介", frontmatter: { wiki: { path: "docs/intro", locale: "zh-CN" } } },
      ],
    });
    expect(rows.map((row) => row.localPath)).toEqual(["Inbox/scratch.md", "Wiki/intro.md"]);
    expect(rows[0]?.pushStatus).toBe("unmapped");
    expect(rows[1]?.pushStatus).toBe("new");
    expect(rows[1]?.remotePath).toBe("docs/intro");
    expect(rows[1]?.mappingSource).toBe("frontmatter");
  });

  it("separates push, pull, review and translation states", () => {
    const record: PageRecord = {
      identity: identity(),
      localPath: "Wiki/intro.md",
      remotePath: "docs/intro",
      siteId: "site-1",
      lastSyncedLocalHash: "l",
      lastSyncedRemoteHash: "r",
      lastSyncedAt: 10,
      status: "local-changed",
    };
    const pull: PullRecord = {
      siteId: "site-1",
      remotePageId: "p1",
      remotePath: "docs/intro",
      locale: "zh-CN",
      localPath: "Wiki/intro.md",
      lastPulledRemoteHash: "r0",
      lastPulledLocalHash: "l0",
      lastPulledAt: 5,
      status: "remote-changed",
    };
    const manifests: LoadedDocumentManifest[] = [
      {
        path: ".wiki-sync/documents/guide.yaml",
        manifest: {
          schemaVersion: 1,
          documentId: "guide",
          title: "指南",
          owner: "ckfine",
          locales: ["zh-CN"],
          versions: [
            {
              id: "1.0.0",
              status: "active",
              createdAt: 1,
              locales: {},
              pages: [
                {
                  pageKey: "guide/1.0.0/zh-CN/intro",
                  locales: {
                    "zh-CN": {
                      locale: "zh-CN",
                      localPath: "Wiki/intro.md",
                      remotePath: "docs/intro",
                      stale: true,
                    },
                  },
                },
              ],
            },
          ],
        },
      },
    ];
    const reviewBatches: ReviewBatch[] = [
      {
        id: "b1",
        documentId: "guide",
        versionId: "1.0.0",
        status: "pending-review",
        requestedAt: 20,
        items: [{ localPath: "Wiki/intro.md", reviewStatus: "pending-review" }],
      },
    ];
    const rows = aggregateDocumentCenter({
      files: [{ localPath: "Wiki/intro.md", title: "简介" }],
      mappingRows: [
        {
          localPath: "Wiki/intro.md",
          remotePath: "docs/intro",
          siteId: "site-1",
          locale: "zh-CN",
          version: "1.0.0",
          documentId: "guide",
          pageKey: "guide/1.0.0/zh-CN/intro",
          strategy: "same",
          source: "collection",
          status: "mapped",
        },
      ],
      manifests,
      pushRecords: { "Wiki/intro.md": record },
      pullRecords: { "site-1::p1::zh-CN": pull },
      reviewBatches,
      history: [
        {
          at: 30,
          localPath: "Wiki/intro.md",
          action: "updated",
          operator: { name: "ckfine" },
          operatorVerified: true,
        },
      ],
    });
    const row = rows[0];
    expect(row?.pushStatus).toBe("local-changed");
    expect(row?.pullStatus).toBe("remote-changed");
    expect(row?.reviewStatus).toBe("pending-review");
    expect(row?.translationStale).toBe(true);
    expect(row?.owner).toBe("ckfine");
    expect(row?.lastOperator).toBe("ckfine");
    expect(row?.documentId).toBe("guide");
    expect(row?.version).toBe("1.0.0");
    expect(primaryDocumentStatus(row!)).toBe("remote-changed");
    expect(countDocumentCenterRows(rows)).toMatchObject({
      total: 1,
      mapped: 1,
      pendingPush: 1,
      remoteChanged: 1,
      pendingReview: 1,
      translationStale: 1,
    });
  });

  it("marks mapping conflicts as error and does not invent a synced state", () => {
    const rows = aggregateDocumentCenter({
      files: [{ localPath: "Wiki/dup.md", title: "Dup" }],
      mappingRows: [
        {
          localPath: "Wiki/dup.md",
          remotePath: "docs/dup",
          siteId: "site-1",
          locale: "en",
          version: "1",
          documentId: "d",
          pageKey: "d/1/en",
          strategy: "same",
          source: "rule",
          status: "conflict",
        },
      ],
    });
    expect(rows[0]?.pushStatus).toBe("error");
  });
});
