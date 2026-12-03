import { MarkdownView, Notice, TFile } from "obsidian";
import type { WikiSyncHost } from "./host";
import { MAPPING_CONFIG_PATHS } from "../mapping/vault";

export async function openDocumentCenterFile(plugin: WikiSyncHost, localPath: string): Promise<void> {
  const file = plugin.app.vault.getAbstractFileByPath(localPath);
  if (!(file instanceof TFile)) {
    new Notice(`找不到文件：${localPath}`);
    return;
  }
  await plugin.app.workspace.getLeaf(true).openFile(file);
}

export async function openMappingConfig(plugin: WikiSyncHost): Promise<void> {
  for (const path of MAPPING_CONFIG_PATHS) {
    const file = plugin.app.vault.getAbstractFileByPath(path);
    if (file instanceof TFile) {
      await plugin.app.workspace.getLeaf(true).openFile(file);
      return;
    }
  }
  new Notice("未找到 .wiki-sync/config.yaml，未在表格中直接修改映射。");
}

export function historyLinesForPath(plugin: WikiSyncHost, localPath: string): string[] {
  const entries = (plugin.syncHistory ?? [])
    .filter((entry) => entry.localPath === localPath)
    .sort((a, b) => b.at - a.at)
    .slice(0, 20);
  if (!entries.length) return ["没有本地同步历史。当前没有受支持的远端修订历史 API，因此不展示伪装的远端历史。"];
  return entries.map((entry) => {
    const time = new Date(entry.at).toISOString();
    const actor = entry.operatorVerified && entry.operator?.name ? `  ·  ${entry.operator.name}` : "";
    return `${time}  ${entry.action}${actor}${entry.message ? `  ·  ${entry.message}` : ""}`;
  });
}

export async function revealActiveInCenter(plugin: WikiSyncHost): Promise<void> {
  const view = plugin.app.workspace.getActiveViewOfType(MarkdownView);
  if (!view?.file) {
    new Notice("当前没有打开的 Markdown 笔记。");
    return;
  }
  await plugin.activateDocumentCenterView();
}
