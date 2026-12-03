import { Modal, Notice, Setting } from "obsidian";
import type { DocumentCenterRow } from "../document-center";

/**
 * Shows recorded local/remote hashes and resolution choices.
 * Destructive choices require a second confirmation and do not run automatically.
 */
export class DocumentConflictModal extends Modal {
  private confirmOverwrite = false;

  constructor(
    app: Modal["app"],
    private readonly row: DocumentCenterRow,
    private readonly onResolve: (choice: "keep-local" | "overwrite-local" | "save-remote-copy" | "defer") => Promise<void> | void,
  ) {
    super(app);
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl("h3", { text: "解决冲突" });
    contentEl.createEl("p", { text: this.row.localPath });
    contentEl.createEl("p", {
      cls: "wiki-sync-muted",
      text: `推送状态 ${this.row.pushStatus}  ·  拉取状态 ${this.row.pullStatus ?? "not-pulled"}`,
    });
    contentEl.createEl("p", {
      text: `本地 Hash：${this.row.pushLocalHash ?? this.row.pullLocalHash ?? "未知"}`,
    });
    contentEl.createEl("p", {
      text: `远端 Hash：${this.row.pushRemoteHash ?? this.row.pullRemoteHash ?? "未知"}`,
    });
    if (this.row.lastError) contentEl.createEl("p", { text: this.row.lastError });

    new Setting(contentEl).setName("保留本地").setDesc("不覆盖本地文件。").addButton((button) => {
      button.setButtonText("保留本地").onClick(async () => {
        await this.onResolve("keep-local");
        this.close();
      });
    });
    new Setting(contentEl)
      .setName("用远端覆盖本地")
      .setDesc("必须再次确认。这会改写本地文件。")
      .addToggle((toggle) => {
        toggle.setValue(false).onChange((value) => {
          this.confirmOverwrite = value;
        });
      })
      .addButton((button) => {
        button.setButtonText("覆盖本地").setWarning().onClick(async () => {
          if (!this.confirmOverwrite) {
            new Notice("请先勾选二次确认，再用远端覆盖本地。");
            return;
          }
          await this.onResolve("overwrite-local");
          this.close();
        });
      });
    new Setting(contentEl).setName("另存远端副本").addButton((button) => {
      button.setButtonText("另存副本").onClick(async () => {
        await this.onResolve("save-remote-copy");
        this.close();
      });
    });
    new Setting(contentEl).setName("暂不处理").addButton((button) => {
      button.setButtonText("暂不处理").onClick(async () => {
        await this.onResolve("defer");
        this.close();
      });
    });
  }
}
