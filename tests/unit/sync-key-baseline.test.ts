import { describe, expect, it } from "vitest";
import { MemoryBaselineStore } from "../../src/sync/baseline";
import {
  documentSyncKey,
  isLegacyDocumentSyncKey,
  migrateDocumentSyncKeyMap,
  type DocumentSyncState,
} from "../../src/sync/state";

function state(partial: Partial<DocumentSyncState>): DocumentSyncState {
  return {
    siteId: "site",
    documentId: "doc",
    versionCode: "2.2.0",
    locale: "en",
    pageKey: "installation",
    localPath: "a.md",
    remotePath: "installation",
    baseHash: "h",
    lastSyncedAt: 1,
    lastDirection: "push",
    conflictStatus: "none",
    ...partial,
  };
}

describe("documentSyncKey and baseline isolation (P1-07)", () => {
  it("isolates versionCode and documentId in the key", () => {
    const a = documentSyncKey("site", "installation", "en", "doc", "2.2.0");
    const b = documentSyncKey("site", "installation", "en", "doc", "2.3.0");
    const c = documentSyncKey("site", "installation", "en", "other", "2.2.0");
    expect(a).not.toBe(b);
    expect(a).not.toBe(c);
    expect(isLegacyDocumentSyncKey("site::installation::en")).toBe(true);
    expect(isLegacyDocumentSyncKey(a)).toBe(false);
  });

  it("migrates legacy keys and reports collisions", () => {
    const legacyA = "site::installation::en";
    const legacyB = "site::installation::en"; // same legacy key overwritten in input map anyway
    const map: Record<string, DocumentSyncState> = {
      [legacyA]: state({ versionCode: "2.2.0", localPath: "a.md" }),
    };
    // Two different docs that would collide if documentId ignored — use distinct legacy keys that map same?
    // Instead: two states with same site/pageKey/locale/documentId/version under different legacy keys.
    map["site::installation::en::dup"] = state({ versionCode: "2.2.0", localPath: "b.md", documentId: "doc" });
    // Force both onto same new key by giving identical identity
    const report = migrateDocumentSyncKeyMap({
      old1: state({ versionCode: "2.2.0", localPath: "a.md" }),
      old2: state({ versionCode: "2.2.0", localPath: "b.md" }),
    });
    expect(report.conflicts.length).toBe(1);
    expect(Object.keys(report.states).length).toBe(2);
    expect(Object.values(report.states).every((s) => s.conflictStatus === "needs-merge")).toBe(true);
  });

  it("keeps baseline snapshots isolated per versionCode", () => {
    const store = new MemoryBaselineStore({ retainPerPage: 5 });
    store.putSuccess({
      siteId: "site",
      documentId: "doc",
      pageKey: "installation",
      locale: "en",
      versionCode: "2.2.0",
      contentHash: "h1",
      content: "v220",
      at: 1,
    });
    store.putSuccess({
      siteId: "site",
      documentId: "doc",
      pageKey: "installation",
      locale: "en",
      versionCode: "2.3.0",
      contentHash: "h2",
      content: "v230",
      at: 2,
    });
    const v22 = store.listForPage("site", "installation", "en", "doc", "2.2.0");
    const v23 = store.listForPage("site", "installation", "en", "doc", "2.3.0");
    expect(v22).toHaveLength(1);
    expect(v23).toHaveLength(1);
    expect(v22[0]?.contentHash).toBe("h1");
    expect(v23[0]?.contentHash).toBe("h2");
  });
});
