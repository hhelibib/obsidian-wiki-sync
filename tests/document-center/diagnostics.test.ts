import { describe, expect, it } from "vitest";
import { aggregateDocumentCenter } from "../../src/document-center/aggregate";
import { diagnoseDocument, formatDiagnosticsSummary } from "../../src/document-center/diagnostics";

describe("diagnoseDocument", () => {
  it("reports mapping-missing and identity-unclaimed", () => {
    const diags = diagnoseDocument({
      localPath: "notes/a.md",
      mappingStatus: "unmapped",
      frontmatter: { title: "A" },
    });
    expect(diags.some((d) => d.code === "mapping-missing")).toBe(true);
    expect(diags.some((d) => d.code === "identity-unclaimed")).toBe(true);
    expect(formatDiagnosticsSummary(diags)).toContain("mapping-missing");
  });

  it("flags legacy-path-mismatch and needs-version-initialization", () => {
    const diags = diagnoseDocument({
      localPath: "notes/a.md",
      mappedRemotePath: "/docs/a",
      mappingStatus: "mapped",
      siteId: "site-1",
      frontmatter: {
        wikiPath: "old/path",
        wiki: { documentId: "doc_1", locale: "zh-CN" },
      },
    });
    expect(diags.some((d) => d.code === "legacy-path-mismatch")).toBe(true);
    expect(diags.some((d) => d.code === "needs-version-initialization")).toBe(true);
  });

  it("reports metadata-duplicated from markdown", () => {
    const block = [
      "```yaml",
      "obsidian-wiki-sync-metadata:",
      "  schemaVersion: 1",
      "  properties:",
      "    title: x",
      "```",
    ].join("\n");
    const md = `${block}\n\n${block}\n`;
    const diags = diagnoseDocument({
      localPath: "notes/a.md",
      mappedRemotePath: "/docs/a",
      mappingStatus: "mapped",
      markdown: md,
      siteId: "site-1",
    });
    expect(diags.some((d) => d.code === "metadata-duplicated")).toBe(true);
  });

  it("flags conflict-pending and base-missing", () => {
    const diags = diagnoseDocument({
      localPath: "notes/a.md",
      mappedRemotePath: "/a",
      mappingStatus: "mapped",
      hasBaseSnapshot: false,
      conflictPending: true,
    });
    expect(diags.some((d) => d.code === "base-missing")).toBe(true);
    expect(diags.some((d) => d.code === "conflict-pending")).toBe(true);
  });
});

describe("aggregateDocumentCenter diagnostics", () => {
  it("attaches diagnosticsSummary on rows", () => {
    const rows = aggregateDocumentCenter({
      files: [
        {
          localPath: "notes/a.md",
          frontmatter: { title: "A", wikiPath: "legacy" },
        },
      ],
      mappingRows: [
        {
          localPath: "notes/a.md",
          remotePath: "/docs/a",
          siteId: "site-1",
          locale: "zh-CN",
          version: "1.0.0",
          documentId: "doc_1",
          pageKey: "doc_1/1.0.0/zh-CN",
          strategy: "same",
          source: "rule",
          status: "mapped",
        },
      ],
      basePresence: { "notes/a.md": false },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].diagnostics?.length).toBeGreaterThan(0);
    expect(rows[0].diagnosticsSummary).toBeTruthy();
  });
});
