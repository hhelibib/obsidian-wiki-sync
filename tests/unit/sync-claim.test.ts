import { describe, expect, it } from "vitest";
import { applyClaimDecision, type ClaimProposal } from "../../src/sync/claim";
import { decideSync } from "../../src/sync/planner";
import { findRecordForNote, relocateRecord } from "../../src/sync/record-lookup";
import type { DocumentIdentity, PageRecord } from "../../src/types";

const identity: DocumentIdentity = {
  documentId: "path:guides/example",
  version: "1",
  locale: "zh-CN",
  pageKey: "path:guides/example/1/zh-CN",
};

const proposal: ClaimProposal = {
  localPath: "notes/example.md",
  siteId: "site-a",
  remotePath: "guides/example",
  locale: "zh-CN",
  remotePageId: "page-1",
  remoteHash: "remote-now",
  remoteTitle: "Example Page",
  localHash: "local-now",
  identity,
};

describe("claim remote pages", () => {
  it("accepts the remote page as a device baseline without treating it as a pull", () => {
    const decision = applyClaimDecision({ proposal, choice: "accept-remote", at: 20 });
    expect(decision.choice).toBe("accept-remote");
    if (decision.choice !== "accept-remote") return;
    expect(decision.action).toBe("skipped");
    expect(decision.message).toMatch(/未覆盖本地笔记/);
    expect(decision.record).toMatchObject({
      localPath: "notes/example.md",
      siteId: "site-a",
      remotePath: "guides/example",
      remotePageId: "page-1",
      lastSyncedLocalHash: "local-now",
      lastSyncedRemoteHash: "remote-now",
      status: "synced",
    });
    const next = decideSync({
      identity,
      localPath: "notes/example.md",
      remotePath: "guides/example",
      localHash: "local-now",
      remoteHash: "remote-now",
      remoteExists: true,
      baseline: {
        lastSyncedLocalHash: decision.record.lastSyncedLocalHash,
        lastSyncedRemoteHash: decision.record.lastSyncedRemoteHash,
        lastSyncedAt: decision.record.lastSyncedAt,
        remotePageId: decision.record.remotePageId ?? "",
      },
    });
    expect(next.action).toBe("skip");
    expect(next.action).not.toBe("adopt");
  });

  it("requires a second confirmation before pushing local content over the remote page", () => {
    expect(() => applyClaimDecision({ proposal, choice: "accept-local" })).toThrow(/再次确认/);
    const decision = applyClaimDecision({ proposal, choice: "accept-local", confirmOverwriteRemote: true });
    expect(decision).toMatchObject({ choice: "accept-local", shouldWrite: true });
  });

  it("can defer without changing records", () => {
    expect(applyClaimDecision({ proposal, choice: "defer" })).toMatchObject({
      choice: "defer",
      action: "skipped",
    });
  });
});

describe("record lookup after a local move", () => {
  it("migrates a record from the old path when the remote page id still matches", () => {
    const records: Record<string, PageRecord> = {
      "notes/old.md": {
        identity,
        localPath: "notes/old.md",
        siteId: "site-a",
        remotePath: "guides/example",
        remotePageId: "page-1",
        lastSyncedLocalHash: "local-old",
        lastSyncedRemoteHash: "remote-old",
        lastSyncedAt: 5,
        status: "synced",
      },
    };
    const found = findRecordForNote(records, {
      localPath: "notes/example.md",
      siteId: "site-a",
      identity,
      remotePageId: "page-1",
      occupiedPaths: ["notes/example.md"],
    });
    expect(found?.migratedFrom).toBe("notes/old.md");
    const moved = relocateRecord(records, found!, "notes/example.md");
    expect(moved.localPath).toBe("notes/example.md");
    expect(records["notes/old.md"]).toBeUndefined();
    expect(records["notes/example.md"]?.remotePageId).toBe("page-1");
  });

  it("does not steal a record that still belongs to another note", () => {
    const records: Record<string, PageRecord> = {
      "notes/old.md": {
        identity,
        localPath: "notes/old.md",
        siteId: "site-a",
        remotePath: "guides/example",
        remotePageId: "page-1",
        lastSyncedLocalHash: "x",
        lastSyncedRemoteHash: "y",
        lastSyncedAt: 5,
        status: "synced",
      },
    };
    const found = findRecordForNote(records, {
      localPath: "notes/example.md",
      siteId: "site-a",
      remotePageId: "page-1",
      occupiedPaths: ["notes/old.md", "notes/example.md"],
    });
    expect(found).toBeUndefined();
  });
});
