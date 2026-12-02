import { ButtonComponent, ItemView, WorkspaceLeaf } from "obsidian";
import { mappingSourceLabel, type VaultMappingPreview } from "../mapping/preview";
import { renderWikiSettings } from "../settings";
import type WikiSyncPlugin from "../main";
import type { SyncReport } from "../types";

export const SYNC_VIEW_TYPE = "wiki-sync-view";

export class SyncView extends ItemView {
  constructor(
    leaf: WorkspaceLeaf,
    private readonly plugin: WikiSyncPlugin,
  ) {
    super(leaf);
  }

  getViewType(): string {
    return SYNC_VIEW_TYPE;
  }

  getDisplayText(): string {
    return "Wiki.js 同步";
  }

  getIcon(): string {
    return "upload";
  }

  async onOpen(): Promise<void> {
    this.render();
  }

  render(): void {
    const root = this.contentEl;
    root.empty();
    root.addClass("wiki-sync-view");
    root.createEl("h3", { text: "Wiki.js 同步" });
    renderWikiSettings(root.createDiv(), this.plugin);

    const actions = root.createDiv({ cls: "wiki-sync-actions" });
    this.button(actions, "映射预览", () => this.plugin.previewMappings());
    this.button(actions, "同步全部", () => this.plugin.syncAll());
    this.button(actions, "同步当前笔记", () => this.plugin.syncActive());

    this.renderPreview(root, this.plugin.lastMappingPreview);
    this.renderReport(root, this.plugin.lastReport);
  }

  private renderPreview(root: HTMLElement, preview: VaultMappingPreview | null): void {
    const section = root.createDiv({ cls: "wiki-sync-preview" });
    section.createEl("h4", { text: "映射预览" });
    if (!preview) {
      section.createEl("p", {
        cls: "wiki-sync-muted",
        text: "点击「映射预览」可在本地计算每篇笔记的目标路径、版本和语言，不会访问 Wiki.js。",
      });
      return;
    }

    section.createEl("p", {
      cls: "wiki-sync-muted",
      text: configStatus(preview),
    });

    if (preview.conflicts.length > 0) {
      const box = section.createDiv({ cls: "wiki-sync-preview-conflicts" });
      box.createEl("div", {
        cls: "wiki-sync-error",
        text: `有 ${preview.conflicts.length} 组笔记会映射到同一站点、路径和语言，不能作为可同步项。`,
      });
      const list = box.createEl("ul", { cls: "wiki-sync-log" });
      for (const conflict of preview.conflicts) {
        const target = [conflict.siteId, conflict.locale, conflict.remotePath].filter(Boolean).join(" / ");
        list.createEl("li", {
          cls: "wiki-sync-error",
          text: `${target} ← ${conflict.localPaths.join("，")}`,
        });
      }
    }

    const summary = section.createDiv({ cls: "wiki-sync-summary" });
    summary.createEl("div", {
      text: `可发布 ${preview.items.length} 篇，冲突 ${preview.rows.length - preview.items.length} 篇，未纳入映射 ${preview.skippedCount} 篇`,
    });

    if (preview.rows.length === 0) {
      section.createEl("p", {
        cls: "wiki-sync-muted",
        text: preview.configFound
          ? "没有笔记落入配置的目录或规则，也没有写 wiki.path / wikiPath 的笔记。"
          : "没有写 wiki.path 或 wikiPath 的笔记。可在库根目录添加 .wiki-sync/config.yaml 来映射整个文件夹。",
      });
      return;
    }

    const table = section.createEl("table", { cls: "wiki-sync-preview-table" });
    const head = table.createEl("thead").createEl("tr");
    for (const column of ["本地路径", "Wiki 路径", "版本", "语言", "来源"]) {
      head.createEl("th", { text: column });
    }
    const body = table.createEl("tbody");
    for (const row of preview.rows) {
      const tr = body.createEl("tr", { cls: row.status === "conflict" ? "wiki-sync-preview-conflict" : undefined });
      tr.createEl("td", { text: row.localPath });
      tr.createEl("td", { text: row.remotePath });
      tr.createEl("td", { text: row.version || "—" });
      tr.createEl("td", { text: row.locale || "—" });
      const source = mappingSourceLabel(row.source);
      tr.createEl("td", {
        text: row.status === "conflict" ? `${source} · 冲突` : source,
      });
    }
  }

  private renderReport(root: HTMLElement, report: SyncReport | null): void {
    root.createEl("h4", { text: "同步结果" });
    if (!report) {
      root.createEl("p", {
        cls: "wiki-sync-muted",
        text: "还没有同步。只有写了 wikiPath 或 wiki.path 的笔记会被推送。",
      });
      return;
    }

    const summary = root.createDiv({ cls: "wiki-sync-summary" });
    summary.createEl("div", {
      text: `新建 ${report.created}，更新 ${report.updated}，未变化 ${report.skipped}，冲突 ${report.conflicts}，远端已改 ${report.remoteChanged}，未覆盖 ${report.adopted}，失败 ${report.failed}`,
    });
    summary.createEl("div", {
      cls: "wiki-sync-muted",
      text: `未设置路径而跳过 ${report.ignored} 篇 · ${new Date(report.finishedAt).toLocaleString()}`,
    });

    const list = root.createEl("ul", { cls: "wiki-sync-log" });
    for (const item of report.items) {
      const line = list.createEl("li", {
        cls: isAlert(item.action) ? "wiki-sync-error" : undefined,
        text: `${label(item.action)} ${item.localPath}${item.message ? `：${item.message}` : ""}`,
      });
      if (item.action === "skipped") line.addClass("wiki-sync-muted");
    }
  }

  private button(parent: HTMLElement, text: string, onClick: () => void): void {
    new ButtonComponent(parent).setButtonText(text).onClick(onClick);
  }
}

function isAlert(action: SyncReport["items"][number]["action"]): boolean {
  return action === "error" || action === "conflict" || action === "remote-changed" || action === "adopted";
}

function configStatus(preview: VaultMappingPreview): string {
  if (preview.configError) {
    const path = preview.configPath ?? ".wiki-sync/config.yaml";
    return `配置 ${path} 无法使用：${preview.configError}。当前按默认规则预览写了显式路径的笔记。`;
  }
  if (preview.configFound && preview.configPath) {
    return `已加载库内 ${preview.configPath}，预览仅在本地计算。`;
  }
  return "未找到 .wiki-sync/config.yaml，仅预览写了 wiki.path 或 wikiPath 的笔记。";
}

function label(action: SyncReport["items"][number]["action"]): string {
  switch (action) {
    case "created":
      return "新建";
    case "updated":
      return "更新";
    case "skipped":
      return "跳过";
    case "conflict":
      return "冲突";
    case "remote-changed":
      return "远端已改";
    case "adopted":
      return "未覆盖";
    case "error":
      return "失败";
  }
}
