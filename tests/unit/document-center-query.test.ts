import { describe, expect, it } from "vitest";
import type { DocumentCenterRow } from "../../src/document-center/model";
import { filterDocumentCenterRows, sortDocumentCenterRows } from "../../src/document-center/query";

function row(partial: Partial<DocumentCenterRow> & Pick<DocumentCenterRow, "localPath" | "title">): DocumentCenterRow {
  return {
    pushStatus: "unmapped",
    ...partial,
  };
}

describe("filterDocumentCenterRows", () => {
  const rows: DocumentCenterRow[] = [
    row({ localPath: "Wiki/intro.md", title: "简介", documentId: "guide", pageKey: "g/1/zh", remotePath: "docs/intro", locale: "zh-CN", pushStatus: "synced" }),
    row({ localPath: "Inbox/scratch.md", title: "草稿", pushStatus: "unmapped" }),
  ];

  it("searches title, path, documentId, pageKey and wiki path without mutating source rows", () => {
    const original = rows.map((item) => item.localPath).join(",");
    expect(filterDocumentCenterRows(rows, { query: "简介" }).map((item) => item.localPath)).toEqual(["Wiki/intro.md"]);
    expect(filterDocumentCenterRows(rows, { query: "inbox" }).map((item) => item.localPath)).toEqual(["Inbox/scratch.md"]);
    expect(filterDocumentCenterRows(rows, { query: "guide" }).map((item) => item.localPath)).toEqual(["Wiki/intro.md"]);
    expect(filterDocumentCenterRows(rows, { query: "g/1/zh" }).map((item) => item.localPath)).toEqual(["Wiki/intro.md"]);
    expect(filterDocumentCenterRows(rows, { query: "docs/intro" }).map((item) => item.localPath)).toEqual(["Wiki/intro.md"]);
    expect(rows.map((item) => item.localPath).join(",")).toBe(original);
  });

  it("applies local filters without requiring network input", () => {
    expect(filterDocumentCenterRows(rows, { pushStatus: "unmapped" })).toHaveLength(1);
    expect(filterDocumentCenterRows(rows, { locale: "zh-CN", documentId: "guide" })).toHaveLength(1);
    expect(filterDocumentCenterRows(rows, { locale: "en" })).toHaveLength(0);
  });
});

describe("sortDocumentCenterRows", () => {
  it("sorts by path, title or last sync time", () => {
    const rows = [
      row({ localPath: "b.md", title: "B", lastSyncedAt: 1, pushStatus: "synced" }),
      row({ localPath: "a.md", title: "A", lastSyncedAt: 3, pushStatus: "conflict" }),
    ];
    expect(sortDocumentCenterRows(rows, "localPath").map((item) => item.localPath)).toEqual(["a.md", "b.md"]);
    expect(sortDocumentCenterRows(rows, "lastSyncedAt").map((item) => item.localPath)).toEqual(["a.md", "b.md"]);
    expect(sortDocumentCenterRows(rows, "title").map((item) => item.title)).toEqual(["A", "B"]);
  });
});
