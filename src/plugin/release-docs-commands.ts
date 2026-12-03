import { Notice, TFile } from "obsidian";
import type { WikiSyncHost } from "./host";
import { FormModal } from "../ui/form-modal";
import {
  applyReleaseNotes,
  buildChangeRecordMarkdown,
  changeRecordFileName,
  collectChangeRecords,
  generatedReleaseNotesPath,
  inferChangeId,
  isChangeType,
  renderReleaseNotesAutoBlock,
  slugifyChangeTitle,
} from "../release-docs";

function changeRootFor(plugin: WikiSyncHost, documentId: string, versionId: string): string {
  const loaded = plugin.documentManifests.find((item) => item.manifest.documentId === documentId);
  const version = loaded?.manifest.versions.find((item) => item.id === versionId);
  const root = version?.changeRecordRoot?.replace(/\/$/, "") || "Changes";
  return `${root}/${versionId}`;
}

function docsRootFor(plugin: WikiSyncHost, documentId: string, versionId: string): string {
  const loaded = plugin.documentManifests.find((item) => item.manifest.documentId === documentId);
  const version = loaded?.manifest.versions.find((item) => item.id === versionId);
  return (version?.localRoot || `Docs/${versionId}`).replace(/\/$/, "");
}

async function ensureFolder(plugin: WikiSyncHost, folder: string): Promise<void> {
  const parts = folder.split("/").filter(Boolean);
  let current = "";
  for (const part of parts) {
    current = current ? `${current}/${part}` : part;
    if (!(await plugin.app.vault.adapter.exists(current))) {
      await plugin.app.vault.adapter.mkdir(current);
    }
  }
}

export function openRecordChangeModal(plugin: WikiSyncHost): void {
  const documentId = plugin.documentManifests[0]?.manifest.documentId ?? "";
  const versionId = plugin.documentManifests[0]?.manifest.versions.at(-1)?.id ?? "";
  new FormModal(
    plugin.app,
    "记录项目功能/缺陷变更",
    [
      { key: "documentId", label: "文档集", value: documentId },
      { key: "targetVersion", label: "目标版本", value: versionId },
      { key: "changeType", label: "类型", placeholder: "feature / improvement / bugfix / breaking / security / deprecated / internal", value: "feature" },
      { key: "title", label: "标题", placeholder: "支持 OAuth2 登录" },
      { key: "summary", label: "变更摘要" },
      { key: "changeId", label: "变更 ID（可留空自动生成）" },
      { key: "owner", label: "负责人" },
      { key: "compatibility", label: "兼容性与迁移" },
      { key: "tests", label: "测试与验证" },
      { key: "createFeaturePage", label: "同时创建正式功能文档", type: "toggle", value: "false" },
    ],
    async (values) => {
      const title = String(values.title ?? "").trim();
      const summary = String(values.summary ?? "").trim();
      const docId = String(values.documentId ?? "").trim();
      const targetVersion = String(values.targetVersion ?? "").trim();
      const changeType = String(values.changeType ?? "feature").trim();
      if (!title || !summary || !docId || !targetVersion) {
        new Notice("请填写文档集、目标版本、标题和变更摘要。");
        return;
      }
      if (!isChangeType(changeType)) {
        new Notice("变更类型无效。");
        return;
      }
      const changeId = String(values.changeId ?? "").trim() || inferChangeId(docId, title);
      const folder = changeRootFor(plugin, docId, targetVersion);
      const fileName = changeRecordFileName({ changeId, title });
      const localPath = `${folder}/${fileName}`;
      if (await plugin.app.vault.adapter.exists(localPath)) {
        new Notice(`变更记录已存在：${localPath}`);
        return;
      }
      const markdown = buildChangeRecordMarkdown({
        title,
        changeId,
        changeType,
        product: docId,
        targetVersion,
        status: "completed",
        owner: String(values.owner ?? "").trim() || undefined,
        summary,
        compatibility: String(values.compatibility ?? "").trim() || undefined,
        tests: String(values.tests ?? "").trim() || undefined,
        documentId: docId,
      });
      await ensureFolder(plugin, folder);
      await plugin.app.vault.adapter.write(localPath, markdown);
      if (values.createFeaturePage) {
        const docsRoot = docsRootFor(plugin, docId, targetVersion);
        const featurePath = `${docsRoot}/features/${slugifyChangeTitle(title)}.md`;
        if (!(await plugin.app.vault.adapter.exists(featurePath))) {
          await ensureFolder(plugin, featurePath.split("/").slice(0, -1).join("/"));
          await plugin.app.vault.adapter.write(
            featurePath,
            `---\ntitle: ${title}\nwiki:\n  documentId: ${docId}\n  version: "${targetVersion}"\n  pageKey: ${docId}/${targetVersion}/${slugifyChangeTitle(title)}\n---\n\n# ${title}\n\n${summary}\n`,
          );
        }
        new Notice(`已创建变更记录和功能文档：${localPath}、${featurePath}`);
      } else {
        new Notice(`已创建变更记录：${localPath}`);
      }
      const file = plugin.app.vault.getAbstractFileByPath(localPath);
      if (file instanceof TFile) await plugin.app.workspace.getLeaf(true).openFile(file);
    },
  ).open();
}

