import { describe, expect, it } from "vitest";
import { MemoryBaselineStore } from "../../src/sync/baseline";
import { buildMergeSession, buildMergedMarkdown, revalidateMergeSession } from "../../src/merge/session";
import { findLocalPathCollisions, upsertUnifiedAfterPush, upsertUnifiedAfterPull } from "../../src/sync/unified-bridge";
import type { DocumentSyncState } from "../../src/sync/state";
import { hashPullLocal } from "../../src/pull/hash";
import { mergeMarkdownThreeWay } from "../../src/merge/markdown-blocks";

describe("merge session revalidation", () => {
  it("builds a session and blocks stale local content before apply", async () => {
    const baselines = new MemoryBaselineStore();
    const base = "# Title\n\nAlpha\n\nBeta\n";
    const local = "# Title\n\nAlpha local\n\nBeta\n";
    const remote = "# Title\n\nAlpha\n\nBeta remote\n";
    const snap = baselines.putSuccess({
      siteId: "s",
      documentId: "d",
      pageKey: "d/1/en",
      locale: "en",
      contentHash: await hashPullLocal(base),
      content: base,
    });
    const state: DocumentSyncState = {
      siteId: "s",
      documentId: "d",
      locale: "en",
      pageKey: "d/1/en",
      localPath: "Wiki/a.md",
      remotePath: "docs/a",
      remotePageId: "pid",
      baseHash: snap.contentHash,
      baseSnapshotId: snap.id,
      lastSyncedAt: 1,
      lastDirection: "push",
      conflictStatus: "needs-merge",
    };
    let localContent = local;
    const session = await buildMergeSession({
      state,
      baselines,
      readLocal: async () => localContent,
      fetchRemote: async () => ({ id: "pid", path: "docs/a", content: remote }),
    });
    expect(session.merge.clean).toBe(true);
    expect(session.merge.merged).toContain("Alpha local");
    expect(session.merge.merged).toContain("Beta remote");

    localContent = local + "\nchanged after preview\n";
    const check = await revalidateMergeSession({
      session,
      readLocal: async () => localContent,
      fetchRemote: async () => ({ id: "pid", path: "docs/a", content: remote }),
    });
    expect(check.ok).toBe(false);
  });

  it("requires resolutions for conflicting blocks", () => {
    const merge = mergeMarkdownThreeWay({
      base: "# T\n\nBody\n",
      local: "# T\n\nLocal\n",
      remote: "# T\n\nRemote\n",
    });
    expect(merge.clean).toBe(false);
    const deferred = buildMergedMarkdown(merge, merge.blocks.map(() => "defer"));
    expect(deferred.ok).toBe(false);
    const resolved = buildMergedMarkdown(merge, merge.blocks.map((b) => (b.status === "conflict" ? "remote" : "local")));
    expect(resolved.ok).toBe(true);
    if (resolved.ok) expect(resolved.markdown).toContain("Remote");
  });
});

describe("unified bridge", () => {
  it("detects localPath collisions across pageKeys", () => {
    const states: Record<string, DocumentSyncState> = {
      a: {
        siteId: "s", documentId: "d1", locale: "en", pageKey: "d1/1/en", localPath: "Wiki/a.md",
        remotePath: "a", baseHash: "1", lastSyncedAt: 1, lastDirection: "push", conflictStatus: "none",
      },
      b: {
        siteId: "s", documentId: "d2", locale: "en", pageKey: "d2/1/en", localPath: "Wiki/a.md",
        remotePath: "b", baseHash: "2", lastSyncedAt: 1, lastDirection: "pull", conflictStatus: "none",
      },
    };
    expect(findLocalPathCollisions(states)).toContain("Wiki/a.md");
  });

  it("upserts push and folds pull onto the same local identity", () => {
    const states: Record<string, DocumentSyncState> = {};
    upsertUnifiedAfterPush({
      states,
      siteId: "s",
      identity: { documentId: "d", version: "1", locale: "en", pageKey: "d/1/en" },
      localPath: "Wiki/a.md",
      remotePath: "docs/a",
      remotePageId: "pid",
      localHash: "L",
      remoteHash: "R",
    });
    upsertUnifiedAfterPull({
      states,
      siteId: "s",
      remotePageId: "pid",
      remotePath: "docs/a",
      locale: "en",
      localPath: "Wiki/a.md",
      localHash: "L2",
      remoteHash: "R2",
    });
    const values = Object.values(states);
    expect(values).toHaveLength(1);
    expect(values[0]?.pageKey).toBe("d/1/en");
    expect(values[0]?.lastDirection).toBe("pull");
    expect(values[0]?.conflictStatus).toBe("none");
  });
});
