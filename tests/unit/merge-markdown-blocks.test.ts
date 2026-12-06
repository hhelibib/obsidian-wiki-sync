import { describe, expect, it } from "vitest";
import {
  applyMergeDecisions,
  mergeMarkdownThreeWay,
  splitMarkdownBlocks,
} from "../../src/merge/markdown-blocks";
import { MemoryBaselineStore } from "../../src/sync/baseline";
import { migrateToDocumentSyncStates } from "../../src/sync/state";
import type { PageRecord } from "../../src/types/stored";
import type { PullRecord } from "../../src/types/pull";

describe("markdown block split and three-way merge", () => {
  it("splits frontmatter, headings, paragraphs, and code fences", () => {
    const blocks = splitMarkdownBlocks("---\ntitle: A\n---\n\n# Hello\n\nPara one.\n\n```js\n1\n```\n");
    expect(blocks.map((b) => b.kind)).toEqual(["frontmatter", "heading", "paragraph", "code"]);
  });

  it("auto-merges non-overlapping paragraph edits", () => {
    const base = "# Title\n\nAlpha\n\nBeta\n";
    const local = "# Title\n\nAlpha local\n\nBeta\n";
    const remote = "# Title\n\nAlpha\n\nBeta remote\n";
    const result = mergeMarkdownThreeWay({ base, local, remote });
    expect(result.clean).toBe(true);
    expect(result.merged).toContain("Alpha local");
    expect(result.merged).toContain("Beta remote");
  });

  it("conflicts when both sides edit the same block", () => {
    const base = "# Title\n\nSame block\n";
    const local = "# Title\n\nLocal edit\n";
    const remote = "# Title\n\nRemote edit\n";
    const result = mergeMarkdownThreeWay({ base, local, remote });
    expect(result.clean).toBe(false);
    expect(result.blocks.some((b) => b.status === "conflict")).toBe(true);
  });

  it("refuses to fake three-way merge without Base", () => {
    const result = mergeMarkdownThreeWay({ base: "", local: "L", remote: "R" });
    expect(result.clean).toBe(false);
    expect(result.blocks).toHaveLength(1);
    expect(result.blocks[0]?.status).toBe("conflict");
  });

  it("applies per-block resolutions", () => {
    const result = mergeMarkdownThreeWay({
      base: "# T\n\nBody\n",
      local: "# T\n\nLocal\n",
      remote: "# T\n\nRemote\n",
    });
    const resolutions = result.blocks.map((b) => (b.status === "conflict" ? "local" : "local")) as Array<"local">;
    // For non-conflict keep auto text via mapping
    const mapped = result.blocks.map((b) => (b.status === "conflict" ? "remote" as const : "local" as const));
    const applied = applyMergeDecisions(result.blocks, mapped);
    expect(applied.ok).toBe(true);
    expect(applied.markdown).toContain("Remote");
  });
});

describe("baseline store", () => {
  it("stores success snapshots, freezes conflicts, and prunes old ones", () => {
    const store = new MemoryBaselineStore({ retainPerPage: 2 });
    const a = store.putSuccess({
      siteId: "s", documentId: "d", pageKey: "p", locale: "en", contentHash: "h1", content: "one", at: 1,
    });
    store.putSuccess({
      siteId: "s", documentId: "d", pageKey: "p", locale: "en", contentHash: "h2", content: "two", at: 2,
    });
    store.freeze(a.id);
    store.putSuccess({
      siteId: "s", documentId: "d", pageKey: "p", locale: "en", contentHash: "h3", content: "three", at: 3,
    });
    store.putSuccess({
      siteId: "s", documentId: "d", pageKey: "p", locale: "en", contentHash: "h4", content: "four", at: 4,
    });
    expect(store.get(a.id)?.frozen).toBe(true);
    const listed = store.listForPage("s", "p", "en");
    expect(listed.some((item) => item.id === a.id)).toBe(true);
    expect(listed.length).toBeLessThanOrEqual(3); // frozen + retain 2
  });
});

describe("migrateToDocumentSyncStates", () => {
  it("merges push and pull records and flags dual-baseline conflicts", () => {
    const pageRecords: Record<string, PageRecord> = {
      "Wiki/a.md": {
        identity: { documentId: "doc", version: "1", locale: "en", pageKey: "doc/1/en" },
        siteId: "site",
        localPath: "Wiki/a.md",
        remotePath: "docs/a",
        remotePageId: "pid",
        lastSyncedLocalHash: "L1",
        lastSyncedRemoteHash: "R1",
        lastSyncedAt: 10,
        status: "synced",
      },
    };
    const pullRecords: Record<string, PullRecord> = {
      "site::pid::en": {
        siteId: "site",
        remotePageId: "pid",
        remotePath: "docs/a",
        locale: "en",
        localPath: "Wiki/a.md",
        lastPulledRemoteHash: "R2",
        lastPulledLocalHash: "L2",
        lastPulledAt: 11,
        status: "pulled",
      },
    };
    const states = migrateToDocumentSyncStates({ pageRecords, pullRecords });
    const one = Object.values(states)[0];
    expect(one?.migratedFrom).toBe("both");
    expect(one?.conflictStatus).toBe("needs-merge");
    expect(one?.localPath).toBe("Wiki/a.md");
  });
});
