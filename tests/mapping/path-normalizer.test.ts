import { describe, expect, it } from "vitest";
import {
  normalizeLocalPath,
  normalizeRemotePath,
  PathNormalizeError,
  toLocalMarkdownPath,
  toRemotePagePath,
} from "../../src/mapping/path-normalizer";

describe("normalizeLocalPath", () => {
  it("unifies separators and drops . segments", () => {
    expect(normalizeLocalPath("技术文档\\advanced\\./deployment.md")).toBe("技术文档/advanced/deployment.md");
  });

  it("preserves case and unicode", () => {
    expect(normalizeLocalPath("Docs/API Guide.md")).toBe("Docs/API Guide.md");
  });

  it("rejects empty and .. escape", () => {
    expect(() => normalizeLocalPath("")).toThrow(PathNormalizeError);
    expect(() => normalizeLocalPath("../outside.md")).toThrow(/escapes/);
    expect(() => normalizeLocalPath("a/../../b.md")).toThrow(/escapes/);
  });
});

describe("normalizeRemotePath", () => {
  it("adds leading slash, strips trailing slash and .md", () => {
    expect(normalizeRemotePath("docs/advanced/deployment.md")).toBe("/docs/advanced/deployment");
    expect(normalizeRemotePath("/docs/")).toBe("/docs");
    expect(normalizeRemotePath("/")).toBe("/");
  });

  it("preserves case and special characters in segments", () => {
    expect(normalizeRemotePath("/Docs/API (v2)/#draft")).toBe("/Docs/API (v2)/#draft");
  });

  it("rejects ..", () => {
    expect(() => normalizeRemotePath("/docs/../etc")).toThrow(/escapes/);
  });
});

describe("toRemotePagePath / toLocalMarkdownPath", () => {
  it("round-trips relative markdown paths", () => {
    expect(toRemotePagePath("advanced/deployment.md")).toBe("advanced/deployment");
    expect(toLocalMarkdownPath("advanced/deployment")).toBe("advanced/deployment.md");
  });

  it("is deterministic", () => {
    const a = toRemotePagePath("x/Y Z.md");
    const b = toRemotePagePath("x/Y Z.md");
    expect(a).toBe(b);
    expect(a).toBe("x/Y Z");
  });
});
