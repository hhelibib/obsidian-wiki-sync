import { describe, expect, it } from "vitest";
import { migrateStoredData } from "../../src/storage/migrate";
import { isUnchangedPage } from "../../src/storage/records";
import { SCHEMA_VERSION } from "../../src/types";

const SITE = "00000000-0000-4000-8000-000000000000";
const PAGE = "00000000-0000-4000-8000-000000000001";

describe("stored data migration", () => {
  it("upgrades a path-keyed legacy record and leaves the token for SecretStorage", () => {
    const legacy = {
      settings: {
        baseUrl: "https://wiki.example.com",
        apiToken: "legacy-token-placeholder",
        siteId: SITE,
        locale: "zh-CN",
        publishState: "published" as const,
        assetFolder: "attachments",
        queueServerRender: true,
      },
      records: {
        "notes/example.md": {
          localPath: "notes/example.md",
          siteId: SITE,
          pageId: PAGE,
          wikiPath: "example/page",
          contentHash: "abc",
          lastSyncTime: 10,
          status: "synced",
        },
      },
      assets: {
        "attachments/example.png": {
          localPath: "attachments/example.png",
          siteId: SITE,
          assetId: "asset-1",
          folderPath: "attachments",
          fileName: "example.png",
          hash: "def",
          lastUploadTime: 4,
        },
      },
      syncHistory: [{ at: 10, localPath: "notes/example.md", action: "updated", message: "ok" }],
    };

    const migrated = migrateStoredData(legacy);
    expect(migrated.changed).toBe(true);
    expect(migrated.data.schemaVersion).toBe(SCHEMA_VERSION);
    expect(migrated.data.settings.apiToken).toBe("legacy-token-placeholder");
    expect(migrated.data.settings.baseUrl).toBe("https://wiki.example.com");
    expect(migrated.data.assets["attachments/example.png"]?.assetId).toBe("asset-1");
    expect(migrated.data.syncHistory).toEqual(legacy.syncHistory);

    const record = migrated.data.records["notes/example.md"];
    expect(record).toMatchObject({
      localPath: "notes/example.md",
      siteId: SITE,
      remotePath: "example/page",
      remotePageId: PAGE,
      lastSyncedLocalHash: "abc",
      lastSyncedRemoteHash: "",
      lastSyncedAt: 10,
      status: "synced",
    });
    expect(record?.identity).toEqual({
      documentId: "legacy:notes/example.md",
      version: "1",
      locale: "",
      pageKey: "example/page",
    });
    expect(record && "wikiPath" in record).toBe(false);
    // A migrated record has no remote hash yet, so it is not a safe skip.
    expect(isUnchangedPage(record, SITE, "example/page", "abc")).toBe(false);
    expect(isUnchangedPage({ ...record!, lastSyncedRemoteHash: "remote-hash" }, SITE, "example/page", "abc")).toBe(true);
    expect(isUnchangedPage({ ...record!, lastSyncedRemoteHash: "remote-hash" }, SITE, "example/page", "other")).toBe(false);
    expect(isUnchangedPage(record, "other-site", "example/page", "abc")).toBe(false);

    const again = migrateStoredData(migrated.data);
    expect(again.changed).toBe(false);
    expect(again.data.records).toEqual(migrated.data.records);
  });

  it("does not rewrite a first launch or a newer schema", () => {
    expect(migrateStoredData(null)).toMatchObject({ changed: false, data: { schemaVersion: SCHEMA_VERSION, records: {} } });
    const future = { schemaVersion: 99, settings: {}, records: { keep: { remotePath: "x" } }, assets: {} };
    const result = migrateStoredData(future);
    expect(result.changed).toBe(false);
    expect(result.data).toBe(future);
  });

  it("uses the record key when localPath is missing and maps an unknown status to error", () => {
    const migrated = migrateStoredData({
      records: {
        "notes/bare.md": { wikiPath: "bare", contentHash: "h", lastSyncTime: 1 },
      },
    });
    expect(migrated.data.records["notes/bare.md"]).toMatchObject({
      localPath: "notes/bare.md",
      remotePath: "bare",
      lastSyncedLocalHash: "h",
      status: "error",
    });
  });

  it("preserves an observed remote hash when upgrading a non-current record", () => {
    const migrated = migrateStoredData({
      records: {
        "notes/pending.md": {
          localPath: "notes/pending.md",
          wikiPath: "pending",
          lastSyncedLocalHash: "local-old",
          lastSyncedRemoteHash: "remote-old",
          lastSyncedAt: 10,
          status: "conflict",
          observedRemoteHash: "remote-new",
        },
      },
    });
    expect(migrated.data.records["notes/pending.md"]).toMatchObject({
      lastSyncedLocalHash: "local-old",
      lastSyncedRemoteHash: "remote-old",
      observedRemoteHash: "remote-new",
      status: "conflict",
    });
  });
});
