import { ButtonComponent, ItemView, WorkspaceLeaf } from "obsidian";
import { mappingSourceLabel, type VaultMappingPreview } from "../mapping/preview";
import { renderWikiSettings } from "../settings";
import type WikiSyncPlugin from "../main";
import type { ConversionPreviewResult } from "../content/convert-preview";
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
    this.button(actions, "Markdown 转换预览", () => this.plugin.previewConversion());
    this.button(actions, "版本管理", () => this.plugin.activateVersionView());
    this.button(actions, "同步全部", () => this.plugin.syncAll());
    this.button(actions, "同步当前笔记", () => this.plugin.syncActive());
    this.button(actions, "认领当前笔记", () => this.plugin.claimActiveNote());

    this.renderPreview(root, this.plugin.lastMappingPreview);
    this.renderConversion(root, this.plugin.lastConversionPreview);
    this.renderReport(root, this.plugin.lastReport);
  }

  private renderPreview(root: HTMLElement, preview: VaultMappingPreview | null): void {
    const section = root.createDiv({ cls: "wiki-sync-preview" });
    section.createEl("h4", { text: "映射预览" });
    if (!preview) {
      section.createEl("p", {
        cls: "wiki-sync-muted",
        text: "点击「映射预览」只计算路径映射，不会访问 Wiki.js。完整 create/update/skip/conflict 计划需要检查远端；未检查远端时不能把映射命中当作可发布。",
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

    if (preview.items.length > 0) {
      const plan = section.createDiv({ cls: "wiki-sync-execution-plan" });
      plan.createEl("div", { cls: "wiki-sync-muted", text: "本次将执行" });
      const list = plan.createEl("ul", { cls: "wiki-sync-log" });
      for (const row of preview.items) {
        const site = [row.siteId, row.locale, row.remotePath].filter(Boolean).join(" / ");
        list.createEl("li", { text: `${row.localPath} → ${site}` });
      }
    }

    const table = section.createEl("table", { cls: "wiki-sync-preview-table" });
    const head = table.createEl("thead").createEl("tr");
    for (const column of ["本地路径", "Wiki 路径", "版本", "语言", "来源"]) {
      head.createEl("th", { text: column });
    }
    const body = table.createEl("tbody");
    for (const row of preview.rows) {
      const alert = row.status === "conflict" || row.status === "invalid";
      const tr = body.createEl("tr", { cls: alert ? "wiki-sync-preview-conflict" : undefined });
      tr.createEl("td", { text: row.localPath });
      tr.createEl("td", { text: row.remotePath });
      tr.createEl("td", { text: row.version || "—" });
      tr.createEl("td", { text: row.locale || "—" });
      const source = mappingSourceLabel(row.source);
      const statusLabel = row.status === "conflict" ? "冲突" : row.status === "invalid" ? (row.message || "无效") : "";
      tr.createEl("td", {
        text: statusLabel ? `${source} · ${statusLabel}` : source,
      });
    }
  }

  private renderConversion(root: HTMLElement, preview: ConversionPreviewResult | null): void {
    const section = root.createDiv({ cls: "wiki-sync-preview wiki-sync-conversion-preview" });
    section.createEl("h4", { text: "Markdown 转换预览" });
    if (!preview) {
      section.createEl("p", {
        cls: "wiki-sync-muted",
        text: "点击「Markdown 转换预览」可在本地查看链接、嵌入和附件转换结果，不会上传或访问 Wiki.js。",
      });
      return;
    }

    const blocked = preview.items.filter((item) => item.errors.length).length;
    const warned = preview.items.filter((item) => item.warnings.length).length;
    section.createEl("p", {
      cls: "wiki-sync-muted",
      text: `已预览 ${preview.items.length} 篇笔记。${blocked ? `其中 ${blocked} 篇存在会阻止发布的附件问题。` : ""}${warned ? ` ${warned} 篇有提示。` : ""}`.trim(),
    });

    if (!preview.items.length) {
      section.createEl("p", { cls: "wiki-sync-muted", text: "库里没有 Markdown 笔记。" });
      return;
    }

    for (const item of preview.items) {
      const row = section.createDiv({ cls: "wiki-sync-conversion-item" });
      const heading = row.createDiv({ cls: "wiki-sync-conversion-heading" });
      heading.createEl("strong", { text: item.localPath });
      heading.createSpan({
        cls: item.errors.length ? "wiki-sync-error" : item.warnings.length ? "wiki-sync-muted" : "wiki-sync-muted",
        text: item.errors.length ? "会阻止发布" : item.warnings.length ? "有提示" : "可转换",
      });
      for (const error of item.errors) {
        row.createEl("p", { cls: "wiki-sync-error", text: error });
      }
      for (const warning of item.warnings) {
        row.createEl("p", { cls: "wiki-sync-muted", text: warning });
      }
      row.createEl("pre", { cls: "wiki-sync-preview-markdown", text: item.markdown });
    }
  }

  private renderReport(root: HTMLElement, report: SyncReport | null): void {
    root.createEl("h4", { text: "同步结果" });
    if (this.plugin.lastOperator) {
      root.createEl("p", {
        cls: "wiki-sync-muted",
        text: `上次识别用户（仅供展示，不会当作本次审计身份）：${this.plugin.lastOperator.name}`,
      });
    }
    if (!report) {
      root.createEl("p", {
        cls: "wiki-sync-muted",
        text: "还没有同步。写了 wikiPath / wiki.path 的笔记，以及命中目录映射或规则的笔记会被推送。若因无基线被 adopt 拦住，可用「认领当前笔记」建立本机基线。",
      });
      return;
    }

    const summary = root.createDiv({ cls: "wiki-sync-summary" });
    summary.createEl("div", {
      text: `新建 ${report.created}，更新 ${report.updated}，未变化 ${report.skipped}，冲突 ${report.conflicts}，远端已改 ${report.remoteChanged}，未覆盖 ${report.adopted}，失败 ${report.failed}`,
    });
    const operatorLine = report.operatorVerified && report.operator
      ? ` · 操作者 ${report.operator.name}（whoami 已确认）`
      : " · 本次未能确认操作者，未沿用上次识别用户";
    summary.createEl("div", {
      cls: "wiki-sync-muted",
      text: `未设置路径而跳过 ${report.ignored} 篇 · ${new Date(report.finishedAt).toLocaleString()}${operatorLine}`,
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
