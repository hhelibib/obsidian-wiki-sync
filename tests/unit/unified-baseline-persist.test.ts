import { describe, expect, it } from "vitest";
import { MemoryBaselineStore } from "../../src/sync/baseline";
import { documentSyncKey, type DocumentSyncState } from "../../src/sync/state";
import { upsertUnifiedAfterPush, upsertUnifiedAfterPull } from "../../src/sync/unified-bridge";
import { executePullItem } from "../../src/pull/executor";
import { decidePull } from "../../src/pull/planner";
import { hashPullRemote } from "../../src/pull/hash";
import type { PullVault } from "../../src/pull/vault";
import { extractRemoteIdentityMeta, embedVersionMetadata } from "../../src/deletion";
import { evaluatePushVersionGate, evaluatePullVersionGate } from "../../src/documents/version-code";
import type { DocumentIdentity } from "../../src/types/identity";

class MemoryPullVault implements PullVault {
  files = new Map<string, string>();
  async exists(path: string): Promise<boolean> {
    return this.files.has(path.replace(/\\/g, "/"));
  }
  async read(path: string): Promise<string> {
    const data = this.files.get(path.replace(/\\/g, "/"));
    if (data == null) throw new Error(`missing ${path}`);
    return data;
  }
  async write(path: string, data: string): Promise<void> {
    this.files.set(path.replace(/\\/g, "/"), data);
  }
}

function identity(partial: Partial<DocumentIdentity> = {}): DocumentIdentity {
  return {
    documentId: "doc",
    version: "1.0.0",
    locale: "en",
    pageKey: "doc/note",
    ...partial,
  };
}

describe("unified Base persistence (P1-01 / P1-02)", () => {
  it("push upsert creates Base snapshot and survives serialize/load", () => {
    const states: Record<string, DocumentSyncState> = {};
    const baselines = new MemoryBaselineStore();
    const content = embedVersionMetadata("# Hello\n", {
      documentId: "doc",
      versionCode: "1.0.0",
      pageKey: "doc/note",
      locale: "en",
    });
    const state = upsertUnifiedAfterPush({
      states,
      baselines,
      siteId: "site",
      identity: identity(),
      localPath: "Note.md",
      remotePath: "note",
      remotePageId: "p1",
      localHash: "lh",
      remoteHash: "rh",
      baseContent: content,
      at: 10,
    });
    expect(state.baseSnapshotId).toBeTruthy();
    const snap = baselines.get(state.baseSnapshotId!);
    expect(snap?.content).toBe(content);
    expect(snap?.contentHash).toBe("rh");

    const reloaded = new MemoryBaselineStore();
    reloaded.load(baselines.serialize());
    const again = reloaded.get(state.baseSnapshotId!);
    expect(again?.content).toBe(content);

    const key = documentSyncKey("site", "doc/note", "en", "doc", "1.0.0");
    expect(states[key]?.baseSnapshotId).toBe(state.baseSnapshotId);
  });

  it("pull writeLocal upserts unified state with Base from written markdown", async () => {
    const vault = new MemoryPullVault();
    const records = {};
    const states: Record<string, DocumentSyncState> = {};
    const baselines = new MemoryBaselineStore();
    const remoteContent = embedVersionMetadata("# Auth\n", {
      documentId: "auth-doc",
      versionCode: "2.0.0",
      pageKey: "auth",
      locale: "en",
    });
    const remoteHash = await hashPullRemote({
      path: "guides/auth",
      locale: "en",
      content: remoteContent,
      title: "Auth",
    });
    const result = await executePullItem({
      item: decidePull({
        siteId: "site",
        remotePageId: "p1",
        remotePath: "guides/auth",
        locale: "en",
        remoteTitle: "Auth",
        remoteHash,
        remoteReadable: true,
        localPath: "Wiki/API/auth.md",
        localExists: false,
      }),
      remoteContent,
      vault,
      records,
      documentSyncStates: states,
      baselineStore: baselines,
    });
    expect(result.action).toBe("created");
    const matches = Object.values(states).filter((s) => s.localPath === "Wiki/API/auth.md");
    expect(matches.length).toBe(1);
    const state = matches[0]!;
    expect(state.baseSnapshotId).toBeTruthy();
    expect(state.documentId).toBe("auth-doc");
    expect(state.versionCode).toBe("2.0.0");
    const snap = baselines.get(state.baseSnapshotId!);
    expect(snap?.content).toContain("# Auth");
    expect(await vault.read("Wiki/API/auth.md")).toContain("# Auth");
  });
});

describe("remote identity metadata for version gates (batch2 #8)", () => {
  it("extracts documentId/pageKey/locale/versionCode from remote markdown", () => {
    const md = embedVersionMetadata("# x\n", {
      documentId: "doc-a",
      versionCode: "3.1.0",
      pageKey: "install",
      locale: "zh-CN",
    });
    expect(extractRemoteIdentityMeta(md)).toMatchObject({
      documentId: "doc-a",
      pageKey: "install",
      locale: "zh-CN",
      versionCode: "3.1.0",
    });
  });

  it("blocks push when remoteScope documentId mismatches", () => {
    const gate = evaluatePushVersionGate({
      localVersion: "1.0.0",
      remoteVersion: "1.0.0",
      scope: { siteId: "s", documentId: "doc-a", pageKey: "p", locale: "en" },
      remoteScope: { siteId: "s", documentId: "doc-b", pageKey: "p", locale: "en" },
    });
    expect(gate).toMatchObject({ ok: false, code: "scope-mismatch" });
  });

  it("blocks pull when remoteScope pageKey mismatches", () => {
    const gate = evaluatePullVersionGate({
      localVersion: "1.0.0",
      remoteVersion: "1.0.0",
      localFileExists: true,
      scope: { siteId: "s", documentId: "doc", pageKey: "a", locale: "en" },
      remoteScope: { siteId: "s", documentId: "doc", pageKey: "b", locale: "en" },
    });
    expect(gate).toMatchObject({ ok: false, code: "scope-mismatch" });
  });
});
