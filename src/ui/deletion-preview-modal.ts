import { Modal, Notice, Setting } from "obsidian";
import type { DeletionPlanItem, DeletionRecord } from "../deletion";

export class DeletionPreviewModal extends Modal {
  private confirmed = false;

  constructor(
    app: ConstructorParameters<typeof Modal>[0],
    private readonly plan: DeletionPlanItem,
    private readonly onConfirm: () => Promise<DeletionRecord | null>,
  ) {
    super(app);
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl("h3", { text: "删除预览（回收）" });
    contentEl.createEl("p", {
      cls: "wiki-sync-muted",
      text: "drop 只删除 Wiki.js 远端页面，不会删除本地文件。确认前请核对 Page ID、路径与版本。",
    });
    const list = contentEl.createEl("ul");
    const rows: Array<[string, string]> = [
      ["本地文件", this.plan.localPath],
      ["远端路径", this.plan.remotePath],
      ["Page ID", this.plan.remotePageId],
      ["locale", this.plan.locale],
      ["documentId", this.plan.documentId],
      ["pageKey", this.plan.pageKey],
      ["versionCode", this.plan.versionCode ?? "(无)"],
      ["基线 Hash", this.plan.baselineRemoteHash ?? "(无)"],
      ["当前远端 Hash", this.plan.observedRemoteHash ?? "(无)"],
      ["状态", this.plan.status],
    ];
    for (const [k, v] of rows) {
      list.createEl("li", { text: `${k}: ${v}` });
    }
    if (this.plan.message) contentEl.createEl("p", { text: this.plan.message });

    new Setting(contentEl)
      .addButton((btn) => {
        btn.setButtonText("取消").onClick(() => this.close());
      })
      .addButton((btn) => {
        btn
          .setButtonText("确认删除远端")
          .setWarning()
          .setDisabled(!this.plan.selected || this.plan.status !== "pending-confirm")
          .onClick(async () => {
            if (this.confirmed) return;
            this.confirmed = true;
            try {
              const result = await this.onConfirm();
              if (!result) {
                new Notice("删除未执行");
                return;
              }
              if (result.plan.status === "deleted" || result.plan.status === "already-absent") {
                new Notice(result.plan.message || "远端删除完成；本地文件已保留");
                this.close();
              } else {
                new Notice(result.lastError || result.plan.message || "删除失败");
                this.confirmed = false;
              }
            } catch (error) {
              this.confirmed = false;
              new Notice(error instanceof Error ? error.message : String(error));
            }
          });
      });
  }
}
