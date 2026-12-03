import { describe, expect, it } from "vitest";
import {
  buildChangeRecordMarkdown,
  inferChangeId,
  parseChangeRecord,
} from "../../src/release-docs/change-record";

describe("change records", () => {
  it("round-trips required fields and extracts summary sections", () => {
    const markdown = buildChangeRecordMarkdown({
      title: "支持 OAuth2 登录",
      changeId: "ATLAS-241",
      changeType: "feature",
      product: "atlas-service",
      targetVersion: "2.4.0",
      status: "completed",
      owner: "dev-team",
      summary: "增加 OAuth2 登录能力。",
      compatibility: "旧客户端需升级",
      tests: "单元测试已覆盖",
      documentId: "atlas-service",
    });
    const parsed = parseChangeRecord(markdown, "Changes/2.4.0/ATLAS-241-oauth.md");
    expect(parsed.changeId).toBe("ATLAS-241");
    expect(parsed.changeType).toBe("feature");
    expect(parsed.targetVersion).toBe("2.4.0");
    expect(parsed.status).toBe("completed");
    expect(parsed.summary).toContain("OAuth2");
    expect(parsed.owner).toBe("dev-team");
    expect(parsed.tests).toContain("单元测试");
  });

  it("rejects records without a unique identity or version", () => {
    expect(() => parseChangeRecord("---\ntitle: X\nchangeType: feature\ntargetVersion: 1\nstatus: completed\n---\n")).toThrow(/changeId/);
    expect(() => parseChangeRecord("---\ntitle: X\nchangeId: A\nchangeType: nope\ntargetVersion: 1\nstatus: completed\n---\n")).toThrow(/changeType/);
    expect(() => parseChangeRecord("---\ntitle: X\nchangeId: A\nchangeType: bugfix\nstatus: completed\n---\n")).toThrow(/targetVersion/);
  });

  it("can infer a stable changeId when the user leaves it blank", () => {
    const id = inferChangeId("atlas-service", "OAuth Login", new Date("2026-12-03T12:00:00+08:00"));
    expect(id).toBe("atlas-service-20261203-oauth-login");
  });
});
