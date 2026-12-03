import { ItemView, Notice, Setting, WorkspaceLeaf } from "obsidian";
import type WikiSyncPlugin from "../main";
import type { LocaleLayout } from "../types/pull";
import { previewPull, runSelectedPull } from "../plugin/pull-commands";

export const PULL_VIEW_TYPE = "wiki-sync-pull-view";

export class PullView extends ItemView {
  private remoteRoot = "";
  private localRoot = "Wiki-Remote";
  private locales = "";
  private mode: "folder" | "full" = "folder";
  private localeLayout: LocaleLayout = "folder";

  constructor(
    leaf: WorkspaceLeaf,
    private readonly plugin: WikiSyncPlugin,
  ) {
    super(leaf);
  }

  getViewType(): string {
    return PULL_VIEW_TYPE;
  }

  getDisplayText(): string {
    return "从 Wiki.js 拉取";
  }

  getIcon(): string {
    return "download";
  }

  async onOpen(): Promise<void> {
    this.locales = this.plugin.settings.locale || "zh-CN";
    this.render();
  }

  render(): void {
    const root = this.contentEl;
    root.empty();
    root.addClass("wiki-sync-view");
    root.createEl("h3", { text: "从 Wiki.js 拉取" });
    root.createEl("p", {
      cls: "wiki-sync-muted",
      text: "拉取与推送是不同方向的操作。先扫描并预览，再确认写入。本地有未推送修改时不会被远端静默覆盖。附件链接在 0.5.0 保留原 Wiki.js URL。",
    });

    new Setting(root)
      .setName("远端目录")
      .setDesc("留空并选择「全量」时扫描所选站点与语言下的全部页面。文件夹模式只扫描该目录及子目录。")
      .addText((text) => {
        text.setPlaceholder("engineering/api");
        text.setValue(this.remoteRoot);
        text.onChange((value) => {
          this.remoteRoot = value.trim();
        });
      });
    new Setting(root)
      .setName("本地根目录")
      .setDesc("必须指定，不能写入库根目录。")
      .addText((text) => {
        text.setPlaceholder("Wiki-Remote");
        text.setValue(this.localRoot);
        text.onChange((value) => {
          this.localRoot = value.trim();
        });
      });
    new Setting(root)
      .setName("语言")
      .setDesc("逗号分隔。single 策略只能填一种语言。")
      .addText((text) => {
        text.setValue(this.locales);
        text.onChange((value) => {
          this.locales = value;
        });
      });
    new Setting(root)
      .setName("范围")
      .addDropdown((dropdown) => {
        dropdown.addOption("folder", "指定远端文件夹");
        dropdown.addOption("full", "所选站点与语言的全量扫描");
        dropdown.setValue(this.mode);
        dropdown.onChange((value) => {
          this.mode = value === "full" ? "full" : "folder";
        });
      });
    new Setting(root)
      .setName("语言目录策略")
      .addDropdown((dropdown) => {
        dropdown.addOption("folder", "独立语言目录（推荐）");
        dropdown.addOption("suffix", "文件名后缀");
        dropdown.addOption("single", "单一语言，不加目录");
        dropdown.setValue(this.localeLayout);
        dropdown.onChange((value) => {
          this.localeLayout = value as LocaleLayout;
        });
      });

    const actions = root.createDiv({ cls: "wiki-sync-actions" });
    new Setting(actions)
      .addButton((button) => {
        button.setButtonText("扫描并预览").setCta().onClick(() => {
          void this.scan();
        });
      });

    this.renderReport(root);
  }

  private async scan(): Promise<void> {
    try {
      const locales = this.locales.split(/[,，]/).map((item) => item.trim()).filter(Boolean);
      const plan = await previewPull(this.plugin, {
        siteId: this.plugin.settings.siteId.trim() || "current",
        locales,
        mode: this.mode,
        remoteRoot: this.mode === "full" ? this.remoteRoot : this.remoteRoot,
        localRoot: this.localRoot,
        localeLayout: this.localeLayout,
      });
      await runSelectedPull(this.plugin, plan);
      this.render();
    } catch (error) {
      new Notice(error instanceof Error ? error.message : String(error));
    }
  }

  private renderReport(root: HTMLElement): void {
    const report = this.plugin.lastPullReport;
    const section = root.createDiv();
    section.createEl("h4", { text: "最近一次拉取" });
    if (!report) {
      section.createEl("p", { cls: "wiki-sync-muted", text: "还没有拉取报告。" });
      return;
    }
    section.createEl("p", {
      text: `新建 ${report.created}，更新 ${report.updated}，跳过 ${report.skipped}，保留本地 ${report.kept}，冲突 ${report.conflicts}，另存副本 ${report.copied}，远端缺失 ${report.remoteMissing}，失败 ${report.failed}${report.incomplete ? "（扫描或不完整，未推断删除）" : ""}`,
    });
    const list = section.createEl("ul", { cls: "wiki-sync-log" });
    for (const item of report.items) {
      list.createEl("li", { text: `${item.action} · ${item.localPath}${item.message ? `：${item.message}` : ""}` });
    }
  }
}
