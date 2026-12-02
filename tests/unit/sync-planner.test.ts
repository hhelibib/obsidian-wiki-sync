import { describe, expect, it } from "vitest";
import { baselineFromRecord, decideSync } from "../../src/sync/planner";
import { buildDocumentIdentity, migrateLegacyFrontmatter, type DocumentIdentity, type SyncBaseline } from "../../src/types";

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

  it("treats an empty baseline without a remote page id as unreliable", () => {
    expect(
      decide({
        baseline: { ...baseline, lastSyncedRemoteHash: "", remotePageId: "" },
        remoteExists: true,
      }).action,
    ).toBe("adopt");
  });

  it("captures a remote hash when a legacy record is otherwise unchanged", () => {
    expect(
      decide({
        baseline: { ...baseline, lastSyncedRemoteHash: "" },
        remoteHash: "remote-now",
      }),
    ).toMatchObject({ action: "skip", reason: "legacy-baseline-capture" });
  });

  it("allows a one-time update for a legacy wikiPath record after upgrade", () => {
    expect(
      decide({
        baseline: { ...baseline, lastSyncedRemoteHash: "" },
        localHash: "local-new",
        remoteHash: "remote-now",
      }),
    ).toMatchObject({ action: "update", reason: "legacy-local-changed" });
  });

  it("errors when the local hash is missing", () => {
    expect(decide({ localHash: undefined }).action).toBe("error");
  });

  it("still builds a decision for a legacy wikiPath identity", () => {
    const meta = migrateLegacyFrontmatter({ wikiPath: "Tech/Vue_Notes", wikiLocale: "zh-CN" });
    const noteIdentity = buildDocumentIdentity(meta, "zh-CN");
    expect(noteIdentity).toMatchObject({ documentId: "path:tech/vue-notes", version: "1", locale: "zh-CN" });
    expect(
      decideSync({
        identity: noteIdentity!,
        localPath: "notes/legacy.md",
        remotePath: "tech/vue-notes",
        localHash: "abc",
        remoteExists: false,
        remoteHash: null,
        baseline: null,
      }).action,
    ).toBe("create");
  });

  it("reads a baseline from a page record only for the same site", () => {
    const record = {
      siteId: "site-a",
      lastSyncedLocalHash: "L",
      lastSyncedRemoteHash: "R",
      lastSyncedAt: 9,
      remotePageId: "page-1",
    };
    expect(baselineFromRecord(record, "site-a")?.lastSyncedRemoteHash).toBe("R");
    expect(baselineFromRecord(record, "site-b")).toBeNull();
  });

  it("keeps an unresolved conflict from becoming a local-only update", () => {
    expect(
      decide({
        previousStatus: "conflict",
        localHash: "local-new",
        remoteHash: "remote-new",
        baseline: { ...baseline, lastSyncedRemoteHash: "remote-new" },
      }),
    ).toMatchObject({ action: "conflict", reason: "unresolved-pending" });
  });

  it("does not skip while a conflict is still unresolved, even if hashes match a polluted baseline", () => {
    expect(
      decide({
        previousStatus: "conflict",
        localHash: "local-old",
        remoteHash: "remote-new",
        baseline: { ...baseline, lastSyncedRemoteHash: "remote-new" },
      }),
    ).toMatchObject({ action: "conflict", reason: "unresolved-pending" });
  });

  it("keeps an unresolved remote-changed status from becoming a write or skip", () => {
    expect(
      decide({
        previousStatus: "remote-changed",
        localHash: "local-old",
        remoteHash: "remote-new",
        baseline: { ...baseline, lastSyncedRemoteHash: "remote-new" },
      }),
    ).toMatchObject({ action: "remote-changed", reason: "unresolved-pending" });
  });

  it("still reports both-changed when an unresolved conflict remains a genuine conflict", () => {
    expect(
      decide({
        previousStatus: "conflict",
        localHash: "local-new",
        remoteHash: "remote-new",
      }),
    ).toMatchObject({ action: "conflict", reason: "both-changed" });
  });

  it("does not block an ordinary update when the previous status was synced", () => {
    expect(decide({ previousStatus: "synced", localHash: "local-new" })).toMatchObject({
      action: "update",
      reason: "local-changed",
    });
  });

  it("does not auto-create while a previous conflict is unresolved", () => {
    expect(
      decide({
        previousStatus: "conflict",
        baseline: null,
        remoteExists: false,
        remoteHash: null,
        localHash: "local-new",
      }),
    ).toMatchObject({ action: "conflict", reason: "unresolved-pending" });
  });
});
