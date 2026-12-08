import { describe, expect, it } from "vitest";
import { analyzeConflict } from "../../src/sync/conflict-analyzer";

describe("analyzeConflict", () => {
  it("reports no-base without inventing a baseline", () => {
    const result = analyzeConflict({
      local: {
        contentHash: "a",
        normalizedContent: "L",
        pluginProperties: {},
        obsidianProperties: { title: "L" },
      },
      remote: {
        contentHash: "b",
        normalizedContent: "R",
        pluginProperties: {},
        obsidianProperties: { title: "R" },
      },
    });
    expect(result.outcome).toBe("no-base");
    expect(result.canAutoApply).toBe(false);
  });

  it("detects local-only, remote-only, and overlapping conflicts", () => {
    const base = {
      contentHash: "base",
      normalizedContent: "base body",
      pluginProperties: { documentId: "d", versionCode: "1.0.0", locale: "zh-CN" },
      obsidianProperties: { title: "T", status: "open" },
    };

    expect(
      analyzeConflict({
        base,
        local: { ...base, contentHash: "local", normalizedContent: "local body", obsidianProperties: { title: "T", status: "done" } },
        remote: { ...base },
      }).outcome,
    ).toBe("local-only");

    expect(
      analyzeConflict({
        base,
        local: { ...base },
        remote: { ...base, contentHash: "remote", normalizedContent: "remote body" },
      }).outcome,
    ).toBe("remote-only");

    const conflict = analyzeConflict({
      base,
      local: {
        ...base,
        contentHash: "l",
        normalizedContent: "local body",
        obsidianProperties: { title: "Local", status: "done" },
      },
      remote: {
        ...base,
        contentHash: "r",
        normalizedContent: "remote body",
        obsidianProperties: { title: "Remote", status: "blocked" },
      },
    });
    expect(conflict.outcome).toBe("conflict");
    expect(conflict.canAutoApply).toBe(false);
    expect(conflict.propertyDiffs.some((d) => d.key === "title" && d.outcome === "conflict")).toBe(true);
  });
});
