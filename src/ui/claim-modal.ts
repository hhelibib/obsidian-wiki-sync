import { Modal, Notice, Setting, type App } from "obsidian";
import type { ClaimChoice, ClaimProposal } from "../sync/claim";
import type { SyncOperator } from "../types";

export interface ClaimModalContext {
  proposal: ClaimProposal;
  currentOperator?: SyncOperator;
  lastIdentifiedOperator?: SyncOperator;
}

/**
 * Ask the user how to re-establish a device baseline for a remote page.
 * Accepting remote never overwrites the local note or pulls Wiki.js content.
 */
export class ClaimModal extends Modal {
  private confirmLocal = false;

  constructor(
    app: App,
    private readonly context: ClaimModalContext,
    private readonly onChoose: (choice: ClaimChoice, confirmOverwriteRemote: boolean) => void | Promise<void>,
  ) {
    super(app);
  }

  onOpen(): void {
    const { contentEl } = this;
    const { proposal, currentOperator, lastIdentifiedOperator } = this.context;
    contentEl.empty();
    contentEl.createEl("h3", { text: "认领远端页面 / 建立同步基线" });
    contentEl.createEl("p", {
      cls: "wiki-sync-muted",
      text: "这只会更新本机同步记录，不会从 Wiki.js 把完整笔记拉回 Obsidian。以远端为准不会覆盖本地笔记；以本地为准会把本地内容推送到 Wiki.js。",
    });

    const list = contentEl.createEl("ul", { cls: "wiki-sync-log" });
    list.createEl("li", { text: `本地路径：${proposal.localPath}` });
    list.createEl("li", { text: `站点：${proposal.siteId}` });
    list.createEl("li", { text: `远端路径：${proposal.remotePath}` });
    list.createEl("li", { text: `语言：${proposal.locale || "（空）"}` });
    list.createEl("li", { text: `远端页面 ID：${proposal.remotePageId ?? "未找到"}` });
    list.createEl("li", { text: `远端标题：${proposal.remoteTitle ?? "（无）"}` });
    list.createEl("li", { text: `远端 Hash：${shortHash(proposal.remoteHash)}` });
    list.createEl("li", { text: `本地 Hash：${shortHash(proposal.localHash)}` });
    if (currentOperator) {
      list.createEl("li", { text: `当前识别用户（whoami）：${formatOperator(currentOperator)}` });
    } else {
      list.createEl("li", { text: "当前识别用户：本次未能通过 whoami 确认，不会把上次用户记为操作者" });
    }
    if (lastIdentifiedOperator) {
      list.createEl("li", { text: `上次识别用户（仅供展示）：${formatOperator(lastIdentifiedOperator)}` });
    }

    if (!proposal.remotePageId || !proposal.remoteHash) {
      contentEl.createEl("p", {
        cls: "wiki-sync-error",
        text: "无法读取远端页面或内容哈希，因此不能选择「以远端为准」。",
      });
    }

    new Setting(contentEl)
      .setName("我确认要用本地内容覆盖 Wiki.js 上的页面")
      .setDesc("只有勾选后，「以本地为准」才会执行。这是二次确认。")
      .addToggle((toggle) => {
        toggle.setValue(false);
        toggle.onChange((value) => {
          this.confirmLocal = value;
        });
      });

    const actions = contentEl.createDiv({ cls: "wiki-sync-actions" });
    new Setting(actions)
      .addButton((button) => {
        button.setButtonText("以远端为准").setDisabled(!proposal.remotePageId || !proposal.remoteHash).onClick(() => {
          void this.choose("accept-remote", false);
        });
      })
      .addButton((button) => {
        button.setButtonText("以本地为准").onClick(() => {
          if (!this.confirmLocal) {
            new Notice("请先勾选二次确认：以本地为准会覆盖远端页面");
            return;
          }
          void this.choose("accept-local", true);
        });
      })
      .addButton((button) => {
        button.setButtonText("暂不处理").onClick(() => {
          void this.choose("defer", false);
        });
      });
  }

  onClose(): void {
    this.contentEl.empty();
  }

  private async choose(choice: ClaimChoice, confirmOverwriteRemote: boolean): Promise<void> {
    try {
      await this.onChoose(choice, confirmOverwriteRemote);
      this.close();
    } catch (error) {
      new Notice(error instanceof Error ? error.message : String(error));
    }
  }
}

function shortHash(hash: string | null | undefined): string {
  if (!hash) return "（无）";
  return hash.length <= 16 ? hash : `${hash.slice(0, 12)}…`;
}

function formatOperator(operator: SyncOperator): string {
  return [operator.name, operator.email, operator.userId].filter(Boolean).join(" · ");
}
