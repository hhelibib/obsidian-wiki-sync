import { stringify } from "yaml";
import { splitMarkdownFrontmatter } from "../documents/frontmatter-rewrite";

export const CHANGE_TYPES = [
  "feature",
  "improvement",
  "bugfix",
  "breaking",
  "security",
  "deprecated",
  "internal",
] as const;

export type ChangeType = (typeof CHANGE_TYPES)[number];

export const CHANGE_STATUSES = ["draft", "in-progress", "completed"] as const;
export type ChangeStatus = (typeof CHANGE_STATUSES)[number];

export const RELEASE_NOTES_SECTION_TITLES: Record<ChangeType, string> = {
  feature: "新增功能",
  improvement: "改进",
  bugfix: "修复",
  breaking: "破坏性变更",
  security: "安全",
  deprecated: "弃用",
  internal: "内部变更",
};

export interface ChangeRecord {
  title: string;
  changeId: string;
  changeType: ChangeType;
  product?: string;
  targetVersion: string;
  status: ChangeStatus;
  owner?: string;
  relatedIssue?: string;
  summary: string;
  modules?: string;
  compatibility?: string;
  tests?: string;
  /** Defaults to true except for internal records. */
  publish?: boolean;
  documentId?: string;
  pageKey?: string;
  locale?: string;
  path?: string;
  localPath?: string;
  body?: string;
}

export function isChangeType(value: string): value is ChangeType {
  return (CHANGE_TYPES as readonly string[]).includes(value);
}

export function isChangeStatus(value: string): value is ChangeStatus {
  return (CHANGE_STATUSES as readonly string[]).includes(value);
}

export function slugifyChangeTitle(title: string): string {
  const slug = title
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return slug || "change";
}

export function inferChangeId(documentId: string, title: string, now = new Date()): string {
  const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;
  const prefix = (documentId || "change").replace(/[^\p{L}\p{N}-]+/gu, "-");
  return `${prefix}-${stamp}-${slugifyChangeTitle(title)}`;
}

export function changeRecordFileName(record: Pick<ChangeRecord, "changeId" | "title">): string {
  return `${record.changeId}-${slugifyChangeTitle(record.title)}.md`;
}

export function parseChangeRecord(markdown: string, localPath?: string): ChangeRecord {
  const split = splitMarkdownFrontmatter(markdown);
  const data = split.data ?? {};
  const title = String(data.title ?? "").trim();
  const changeId = String(data.changeId ?? "").trim();
  const changeType = String(data.changeType ?? "").trim();
  const targetVersion = String(data.targetVersion ?? "").trim();
  const status = String(data.status ?? "draft").trim();
  if (!title) throw new Error("变更记录缺少 title");
  if (!changeId) throw new Error("变更记录缺少 changeId");
  if (!isChangeType(changeType)) throw new Error(`不支持的 changeType：${changeType || "(空)"}`);
  if (!targetVersion) throw new Error(`变更记录 ${changeId} 缺少 targetVersion`);
  if (!isChangeStatus(status)) throw new Error(`不支持的 status：${status}`);
  const wiki = isRecord(data.wiki) ? data.wiki : {};
  const body = split.body.trim();
  const summary = String(data.summary ?? extractSection(body, "变更摘要") ?? "").trim();
  return {
    title,
    changeId,
    changeType,
    product: optional(data.product),
    targetVersion,
    status,
    owner: optional(data.owner),
    relatedIssue: optional(data.relatedIssue),
    summary,
    modules: optional(data.modules) ?? extractSection(body, "影响范围"),
    compatibility: optional(data.compatibility) ?? extractSection(body, "兼容性与迁移"),
    tests: optional(data.tests) ?? extractSection(body, "测试与验证"),
    publish: data.publish === false || data.publish === "false" ? false : data.publish === true || data.publish === "true" ? true : changeType !== "internal",
    documentId: optional(wiki.documentId) ?? optional(data.documentId),
    pageKey: optional(wiki.pageKey),
    locale: optional(wiki.locale),
    path: optional(wiki.path),
    localPath,
    body,
  };
}

export function buildChangeRecordMarkdown(record: ChangeRecord): string {
  const frontmatter: Record<string, unknown> = {
    title: record.title,
    changeId: record.changeId,
    changeType: record.changeType,
    targetVersion: record.targetVersion,
    status: record.status,
    summary: record.summary,
  };
  if (record.product) frontmatter.product = record.product;
  if (record.owner) frontmatter.owner = record.owner;
  if (record.relatedIssue) frontmatter.relatedIssue = record.relatedIssue;
  if (record.modules) frontmatter.modules = record.modules;
  if (record.compatibility) frontmatter.compatibility = record.compatibility;
  if (record.tests) frontmatter.tests = record.tests;
  if (record.publish === false) frontmatter.publish = false;
  if (record.documentId || record.pageKey || record.path || record.locale) {
    frontmatter.wiki = {
      ...(record.documentId ? { documentId: record.documentId } : {}),
      ...(record.targetVersion ? { version: record.targetVersion } : {}),
      ...(record.pageKey ? { pageKey: record.pageKey } : {}),
      ...(record.locale ? { locale: record.locale } : {}),
      ...(record.path ? { path: record.path } : {}),
    };
  }
  const body = record.body?.trim() || [
    "## 变更摘要",
    record.summary || "",
    "",
    "## 影响范围",
    record.modules || "",
    "",
    "## 兼容性与迁移",
    record.compatibility || "",
    "",
    "## 测试与验证",
    record.tests || "",
  ].join("\n").trim();
  return `---\n${stringify(frontmatter).trim()}\n---\n\n${body}\n`;
}

function optional(value: unknown): string | undefined {
  if (typeof value === "string" && value.trim()) return value.trim();
  return undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function extractSection(body: string, heading: string): string | undefined {
  const pattern = new RegExp(`^##\\s+${heading}\\s*$([\\s\\S]*?)(?=^##\\s+|$)`, "m");
  const match = body.match(pattern);
  const text = match?.[1]?.trim();
  return text || undefined;
}
