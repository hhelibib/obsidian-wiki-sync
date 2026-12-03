import { describe, expect, it } from "vitest";
import { decidePull, remoteMissingItem } from "../../src/pull/planner";
import type { PullRecord } from "../../src/types/pull";
import type { DocumentIdentity, PageRecord } from "../../src/types";

const identity: DocumentIdentity = { documentId: "d", version: "1", locale: "en", pageKey: "d/1/en" };

const record: PullRecord = {
  siteId: "site",
  remotePageId: "p1",
  remotePath: "guides/auth",
  locale: "en",
  localPath: "Wiki/auth.md",
  lastPulledRemoteHash: "r1",
  lastPulledLocalHash: "l1",
  lastPulledAt: 1,
  status: "pulled",
};

const base = {
  siteId: "site",
  remotePageId: "p1",
  remotePath: "guides/auth",
  locale: "en",
  remoteHash: "r1",
  remoteReadable: true,
  localPath: "Wiki/auth.md",
};

describe("decidePull", () => {
  it("creates, updates, skips, keeps, and conflicts according to both hashes", () => {
    expect(decidePull({ ...base, localExists: false }).action).toBe("create-local");
    expect(decidePull({ ...base, localExists: true, localHash: "l1", record, remoteHash: "r1" }).action).toBe("skip");
    expect(decidePull({ ...base, localExists: true, localHash: "l1", record, remoteHash: "r2" }).action).toBe("update-local");
    expect(decidePull({ ...base, localExists: true, localHash: "l2", record, remoteHash: "r1" }).action).toBe("keep-local");
    expect(decidePull({ ...base, localExists: true, localHash: "l2", record, remoteHash: "r2" }).action).toBe("conflict");
    expect(decidePull({ ...base, localExists: true, localHash: "lx" }).action).toBe("adopt-conflict");
  });

  it("does not infer deletion from an incomplete scan", () => {
    expect(remoteMissingItem({ record, inScope: true, scanComplete: false }).action).toBe("unknown");
    expect(remoteMissingItem({ record, inScope: true, scanComplete: true }).action).toBe("remote-missing");
  });

  it("blocks overlapping push-managed paths and unreadable remote content", () => {
    const push: PageRecord = {
      identity,
      localPath: "Wiki/auth.md",
      siteId: "site",
      remotePath: "guides/auth",
      lastSyncedLocalHash: "x",
      lastSyncedRemoteHash: "y",
      lastSyncedAt: 1,
      status: "synced",
    };
    expect(decidePull({ ...base, localExists: false, pushRecord: push }).action).toBe("error");
    expect(decidePull({ ...base, localExists: false, remoteReadable: false, remoteHash: undefined }).reason).toBe("remote-content-unreadable");
  });
});
