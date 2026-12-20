import { ItemView, Setting, TFile, WorkspaceLeaf } from "obsidian";
import { mappingSourceLabel, type VaultMappingPreview } from "../mapping/preview";
import type WikiSyncPlugin from "../main";
import type { ConversionPreviewResult } from "../content/convert-preview";
import type { SyncReport } from "../types";

export const SYNC_VIEW_TYPE = "wiki-sync-view";

export class SyncView extends ItemView {
  constructor(leaf: WorkspaceLeaf, private readonly plugin: WikiSyncPlugin) { super(leaf); }
  getViewType(): string { return SYNC_VIEW_TYPE; }
  getDisplayText(): string { return "Wiki.js 同步"; }
  getIcon(): string { return "upload"; }
  async onOpen(): Promise<void> { this.render(); }

  render(): void {
    const root = this.contentEl;
    root.empty();
    root.addClass("wiki-sync-home");

    const heading = root.createDiv({ cls: "wiki-sync-home-heading" });
    heading.createEl("h2", { text: "Wiki.js" });
    heading.createEl("span", { cls: "wiki-sync-muted", text: "写作同步" });

    const active = this.plugin.app.workspace.getActiveFile();
    const card = root.createDiv({ cls: "wiki-sync-current-card" });
    card.createEl("div", { cls: "wiki-sync-eyebrow", text: "当前笔记" });
    card.createEl("h3", { text: active?.basename || "还没有打开笔记" });
    if (active) {
      card.createEl("p", { cls: "wiki-sync-muted", text: active.path });
      card.createEl("p", { cls: "wiki-sync-target", text: `目标：${this.targetFor(active)}` });
      const last = this.plugin.lastReport?.items.find((item) => item.localPath === active.path);
      if (last) card.createEl("p", { cls: resultClass(last.action), text: `${label(last.action)}${last.message ? ` · ${last.message}` : ""}` });
      const publish = card.createEl("button", { text: "发布或更新此笔记" });
      publish.addClass("mod-cta");
      publish.addEventListener("click", () => void this.plugin.syncActive());
    } else {
      card.createEl("p", { cls: "wiki-sync-muted", text: "打开一篇笔记即可查看发布目标和同步状态。" });
      const settings = card.createEl("button", { text: "快速设置 Wiki.js" });
      settings.addEventListener("click", () => { this.openSettings(); });
    }

    this.renderLatestSummary(root, this.plugin.lastReport);

    const more = root.createEl("details", { cls: "wiki-sync-more" });
    more.createEl("summary", { text: "更多操作" });
    const actions = more.createDiv({ cls: "wiki-sync-more-actions" });
    this.action(actions, "预览并拉取", () => this.plugin.activatePullView());
    this.action(actions, "批量发布", () => this.plugin.syncAll());
    this.action(actions, "文档中心", () => this.plugin.activateDocumentCenterView());
    this.action(actions, "版本与语言", () => this.plugin.activateVersionView());
    this.action(actions, "映射预览", () => this.plugin.previewMappings());
    this.action(actions, "Markdown 预览", () => this.plugin.previewConversion());
    if (active) this.action(actions, "认领远端页面", () => this.plugin.claimActiveNote());
    this.action(actions, "设置", () => { this.openSettings(); });

    this.renderMappingDetails(root, this.plugin.lastMappingPreview);
    this.renderConversionDetails(root, this.plugin.lastConversionPreview);
    this.renderReportDetails(root, this.plugin.lastReport);
  }

  private targetFor(file: TFile): string {
    const row = this.plugin.lastMappingPreview?.rows.find((item) => item.localPath === file.path);
    if (row?.remotePath) return row.remotePath;
    const frontmatter = this.plugin.app.metadataCache.getFileCache(file)?.frontmatter;
    const wiki = frontmatter?.wiki as Record<string, unknown> | undefined;
    const explicitPath = typeof wiki?.path === "string" ? wiki.path : typeof frontmatter?.wikiPath === "string" ? frontmatter.wikiPath : "";
    return explicitPath || "运行映射预览后显示";
  }

  private renderLatestSummary(root: HTMLElement, report: SyncReport | null): void {
    const summary = root.createDiv({ cls: "wiki-sync-home-summary" });
    summary.createEl("strong", { text: report ? "最近一次同步" : "准备好后即可开始" });
    summary.createEl("p", {
      cls: "wiki-sync-muted",
      text: report
        ? `新建 ${report.created} · 更新 ${report.updated} · 未变化 ${report.skipped} · 需处理 ${report.conflicts + report.remoteChanged + report.adopted + report.failed}`
        : "发布前会检查映射、版本和冲突；遇到不确定情况会暂停并说明原因。",
    });
    if (report) summary.createEl("small", { cls: "wiki-sync-muted", text: new Date(report.finishedAt).toLocaleString() });
  }

  private renderMappingDetails(root: HTMLElement, preview: VaultMappingPreview | null): void {
    if (!preview) return;
    const details = root.createEl("details", { cls: "wiki-sync-home-details" });
    details.createEl("summary", { text: `映射预览（${preview.items.length} 篇可发布）` });
    details.createEl("p", { cls: "wiki-sync-muted", text: preview.configError || (preview.configFound ? "已按库内映射计算。" : "未配置库内映射。") });
    const list = details.createEl("ul");
    for (const row of preview.rows.slice(0, 20)) {
      list.createEl("li", { text: `${row.localPath} → ${row.remotePath} · ${mappingSourceLabel(row.source)}` });
    }
    if (preview.rows.length > 20) details.createEl("p", { cls: "wiki-sync-muted", text: `另有 ${preview.rows.length - 20} 篇未展开。` });
  }

  private renderConversionDetails(root: HTMLElement, preview: ConversionPreviewResult | null): void {
    if (!preview) return;
    const details = root.createEl("details", { cls: "wiki-sync-home-details" });
    details.createEl("summary", { text: `Markdown 转换检查（${preview.items.length} 篇）` });
    for (const item of preview.items.slice(0, 10)) {
      const row = details.createDiv();
      row.createEl("strong", { text: item.localPath });
      for (const message of [...item.errors, ...item.warnings]) row.createEl("p", { cls: item.errors.length ? "wiki-sync-error" : "wiki-sync-muted", text: message });
    }
  }

  private renderReportDetails(root: HTMLElement, report: SyncReport | null): void {
    if (!report?.items.length) return;
    const details = root.createEl("details", { cls: "wiki-sync-home-details" });
    details.createEl("summary", { text: "查看同步明细" });
    const list = details.createEl("ul", { cls: "wiki-sync-log" });
    for (const item of report.items) list.createEl("li", { cls: resultClass(item.action), text: `${label(item.action)} ${item.localPath}${item.message ? `：${item.message}` : ""}` });
  }

  private action(parent: HTMLElement, text: string, onClick: () => void): void {
    new Setting(parent).setName(text).addButton((button) => button.setButtonText("打开").onClick(onClick));
  }

  private openSettings(): void {
    const app = this.plugin.app as unknown as { commands: { executeCommandById(id: string): boolean } };
    app.commands.executeCommandById("app:open-settings");
  }
}

function resultClass(action: SyncReport["items"][number]["action"]): string | undefined {
  return action === "error" || action === "conflict" || action === "remote-changed" || action === "adopted" ? "wiki-sync-error" : "wiki-sync-muted";
}

function label(action: SyncReport["items"][number]["action"]): string {
  return ({ created: "已新建", updated: "已更新", skipped: "未变化", conflict: "冲突", "remote-changed": "远端已改", adopted: "未覆盖", error: "失败" })[action];
}
