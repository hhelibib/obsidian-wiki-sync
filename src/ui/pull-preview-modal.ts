import { Modal, Notice, Setting, type App } from "obsidian";
import type { PullPlan, PullPlanItem, PullResolution } from "../types/pull";
import { itemKey } from "../pull/engine";

export interface PullPreviewChoice {
  selectedKeys: string[];
  resolutions: Record<string, { resolution: PullResolution; confirmOverwriteLocal?: boolean }>;
}

export class PullPreviewModal extends Modal {
  private selected = new Set<string>();
  private resolutions: PullPreviewChoice["resolutions"] = {};
  private confirmOverwrites = new Set<string>();

  constructor(
    app: App,
    private readonly plan: PullPlan,
    private readonly onConfirm: (choice: PullPreviewChoice) => void | Promise<void>,
  ) {
    super(app);
    for (const item of plan.items) {
      if (item.selected) this.selected.add(itemKey(item));
    }
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl("h3", { text: this.plan.mode === "full" ? "全量拉取预览" : "文件夹拉取预览" });
    contentEl.createEl("p", {
      cls: "wiki-sync-muted",
      text: `${this.plan.siteId} · ${this.plan.locales.join("、")} · 远端 ${this.plan.remoteRoot || "/"} → 本地 ${this.plan.localRoot}。默认只勾选安全的新建和「本地未改、远端已改」的更新。冲突不会默认覆盖。`,
    });
    if (!this.plan.complete) {
      contentEl.createEl("p", { cls: "wiki-sync-error", text: "扫描不完整，不会把缺失页面推断为远端已删除。" });
    }
    if (this.plan.issues.length > 0) {
      const list = contentEl.createEl("ul", { cls: "wiki-sync-log" });
      for (const issue of this.plan.issues) list.createEl("li", { text: issue });
    }

    const table = contentEl.createEl("table", { cls: "wiki-sync-preview-table" });
    const head = table.createEl("thead").createEl("tr");
    for (const col of ["选择", "远端", "本地", "动作", "处理"]) {
      head.createEl("th", { text: col });
    }
    const body = table.createEl("tbody");
    for (const item of this.plan.items) {
      const key = itemKey(item);
      const tr = body.createEl("tr");
      const checkCell = tr.createEl("td");
      const box = checkCell.createEl("input");
      box.type = "checkbox";
      box.checked = this.selected.has(key);
      box.onchange = () => {
        if (box.checked) this.selected.add(key);
        else this.selected.delete(key);
      };
      tr.createEl("td", { text: `${item.remotePath} (${item.locale})` });
      tr.createEl("td", { text: item.localPath || "（无法映射）" });
      tr.createEl("td", { text: actionLabel(item) });
      const actionCell = tr.createEl("td");
      if (item.action === "conflict" || item.action === "adopt-conflict") {
        new Setting(actionCell)
          .addDropdown((dropdown) => {
            dropdown.addOption("defer", "暂不处理");
            dropdown.addOption("keep-local", "保留本地");
            dropdown.addOption("save-remote-copy", "另存远端副本");
            dropdown.addOption("overwrite-local", "用远端覆盖本地");
            dropdown.setValue(this.resolutions[key]?.resolution ?? "defer");
            dropdown.onChange((value) => {
              this.resolutions[key] = {
                resolution: value as PullResolution,
                confirmOverwriteLocal: this.confirmOverwrites.has(key),
              };
              if (value === "overwrite-local") this.selected.add(key);
            });
          })
          .addToggle((toggle) => {
            toggle.setTooltip("确认用远端覆盖本地");
            toggle.setValue(this.confirmOverwrites.has(key));
            toggle.onChange((value) => {
              if (value) this.confirmOverwrites.add(key);
              else this.confirmOverwrites.delete(key);
              const current = this.resolutions[key]?.resolution ?? "defer";
              this.resolutions[key] = { resolution: current, confirmOverwriteLocal: value };
            });
          });
      } else {
        actionCell.createEl("span", { cls: "wiki-sync-muted", text: item.strategy });
      }
    }

    const actions = contentEl.createDiv({ cls: "wiki-sync-actions" });
    new Setting(actions)
      .addButton((button) => {
        button.setButtonText("取消").onClick(() => this.close());
      })
      .addButton((button) => {
        button.setButtonText("确认拉取").setCta().onClick(() => {
          void this.confirm();
        });
      });
  }

  private async confirm(): Promise<void> {
    try {
      const resolutions = { ...this.resolutions };
      for (const key of this.confirmOverwrites) {
        const current = resolutions[key];
        if (current) resolutions[key] = { ...current, confirmOverwriteLocal: true };
      }
      await this.onConfirm({ selectedKeys: [...this.selected], resolutions });
      this.close();
    } catch (error) {
      new Notice(error instanceof Error ? error.message : String(error));
    }
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

function actionLabel(item: PullPlanItem): string {
  switch (item.action) {
    case "create-local":
      return "新建本地文件";
    case "update-local":
      return "更新本地文件";
    case "keep-local":
      return "保留本地";
    case "skip":
      return "跳过";
    case "conflict":
      return "双端都有修改";
    case "adopt-conflict":
      return "目标已存在，无拉取基线";
    case "remote-missing":
      return "远端缺失（不删除本地）";
    case "unknown":
      return "扫描不完整，未推断删除";
    default:
      return item.reason ?? "失败";
  }
}
