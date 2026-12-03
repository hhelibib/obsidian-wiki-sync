import { describe, expect, it } from "vitest";
import { buildSyncPlan, describeSyncPlanItem, planItemKey } from "../../src/sync/sync-plan";
import type { DocumentIdentity } from "../../src/types";

const identity: DocumentIdentity = {
  documentId: "doc",
  version: "1",
  locale: "en",
  pageKey: "doc/1/en",
};

describe("buildSyncPlan", () => {
  it("returns the same create/update/skip/conflict decisions as the live planner", () => {
    const plan = buildSyncPlan({
      locals: [
        { localPath: "a.md", localHash: "la", identity, remotePath: "a", siteId: "s" },
        { localPath: "b.md", localHash: "lb-new", identity, remotePath: "b", siteId: "s", previousStatus: "synced" },
        { localPath: "c.md", localHash: "lc", identity, remotePath: "c", siteId: "s" },
      ],
      remotes: {
        [planItemKey("s", "a.md")]: { exists: false, inspected: true },
        [planItemKey("s", "b.md")]: { exists: true, remoteHash: "rb", inspected: true },
        [planItemKey("s", "c.md")]: { exists: true, remoteHash: "rc", inspected: true },
      },
      records: {
        "b.md": {
          identity,
          localPath: "b.md",
          siteId: "s",
          remotePath: "b",
          remotePageId: "pb",
          lastSyncedLocalHash: "lb-old",
          lastSyncedRemoteHash: "rb",
          lastSyncedAt: 1,
          status: "synced",
        },
        "c.md": {
          identity,
          localPath: "c.md",
          siteId: "s",
          remotePath: "c",
          remotePageId: "pc",
          lastSyncedLocalHash: "lc",
          lastSyncedRemoteHash: "rc-old",
          lastSyncedAt: 1,
          status: "synced",
        },
      },
    });
    const byPath = Object.fromEntries(plan.items.map((item) => [item.localPath, item.action]));
    expect(byPath["a.md"]).toBe("create");
    expect(byPath["b.md"]).toBe("update");
    expect(byPath["c.md"]).toBe("remote-changed");
    expect(describeSyncPlanItem(plan.items[0])).toMatch(/新建/);
  });

  it("does not treat an unchecked remote as a publishable create or update", () => {
    const plan = buildSyncPlan({
      locals: [{ localPath: "a.md", localHash: "la", identity, remotePath: "a", siteId: "s" }],
      remotes: {},
      records: {},
    });
    expect(plan.remoteUnchecked).toBe(1);
    expect(plan.items[0]?.action).toBe("error");
    expect(plan.items[0]?.reason).toBe("remote-unchecked");
  });
});
