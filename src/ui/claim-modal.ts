import { Modal, Notice, Setting, type App } from "obsidian";
import { excerptForClaim, type ClaimChoice, type ClaimProposal } from "../sync/claim";
import type { SyncOperator } from "../types";

export interface ClaimModalContext {
  proposal: ClaimProposal;
  currentOperator?: SyncOperator;
  lastIdentifiedOperator?: SyncOperator;
  unsavedLocalChanges?: boolean;
}

/**
 * Ask the user how to resolve a local/remote divergence.
 * "从远端覆盖本地" downloads Wiki.js source after a second confirmation.
 * "仅记录当前状态" never marks the page as synced.
 */
export class ClaimModal extends Modal {
  private confirmLocal = false;
  private confirmRemoteOverwrite = false;

  constructor(
    app: App,
    private readonly context: ClaimModalContext,
    private readonly onChoose: (
      choice: ClaimChoice,
      flags: { confirmOverwriteRemote: boolean; confirmOverwriteLocal: boolean },
    ) => void | Promise<void>,
  ) {
    super(app);
  }

  onOpen(): void {
    const { contentEl } = this;
    const { proposal, currentOperator, lastIdentifiedOperator, unsavedLocalChanges } = this.context;
    contentEl.empty();
    contentEl.createEl("h3", { text: "认领远端页面 / 处理差异" });
    contentEl.createEl("p", {
      cls: "wiki-sync-muted",
      text: "「从远端覆盖本地」会把 Wiki.js 正文写入当前笔记，需二次确认。「仅记录当前状态（不拉取）」只记下两端现状并保持保护状态，不会把内容仍不同的笔记标成已同步。「以本地为准」会把本地内容推送到 Wiki.js。",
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
    if (unsavedLocalChanges) {
      contentEl.createEl("p", {
        cls: "wiki-sync-error",
        text: "当前笔记有未保存的修改。请先保存或放弃编辑后，才能从远端覆盖本地。",
      });
    }

    const canOverwrite = Boolean(proposal.remotePageId && proposal.remoteContent != null && !unsavedLocalChanges);
    if (!proposal.remotePageId || proposal.remoteContent == null) {
      contentEl.createEl("p", {
        cls: "wiki-sync-error",
        text: "无法读取远端页面或正文源码，因此不能选择「从远端覆盖本地」。",
      });
    }

    const diff = contentEl.createDiv({ cls: "wiki-sync-claim-diff" });
    diff.createEl("h4", { text: "内容摘要" });
    diff.createEl("p", { text: `本地：${proposal.localExcerpt ?? excerptForClaim("")}` });
    diff.createEl("p", { text: `远端：${proposal.remoteExcerpt ?? excerptForClaim(proposal.remoteContent)}` });

    new Setting(contentEl)
      .setName("我确认要用远端正文覆盖当前笔记")
      .setDesc("只有勾选后，「从远端覆盖本地」才会执行。这是二次确认。")
      .addToggle((toggle) => {
        toggle.setValue(false);
        toggle.onChange((value) => {
          this.confirmRemoteOverwrite = value;
        });
      });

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
        button
          .setButtonText("从远端覆盖本地")
          .setCta()
          .setDisabled(!canOverwrite)
          .onClick(() => {
            if (!this.confirmRemoteOverwrite) {
              new Notice("请先勾选二次确认：从远端覆盖本地会改写当前笔记");
              return;
            }
            void this.choose("overwrite-local-from-remote", { confirmOverwriteRemote: false, confirmOverwriteLocal: true });
          });
      })
      .addButton((button) => {
        button.setButtonText("仅记录当前状态（不拉取）").onClick(() => {
          void this.choose("record-state-only", { confirmOverwriteRemote: false, confirmOverwriteLocal: false });
        });
      })
      .addButton((button) => {
        button.setButtonText("以本地为准").onClick(() => {
          if (!this.confirmLocal) {
            new Notice("请先勾选二次确认：以本地为准会覆盖远端页面");
            return;
          }
          void this.choose("accept-local", { confirmOverwriteRemote: true, confirmOverwriteLocal: false });
        });
      })
      .addButton((button) => {
        button.setButtonText("暂不处理").onClick(() => {
          void this.choose("defer", { confirmOverwriteRemote: false, confirmOverwriteLocal: false });
        });
      });
  }

  onClose(): void {
    this.contentEl.empty();
  }

  private async choose(
    choice: ClaimChoice,
    flags: { confirmOverwriteRemote: boolean; confirmOverwriteLocal: boolean },
  ): Promise<void> {
    try {
      await this.onChoose(choice, flags);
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