export async function compileReleaseNotes(plugin: WikiSyncHost, documentId?: string, versionId?: string): Promise<string | null> {
  const docId = documentId || plugin.documentManifests[0]?.manifest.documentId;
  const ver = versionId || plugin.documentManifests.find((item) => item.manifest.documentId === docId)?.manifest.versions.at(-1)?.id;
  if (!docId || !ver) {
    new Notice("没有可整理的文档集或版本。");
    return null;
  }
  const folder = changeRootFor(plugin, docId, ver);
  const paths = plugin.app.vault.getMarkdownFiles()
    .map((file) => file.path.replace(/\\/g, "/"))
    .filter((path) => path === folder || path.startsWith(folder + "/"));
  const files = [];
  for (const path of paths) {
    files.push({ localPath: path, markdown: await plugin.app.vault.adapter.read(path) });
  }
  const collected = collectChangeRecords(files, ver);
  if (collected.issues.length) {
    new Notice(`整理时发现 ${collected.issues.length} 个字段问题，仍会生成草稿。`, 8000);
  }
  const loaded = plugin.documentManifests.find((item) => item.manifest.documentId === docId);
  const title = loaded?.manifest.title || docId;
  const autoBlock = renderReleaseNotesAutoBlock(title, ver, collected.included, { status: "草稿" });
  const docsRoot = docsRootFor(plugin, docId, ver);
  const preferred = `${docsRoot}/release-notes.md`;
  const existing = (await plugin.app.vault.adapter.exists(preferred)) ? await plugin.app.vault.adapter.read(preferred) : undefined;
  const applied = applyReleaseNotes(existing, autoBlock);
  const outputPath = applied.usedCopyPath ? generatedReleaseNotesPath(preferred) : preferred;
  await ensureFolder(plugin, outputPath.split("/").slice(0, -1).join("/"));
  await plugin.app.vault.adapter.write(outputPath, applied.markdown);
  if (applied.usedCopyPath) {
    new Notice(`已有手工 Release Notes 且没有自动生成标记，已写入副本：${outputPath}，未覆盖原文。`);
  } else {
    new Notice(`已整理 Release Notes 草稿：${outputPath}（纳入 ${collected.included.length} 条，跳过 ${collected.skipped.length} 条）`);
  }
  const file = plugin.app.vault.getAbstractFileByPath(outputPath);
  if (file instanceof TFile) await plugin.app.workspace.getLeaf(true).openFile(file);
  return outputPath;
}

export function openCompileReleaseNotesModal(plugin: WikiSyncHost): void {
  const documentId = plugin.documentManifests[0]?.manifest.documentId ?? "";
  const versionId = plugin.documentManifests[0]?.manifest.versions.at(-1)?.id ?? "";
  new FormModal(
    plugin.app,
    "整理版本变更",
    [
      { key: "documentId", label: "文档集", value: documentId },
      { key: "targetVersion", label: "目标版本", value: versionId },
    ],
    async (values) => {
      await compileReleaseNotes(plugin, String(values.documentId ?? "").trim(), String(values.targetVersion ?? "").trim());
    },
  ).open();
}
