import { describe, expect, it } from "vitest";
import {
  applyClaimDecision,
  buildSyncedRecordAfterOverwrite,
  claimOverwriteMarkdown,
  type ClaimProposal,
} from "../../src/sync/claim";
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
  remoteContent: "# Remote body\n",
  localHash: "local-now",
  identity,
};

describe("claim remote pages", () => {
  it("does not mark a no-pull record as synced, so the next plan cannot skip divergent content", () => {
    const decision = applyClaimDecision({ proposal, choice: "record-state-only", at: 20 });
    expect(decision.choice).toBe("record-state-only");
    if (decision.choice !== "record-state-only") return;
    expect(decision.record.status).toBe("adopt");
    expect(decision.record.lastSyncedLocalHash).toBe("");
    expect(decision.record.lastSyncedRemoteHash).toBe("");
    expect(decision.record.observedRemoteHash).toBe("remote-now");
    expect(decision.record.status).not.toBe("synced");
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
      previousStatus: decision.record.status,
    });
    expect(next.action).not.toBe("skip");
    expect(next.action).toBe("adopt");
  });

  it("keeps a previous baseline in a protected remote-changed state when only recording status", () => {
    const previous: PageRecord = {
      identity,
      localPath: "notes/example.md",
      siteId: "site-a",
      remotePath: "guides/example",
      remotePageId: "page-1",
      lastSyncedLocalHash: "local-old",
      lastSyncedRemoteHash: "remote-old",
      lastSyncedAt: 5,
      status: "conflict",
    };
    const decision = applyClaimDecision({
      proposal: { ...proposal, previous },
      choice: "record-state-only",
    });
    expect(decision.choice).toBe("record-state-only");
    if (decision.choice !== "record-state-only") return;
    expect(decision.record.status).toBe("remote-changed");
    expect(decision.record.lastSyncedLocalHash).toBe("local-old");
    expect(decision.record.lastSyncedRemoteHash).toBe("remote-old");
    expect(decision.record.observedRemoteHash).toBe("remote-now");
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
      previousStatus: decision.record.status,
    });
    expect(next.action).not.toBe("skip");
    expect(["conflict", "remote-changed", "adopt"]).toContain(next.action);
  });

  it("requires confirmation and rejects unsaved changes before overwriting local from remote", () => {
    expect(() => applyClaimDecision({ proposal, choice: "overwrite-local-from-remote" })).toThrow(/再次确认/);
    expect(() =>
      applyClaimDecision({
        proposal,
        choice: "overwrite-local-from-remote",
        confirmOverwriteLocal: true,
        unsavedLocalChanges: true,
      }),
    ).toThrow(/未保存/);
    const decision = applyClaimDecision({
      proposal,
      choice: "overwrite-local-from-remote",
      confirmOverwriteLocal: true,
    });
    expect(decision).toMatchObject({ choice: "overwrite-local-from-remote", shouldPull: true });
    const written = claimOverwriteMarkdown({
      remoteContent: proposal.remoteContent ?? "",
      remotePath: proposal.remotePath,
      locale: proposal.locale,
      remotePageId: proposal.remotePageId,
      siteId: proposal.siteId,
      title: proposal.remoteTitle,
    });
    expect(written).toContain("# Remote body");
    const record = buildSyncedRecordAfterOverwrite({
      proposal,
      localHash: "local-after-write",
      remoteHash: "remote-now",
      at: 30,
    });
    expect(record.status).toBe("synced");
    expect(record.lastSyncedLocalHash).toBe("local-after-write");
    expect(record.lastSyncedRemoteHash).toBe("remote-now");
    const next = decideSync({
      identity,
      localPath: "notes/example.md",
      remotePath: "guides/example",
      localHash: "local-after-write",
      remoteHash: "remote-now",
      remoteExists: true,
      baseline: {
        lastSyncedLocalHash: record.lastSyncedLocalHash,
        lastSyncedRemoteHash: record.lastSyncedRemoteHash,
        lastSyncedAt: record.lastSyncedAt,
        remotePageId: record.remotePageId ?? "",
      },
    });
    expect(next.action).toBe("skip");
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

  it("refuses overwrite when remote source is missing", () => {
    expect(() =>
      applyClaimDecision({
        proposal: { ...proposal, remoteContent: undefined },
        choice: "overwrite-local-from-remote",
        confirmOverwriteLocal: true,
      }),
    ).toThrow(/远端正文/);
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
