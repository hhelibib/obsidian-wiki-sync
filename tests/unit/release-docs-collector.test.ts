import { describe, expect, it } from "vitest";
import { buildChangeRecordMarkdown } from "../../src/release-docs/change-record";
import {
  RELEASE_NOTES_START,
  applyReleaseNotes,
  collectChangeRecords,
  generatedReleaseNotesPath,
  renderReleaseNotesAutoBlock,
} from "../../src/release-docs/collector";

function file(change: Parameters<typeof buildChangeRecordMarkdown>[0], path?: string) {
  return { localPath: path ?? `Changes/${change.targetVersion}/${change.changeId}.md`, markdown: buildChangeRecordMarkdown(change) };
}

describe("collectChangeRecords and release notes", () => {
  const feature = file({
    title: "OAuth2 登录",
    changeId: "ATLAS-241",
    changeType: "feature",
    targetVersion: "2.4.0",
    status: "completed",
    owner: "dev",
    summary: "支持授权码模式",
    compatibility: "需配置 OAuth Client",
    tests: "已覆盖回调测试",
  });
  const bug = file({
    title: "修复超时",
    changeId: "ATLAS-263",
    changeType: "bugfix",
    targetVersion: "2.4.0",
    status: "completed",
    owner: "dev",
    summary: "空闲后超时未恢复",
    tests: "回归通过",
  });
  const internal = file({
    title: "重构缓存",
    changeId: "ATLAS-900",
    changeType: "internal",
    targetVersion: "2.4.0",
    status: "completed",
    summary: "无用户可见变化",
  });
  const wip = file({
    title: "进行中",
    changeId: "ATLAS-901",
    changeType: "feature",
    targetVersion: "2.4.0",
    status: "in-progress",
    summary: "尚未完成",
  });

  it("includes completed public records, skips internal and incomplete, and flags duplicates", () => {
    const duplicate = file({
      title: "重复",
      changeId: "ATLAS-241",
      changeType: "bugfix",
      targetVersion: "2.4.0",
      status: "completed",
      summary: "dup",
    }, "Changes/2.4.0/dup.md");
    const collected = collectChangeRecords([feature, bug, internal, wip, duplicate], "2.4.0");
    expect(collected.included.map((item) => item.changeId).sort()).toEqual(["ATLAS-241", "ATLAS-263"]);
    expect(collected.skipped.some((item) => item.record?.changeId === "ATLAS-900")).toBe(true);
    expect(collected.skipped.some((item) => item.record?.changeId === "ATLAS-901")).toBe(true);
    expect(collected.issues.some((item) => /重复/.test(item.message))).toBe(true);
  });

  it("renders classified release notes and preserves manual edits around the auto block", () => {
    const collected = collectChangeRecords([feature, bug], "2.4.0");
    const auto = renderReleaseNotesAutoBlock("Atlas Service", "2.4.0", collected.included, { date: "2026-12-03", status: "草稿" });
    expect(auto).toContain("## 新增功能");
    expect(auto).toContain("OAuth2 登录");
    expect(auto).toContain("## 修复");
    const existing = `# 手工导读\n\n请先看迁移说明。\n\n${RELEASE_NOTES_START}\nold\n<!-- wiki-sync:release-notes:end -->\n\n## 已知问题\n- 手工保留\n`;
    const applied = applyReleaseNotes(existing, auto);
    expect(applied.usedCopyPath).toBe(false);
    expect(applied.markdown).toContain("请先看迁移说明。");
    expect(applied.markdown).toContain("## 已知问题");
    expect(applied.markdown).toContain("手工保留");
    expect(applied.markdown).toContain("OAuth2 登录");
    expect(applied.markdown).not.toContain("\nold\n");
  });

  it("does not overwrite an unmarked manual file and suggests a generated copy path", () => {
    const applied = applyReleaseNotes("# 手工维护的发布说明\n", "auto");
    expect(applied.usedCopyPath).toBe(true);
    expect(generatedReleaseNotesPath("Docs/2.4.0/release-notes.md")).toBe("Docs/2.4.0/release-notes.generated.md");
  });
});
