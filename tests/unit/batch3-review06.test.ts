import { describe, expect, it } from "vitest";
import { computeVirtualWindow, sliceVirtualWindow } from "../../src/document-center/virtual-list";
import { mergeDocumentCenterIndex } from "../../src/document-center/incremental";
import { buildBatchPlanPreview, runBatchOpenSingleItemFlows } from "../../src/document-center/batch";
import type { DocumentCenterRow } from "../../src/document-center/model";
import { compareVersionCode, normalizeVersionCode, parseVersionCode } from "../../src/documents/version-code";

function row(partial: Partial<DocumentCenterRow> & Pick<DocumentCenterRow, "localPath" | "title">): DocumentCenterRow {
  return {
    pushStatus: "synced",
    ...partial,
  } as DocumentCenterRow;
}

describe("P2-01 strict SemVer", () => {
  it("rejects leading zeros in core and numeric prerelease", () => {
    expect(parseVersionCode("01.0.0")).toBeNull();
    expect(parseVersionCode("1.02.0")).toBeNull();
    expect(parseVersionCode("1.0.03")).toBeNull();
    expect(parseVersionCode("1.0.0-01")).toBeNull();
    expect(parseVersionCode("1.0.0-alpha.01")).toBeNull();
    expect(parseVersionCode("1.0.0-alpha.1")).not.toBeNull();
    expect(normalizeVersionCode("01")).toBeNull();
    expect(normalizeVersionCode("2")).toBe("2.0.0");
  });

  it("compares prerelease by ASCII and large numeric identifiers without Number precision loss", () => {
    expect(compareVersionCode("1.0.0-alpha", "1.0.0-beta")).toBeLessThan(0);
    expect(compareVersionCode("1.0.0-beta", "1.0.0-alpha")).toBeGreaterThan(0);
    const bigA = "1.0.0-" + "9".repeat(20);
    const bigB = "1.0.0-" + "1" + "0".repeat(20);
    expect(compareVersionCode(bigA, bigB)).toBeLessThan(0);
  });
});

describe("P2-02 virtual window scroll math", () => {
  it("advances window when scrollTop increases for 201+ rows", () => {
    const top = computeVirtualWindow({ total: 201, scrollTop: 0, viewportHeight: 640, itemHeight: 44 });
    const mid = computeVirtualWindow({ total: 1000, scrollTop: 44 * 50, viewportHeight: 640, itemHeight: 44 });
    const endScrollTop = Math.max(0, 10000 * 44 - 640);
    const end = computeVirtualWindow({ total: 10000, scrollTop: endScrollTop, viewportHeight: 640, itemHeight: 44 });
    expect(top.start).toBe(0);
    expect(top.scrollHeight).toBe(201 * 44);
    expect(mid.start).toBeGreaterThan(0);
    expect(sliceVirtualWindow(Array.from({ length: 1000 }, (_, i) => i), mid)[0]).toBe(mid.start);
    expect(end.end).toBe(10000);
    expect(end.start).toBeGreaterThan(9000);
    expect(end.offset).toBe(end.start * 44);
  });
});

describe("P2-03 incremental index merge", () => {
  it("updates, inserts, deletes, and renames via remove+add", () => {
    const previous = [row({ localPath: "a.md", title: "A" }), row({ localPath: "b.md", title: "B" })];
    const updated = [row({ localPath: "a.md", title: "A2", pushStatus: "local-changed" }), row({ localPath: "c.md", title: "C" })];
    const merged = mergeDocumentCenterIndex(previous, updated, ["b.md"]);
    expect(merged.map((item) => item.localPath)).toEqual(["a.md", "c.md"]);
    expect(merged.find((item) => item.localPath === "a.md")?.title).toBe("A2");
  });
});

describe("P2-04 batch preview runner", () => {
  it("labels preview mode and opens single-item flows with cancel/partial results", async () => {
    const preview = buildBatchPlanPreview([
      row({ localPath: "push.md", title: "P", pushStatus: "local-changed" }),
      row({ localPath: "conflict.md", title: "C", pushStatus: "conflict" }),
      row({ localPath: "ok.md", title: "O", pushStatus: "synced" }),
    ]);
    expect(preview.modeLabel).toMatch(/不会一键写入|单项/);
    let cancelAfter = 1;
    const opened: string[] = [];
    const { results, cancelled } = await runBatchOpenSingleItemFlows({
      preview,
      shouldCancel: () => {
        if (opened.length >= cancelAfter) return true;
        return false;
      },
      openItem: async (item) => {
        opened.push(item.localPath);
      },
    });
    expect(opened.length).toBe(1);
    expect(cancelled).toBe(true);
    expect(results.some((item) => item.status === "cancelled")).toBe(true);
    expect(results.some((item) => item.status === "skipped")).toBe(true);
  });
});
