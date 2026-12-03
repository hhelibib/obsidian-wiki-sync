import type { ChangeRecord } from "./change-record";
import { RELEASE_NOTES_SECTION_TITLES, parseChangeRecord } from "./change-record";

export const RELEASE_NOTES_START = "<!-- wiki-sync:release-notes:start -->";
export const RELEASE_NOTES_END = "<!-- wiki-sync:release-notes:end -->";

export interface ChangeRecordIssue {
  localPath?: string;
  changeId?: string;
  message: string;
}

export interface CollectedChanges {
  records: ChangeRecord[];
  included: ChangeRecord[];
  skipped: Array<{ record?: ChangeRecord; reason: string; localPath?: string }>;
  issues: ChangeRecordIssue[];
}

export interface ReleaseNotesDraft {
  markdown: string;
  autoBlock: string;
  usedCopyPath: boolean;
}

const SECTION_ORDER = ["breaking", "security", "feature", "improvement", "bugfix", "deprecated"] as const;

export function collectChangeRecords(
  files: Array<{ localPath: string; markdown: string }>,
  targetVersion: string,
): CollectedChanges {
  const records: ChangeRecord[] = [];
  const issues: ChangeRecordIssue[] = [];
  const skipped: CollectedChanges["skipped"] = [];
  const seen = new Set<string>();

  for (const file of files) {
    let record: ChangeRecord;
    try {
      record = parseChangeRecord(file.markdown, file.localPath);
    } catch (error) {
      issues.push({ localPath: file.localPath, message: error instanceof Error ? error.message : String(error) });
      continue;
    }
    if (seen.has(record.changeId)) {
      issues.push({ localPath: file.localPath, changeId: record.changeId, message: `changeId ${record.changeId} 重复` });
      continue;
    }
    seen.add(record.changeId);
    records.push(record);
    if (record.targetVersion !== targetVersion) {
      skipped.push({ record, reason: `targetVersion 为 ${record.targetVersion}，不是 ${targetVersion}`, localPath: file.localPath });
      continue;
    }
    if (record.status !== "completed") {
      skipped.push({ record, reason: `状态为 ${record.status}，尚未完成`, localPath: file.localPath });
      continue;
    }
    if (record.changeType === "internal" || record.publish === false) {
      skipped.push({ record, reason: "内部或未勾选公开，不进入对外 Release Notes", localPath: file.localPath });
      continue;
    }
    if (!record.owner) {
      issues.push({ localPath: file.localPath, changeId: record.changeId, message: "缺少负责人 owner" });
    }
    if (!record.tests) {
      issues.push({ localPath: file.localPath, changeId: record.changeId, message: "缺少测试与验证" });
    }
    if ((record.changeType === "breaking" || record.changeType === "feature") && !record.compatibility) {
      issues.push({ localPath: file.localPath, changeId: record.changeId, message: "缺少兼容性说明" });
    }
    records[records.length - 1] = record;
  }

  const included = records.filter(
    (record) =>
      record.targetVersion === targetVersion &&
      record.status === "completed" &&
      record.changeType !== "internal" &&
      record.publish !== false,
  );
  return { records, included, skipped, issues };
}

export function renderReleaseNotesAutoBlock(
  productTitle: string,
  version: string,
  records: ChangeRecord[],
  options?: { date?: string; status?: string },
): string {
  const date = options?.date ?? "";
  const status = options?.status ?? "草稿";
  const lines = [
    `# ${productTitle} ${version} Release Notes`,
    "",
    date ? `发布日期：${date}` : "发布日期：待定",
    `状态：${status}`,
    "",
  ];
  for (const type of SECTION_ORDER) {
    const items = records.filter((record) => record.changeType === type);
    if (!items.length) continue;
    lines.push(`## ${RELEASE_NOTES_SECTION_TITLES[type]}`);
    for (const item of items) {
      const summary = item.summary ? `：${item.summary.replace(/\s+/g, " ").trim()}` : "";
      lines.push(`- **${item.title}**${summary}`);
    }
    lines.push("");
  }
  return lines.join("\n").trim() + "\n";
}

export function wrapReleaseNotesBlock(autoBlock: string): string {
  return `${RELEASE_NOTES_START}\n${autoBlock.trim()}\n${RELEASE_NOTES_END}\n`;
}

/**
 * Update only the auto-generated block. If an existing file has manual content
 * and no markers, do not overwrite it — callers should write a sibling copy.
 */
export function applyReleaseNotes(existing: string | undefined, autoBlock: string): { markdown: string; usedCopyPath: boolean } {
  const wrapped = wrapReleaseNotesBlock(autoBlock);
  if (!existing || !existing.trim()) {
    return { markdown: wrapped, usedCopyPath: false };
  }
  const start = existing.indexOf(RELEASE_NOTES_START);
  const end = existing.indexOf(RELEASE_NOTES_END);
  if (start >= 0 && end > start) {
    const after = end + RELEASE_NOTES_END.length;
    const markdown = `${existing.slice(0, start)}${wrapped}${existing.slice(after).replace(/^\r?\n/, "")}`;
    return { markdown, usedCopyPath: false };
  }
  return { markdown: wrapped, usedCopyPath: true };
}

export function generatedReleaseNotesPath(preferredPath: string): string {
  return preferredPath.replace(/\.md$/i, "") + ".generated.md";
}
