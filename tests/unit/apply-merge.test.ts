import { describe, expect, it, vi } from "vitest";
import { applyConfirmedMerge } from "../../src/merge/apply-merge";
import { MemoryBaselineStore } from "../../src/sync/baseline";
import { documentSyncKey, type DocumentSyncState } from "../../src/sync/state";
import type { MergeSessionSnapshot } from "../../src/merge/session";
import { hashPullLocal } from "../../src/pull/hash";

function session(partial: Partial<MergeSessionSnapshot> = {}): MergeSessionSnapshot {
  return {
    siteId: "site",
    localPath: "note.md",
    remotePath: "note",
    remotePageId: "p1",
    locale: "en",
    documentId: "doc",
    pageKey: "note",
    versionCode: "1.0.0",
    baseContent: "base\n",
    localContent: "local\n",
    remoteContent: "remote\n",
    baseHash: "bh",
    localHash: "lh",
    remoteHash: "rh",
    merge: { clean: true, merged: "merged\n", blocks: [] },
    ...partial,
  };
}

describe("applyConfirmedMerge (P1-06)", () => {
  it("rolls back local and does not update Base when remote PATCH fails", async () => {
    const baselines = new MemoryBaselineStore();
    const states: Record<string, DocumentSyncState> = {};
    let local = "local\n";
    const journals: string[] = [];

    const localHash = await hashPullLocal("local\n");
    const remoteHash = await hashPullLocal("remote\n");
    const baseHash = await hashPullLocal("base\n");
    const snap = session({ localHash, remoteHash, baseHash });

    await expect(
      applyConfirmedMerge({
        session: snap,
        finalMarkdown: "merged\n",
        states,
        baselines,
        client: {
          updatePage: vi.fn(async () => {
            throw new Error("patch failed");
          }),
        } as any,
        readLocal: async () => local,
        writeLocal: async (md) => {
          local = md;
        },
        fetchRemote: async () => ({ id: "p1", path: "note", content: "remote\n" }),
        onJournal: (j) => journals.push(j.phase),
      }),
    ).rejects.toThrow(/远端写入失败/);

    expect(local).toBe("local\n");
    expect(baselines.listForPage("site", "note", "en", "doc", "1.0.0")).toHaveLength(0);
    const key = documentSyncKey("site", "note", "en", "doc", "1.0.0");
    expect(states[key]?.conflictStatus).toBe("resolved-pending-write");
    expect(journals).toContain("rolled-back-local");
  });

  it("rejects Base update when remote re-read hash mismatches", async () => {
    const baselines = new MemoryBaselineStore();
    const states: Record<string, DocumentSyncState> = {};
    let local = "local\n";
    const localHash = await hashPullLocal("local\n");
    const remoteHash = await hashPullLocal("remote\n");
    const baseHash = await hashPullLocal("base\n");
    const snap = session({ localHash, remoteHash, baseHash });
    let fetchCount = 0;

    await expect(
      applyConfirmedMerge({
        session: snap,
        finalMarkdown: "merged\n",
        states,
        baselines,
        client: {
          updatePage: vi.fn(async () => undefined),
        } as any,
        readLocal: async () => local,
        writeLocal: async (md) => {
          local = md;
        },
        fetchRemote: async () => {
          fetchCount += 1;
          // First call is revalidate (must match session.remoteHash); later call is post-write verify.
          if (fetchCount === 1) return { id: "p1", path: "note", content: "remote\n" };
          return { id: "p1", path: "note", content: "server-normalized\n" };
        },
      }),
    ).rejects.toThrow(/不一致/);

    expect(baselines.listForPage("site", "note", "en", "doc", "1.0.0")).toHaveLength(0);
  });

  it("commits Base only after remote re-read matches", async () => {
    const baselines = new MemoryBaselineStore();
    const states: Record<string, DocumentSyncState> = {};
    let local = "local\n";
    const localHash = await hashPullLocal("local\n");
    const remoteHash = await hashPullLocal("remote\n");
    const baseHash = await hashPullLocal("base\n");
    const snap = session({ localHash, remoteHash, baseHash });
    const merged = "merged\n";
    let fetchCount = 0;

    const result = await applyConfirmedMerge({
      session: snap,
      finalMarkdown: merged,
      states,
      baselines,
      client: {
        updatePage: vi.fn(async () => undefined),
      } as any,
      readLocal: async () => local,
      writeLocal: async (md) => {
        local = md;
      },
      fetchRemote: async () => {
        fetchCount += 1;
        if (fetchCount === 1) return { id: "p1", path: "note", content: "remote\n" };
        return { id: "p1", path: "note", content: merged };
      },
    });

    expect(local).toBe(merged);
    expect(result.localHash).toBe(result.remoteHash);
    expect(baselines.listForPage("site", "note", "en", "doc", "1.0.0")).toHaveLength(1);
    const key = documentSyncKey("site", "note", "en", "doc", "1.0.0");
    expect(states[key]?.conflictStatus).toBe("none");
    expect(states[key]?.baseSnapshotId).toBeTruthy();
  });
});
