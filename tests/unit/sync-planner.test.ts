import { describe, expect, it } from "vitest";
import { decideSync } from "../../src/sync/planner";
import type { DocumentIdentity, SyncBaseline } from "../../src/types";

const identity: DocumentIdentity = {
  documentId: "doc-1",
  version: "1",
  locale: "zh-CN",
  pageKey: "doc-1/1/zh-CN",
};

const baseline: SyncBaseline = {
  lastSyncedLocalHash: "local-old",
  lastSyncedRemoteHash: "remote-old",
  lastSyncedAt: 1,
  remotePageId: "page-1",
};

function decide(patch: Partial<Parameters<typeof decideSync>[0]>) {
  return decideSync({
    identity,
    localPath: "notes/example.md",
    remotePath: "guides/example",
    localHash: "local-old",
    remoteHash: "remote-old",
    remoteExists: true,
    baseline,
    ...patch,
  });
}

describe("sync decisions", () => {
  it("skips when both sides match the baseline", () => {
    expect(decide({}).action).toBe("skip");
    expect(decide({}).reason).toBe("unchanged");
  });

  it("updates when only the local hash changed", () => {
    expect(decide({ localHash: "local-new" })).toMatchObject({ action: "update", reason: "local-changed" });
  });

  it("does not overwrite when only the remote side changed", () => {
    expect(decide({ remoteHash: "remote-new" })).toMatchObject({ action: "remote-changed", reason: "remote-changed" });
    expect(decide({ remoteExists: false, remoteHash: null })).toMatchObject({
      action: "remote-changed",
      reason: "remote-missing",
    });
  });

  it("conflicts when both sides changed", () => {
    expect(decide({ localHash: "local-new", remoteHash: "remote-new" })).toMatchObject({
      action: "conflict",
      reason: "both-changed",
    });
    expect(decide({ localHash: "local-new", remoteExists: false, remoteHash: null }).action).toBe("conflict");
  });

  it("creates when the remote page is missing and there is no baseline", () => {
    expect(decide({ baseline: null, remoteExists: false, remoteHash: null, localHash: "local-new" })).toMatchObject({
      action: "create",
      reason: "create",
    });
  });

  it("adopts an existing remote page instead of overwriting it", () => {
    const item = decide({
      baseline: null,
      remoteExists: true,
      remoteHash: "remote-current",
      localHash: "local-new",
    });
    expect(item.action).toBe("adopt");
    expect(item.action).not.toBe("update");
    expect(item.reason).toBe("adopt-existing");
  });

  it("treats an empty baseline as unreliable", () => {
    expect(
      decide({
        baseline: { ...baseline, lastSyncedRemoteHash: "", remotePageId: "" },
        remoteExists: true,
      }).action,
    ).toBe("adopt");
  });

  it("errors when the local hash is missing", () => {
    expect(decide({ localHash: undefined }).action).toBe("error");
  });
});
