import { describe, expect, it } from "vitest";
import type { DocumentCenterRow } from "../../src/document-center/model";
import { buildDocumentCenterTree, flattenTreeFiles } from "../../src/document-center/tree";
import { computeVirtualWindow, sliceVirtualWindow } from "../../src/document-center/virtual-list";
import { buildRecycleBinRows } from "../../src/document-center/recycle";
import { buildBatchPlanPreview } from "../../src/document-center/batch";
import { listConflictTodos, listFailedTasks } from "../../src/document-center/conflict-todo";
import { mergeDocumentCenterIndex } from "../../src/document-center/incremental";

function row(partial: Partial<DocumentCenterRow> & Pick<DocumentCenterRow, "localPath" | "title">): DocumentCenterRow {
  return { pushStatus: "synced", ...partial };
}

describe("document center 0.8.0 helpers", () => {
  it("builds document/version/folder/file tree", () => {
    const rows = [
      row({ localPath: "Guide/2.3.0/a.md", title: "A", documentId: "guide", version: "2.3.0", pushStatus: "conflict" }),
      row({ localPath: "Guide/2.3.0/b.md", title: "B", documentId: "guide", version: "2.3.0" }),
      row({ localPath: "Other/x.md", title: "X", documentId: "other", version: "1.0.0", pushStatus: "error" }),
    ];
    const tree = buildDocumentCenterTree(rows);
    expect(tree.map((n) => n.label)).toEqual(["guide", "other"]);
    expect(tree[0].children[0].kind).toBe("version");
    expect(flattenTreeFiles(tree)).toHaveLength(3);
    expect(tree[0].counts.conflicts).toBe(1);
    expect(tree[1].counts.errors).toBe(1);
  });

  it("windows large lists", () => {
    const items = Array.from({ length: 1000 }, (_, i) => i);
    const window = computeVirtualWindow({ total: items.length, scrollTop: 400, viewportHeight: 200, itemHeight: 20 });
    expect(window.start).toBeGreaterThan(0);
    expect(sliceVirtualWindow(items, window).length).toBe(window.end - window.start);
    expect(sliceVirtualWindow(items, window)[0]).toBe(window.start);
  });

  it("builds recycle bin, conflict todos, failed tasks and batch preview", () => {
    const rows = [
      row({ localPath: "a.md", title: "A", pushStatus: "conflict", lastError: "merge" }),
      row({ localPath: "b.md", title: "B", pushStatus: "error", lastError: "boom" }),
      row({ localPath: "c.md", title: "C", pushStatus: "local-changed" }),
    ];
    expect(listConflictTodos(rows)).toHaveLength(1);
    expect(listFailedTasks(rows).map((r) => r.localPath)).toEqual(["a.md", "b.md"]);
    const batch = buildBatchPlanPreview(rows);
    expect(batch.selected).toBe(3);
    expect(batch.items.find((i) => i.localPath === "a.md")?.action).toBe("open-merge");
    const recycle = buildRecycleBinRows({
      deletionRecords: {
        d1: {
          id: "d1",
          attempts: 1,
          createdAt: 1,
          finishedAt: 2,
          plan: {
            siteId: "s",
            localPath: "drop.md",
            remotePath: "r",
            remotePageId: "p",
            locale: "zh-CN",
            documentId: "doc",
            pageKey: "k",
            status: "deleted",
            selected: true,
          },
        },
      },
    });
    expect(recycle[0].status).toBe("deleted-local-kept");
  });

  it("merges incremental index updates", () => {
    const prev = [row({ localPath: "a.md", title: "A" }), row({ localPath: "b.md", title: "B" })];
    const next = mergeDocumentCenterIndex(prev, [row({ localPath: "a.md", title: "A2", pushStatus: "local-changed" })], ["b.md"]);
    expect(next).toHaveLength(1);
    expect(next[0].title).toBe("A2");
  });
});
