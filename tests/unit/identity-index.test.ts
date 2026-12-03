import { describe, expect, it } from "vitest";
import { buildIdentityIndex, lookupByIdentity } from "../../src/storage/identity-index";
import type { DocumentIdentity, PageRecord } from "../../src/types";

const identity: DocumentIdentity = {
  documentId: "guides",
  version: "1",
  locale: "zh-CN",
  pageKey: "guides/intro/1/zh-CN",
};

describe("identity index", () => {
  it("finds a moved file by page id or pageKey after the localPath changes", () => {
    const records: Record<string, PageRecord> = {
      "notes/new.md": {
        identity,
        localPath: "notes/new.md",
        siteId: "site-a",
        remotePath: "guides/intro",
        remotePageId: "page-1",
        lastSyncedLocalHash: "l",
        lastSyncedRemoteHash: "r",
        lastSyncedAt: 1,
        status: "synced",
      },
    };
    const index = buildIdentityIndex(records);
    expect(lookupByIdentity(index, records, { siteId: "site-a", remotePageId: "page-1" })?.localPath).toBe("notes/new.md");
    expect(
      lookupByIdentity(index, records, { siteId: "site-a", pageKey: "guides/intro/1/zh-CN", documentId: "guides", locale: "zh-CN" })
        ?.localPath,
    ).toBe("notes/new.md");
  });
});
