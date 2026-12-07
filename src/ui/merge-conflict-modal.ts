import { Modal, Notice, Setting, TextAreaComponent, type App } from "obsidian";
import type { MergeSessionSnapshot } from "../merge/session";
import { buildMergedMarkdown, conflictBlockIndexes } from "../merge/session";
import type { BlockMergeDecision } from "../merge/markdown-blocks";

export type MergeBlockResolution = "local" | "remote" | "manual" | "both" | "defer";

export interface MergeConflictChoice {
  resolutions: MergeBlockResolution[];
  manuals: Array<string | undefined>;
  /** Final markdown the user confirmed (after preview edits). */
  finalMarkdown: string;
}

/**
 * Block-level three-way merge UI (design 05 §4.3).
 * Does not write files itself — caller revalidates and writes after confirm.
 */
export class MergeConflictModal extends Modal {
  private resolutions: MergeBlockResolution[] = [];
  private manuals: Array<string | undefined> = [];
  private preview = "";
  private previewArea: TextAreaComponent | null = null;

  constructor(
    app: App,
    private readonly session: MergeSessionSnapshot,
    private readonly onConfirm: (choice: MergeConflictChoice) => void | Promise<void>,
  ) {
    super(app);
    this.resolutions = this.session.merge.blocks.map((block) =>
      block.status === "conflict" ? "defer" : "local",
    );
    this.manuals = this.session.merge.blocks.map(() => undefined);
    this.preview = this.computePreview() ?? this.session.localContent;
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("wiki-sync-merge-modal");
    contentEl.createEl("h3", { text: "三方合并冲突解决" });
    contentEl.createEl("p", {
      cls: "wiki-sync-muted",
      text: `${this.session.localPath}  ·  ${this.session.remotePath}  ·  ${this.session.locale}`,
    });
    contentEl.createEl("p", {
      text: `documentId ${this.session.documentId}  ·  pageKey ${this.session.pageKey}${this.session.versionCode ? `  ·  version ${this.session.versionCode}` : ""}`,
    });
    contentEl.createEl("p", {
      cls: "wiki-sync-muted",
      text: `Base ${shortHash(this.session.baseHash)}  ·  Local ${shortHash(this.session.localHash)}  ·  Remote ${shortHash(this.session.remoteHash)}`,
    });

    if (this.session.merge.clean) {
      contentEl.createEl("p", { text: "块级差异不重叠，已自动合并。请预览结果后确认写回。" });
    } else {
      contentEl.createEl("p", { text: `共 ${conflictBlockIndexes(this.session.merge.blocks).length} 个冲突块需要处理。确认前不会写入本地或远端。` });
    }

    const list = contentEl.createDiv({ cls: "wiki-sync-merge-blocks" });
    this.session.merge.blocks.forEach((block, index) => this.renderBlock(list, block, index));

    contentEl.createEl("h4", { text: "合并结果预览（可编辑）" });
    new Setting(contentEl).addTextArea((area) => {
      this.previewArea = area;
      area.setValue(this.preview);
      area.inputEl.rows = 12;
      area.inputEl.style.width = "100%";
      area.onChange((value) => {
        this.preview = value;
      });
    });

    const pageActions = contentEl.createDiv({ cls: "wiki-sync-actions" });
    new Setting(pageActions)
      .addButton((button) => {
        button.setButtonText("全部采用本地").setWarning().onClick(() => {
          this.bulk("local");
        });
      })
      .addButton((button) => {
        button.setButtonText("全部采用远端").setWarning().onClick(() => {
          this.bulk("remote");
        });
      })
      .addButton((button) => {
        button.setButtonText("刷新预览").onClick(() => this.refreshPreview());
      });

    new Setting(pageActions)
      .addButton((button) => {
        button.setButtonText("取消").onClick(() => this.close());
      })
      .addButton((button) => {
        button.setButtonText("确认合并并同步").setCta().onClick(() => {
          void this.confirm();
        });
      });
  }

  private renderBlock(parent: HTMLElement, block: BlockMergeDecision, index: number): void {
    const box = parent.createDiv({ cls: "wiki-sync-merge-block" });
    if (block.status !== "conflict") {
      box.createEl("p", {
        cls: "wiki-sync-muted",
        text: `#${index + 1} ${block.status === "auto" ? `自动保留（${block.from}）` : "未变化"}`,
      });
      box.createEl("pre", { text: truncate(block.text, 240) });
      return;
    }
    box.createEl("p", { text: `#${index + 1} 冲突块` });
    const cols = box.createDiv({ cls: "wiki-sync-merge-cols" });
    cols.createEl("pre", { text: `Base:\n${truncate(block.base, 400)}` });
    cols.createEl("pre", { text: `Local:\n${truncate(block.local, 400)}` });
    cols.createEl("pre", { text: `Remote:\n${truncate(block.remote, 400)}` });
    new Setting(box)
      .setName("处理方式")
      .addDropdown((dropdown) => {
        dropdown.addOption("defer", "暂不处理");
        dropdown.addOption("local", "采用本地");
        dropdown.addOption("remote", "采用远端");
        dropdown.addOption("both", "保留双方");
        dropdown.addOption("manual", "手动编辑");
        dropdown.setValue(this.resolutions[index] ?? "defer");
        dropdown.onChange((value) => {
          this.resolutions[index] = value as MergeBlockResolution;
          this.refreshPreview();
        });
      });
    new Setting(box).setName("手动内容").addTextArea((area) => {
      area.setPlaceholder("选择「手动编辑」时填写");
      area.setValue(this.manuals[index] ?? "");
      area.inputEl.rows = 4;
      area.inputEl.style.width = "100%";
      area.onChange((value) => {
        this.manuals[index] = value;
        if (this.resolutions[index] === "manual") this.refreshPreview();
      });
    });
  }

  private bulk(choice: "local" | "remote"): void {
    this.session.merge.blocks.forEach((block, index) => {
      if (block.status === "conflict") this.resolutions[index] = choice;
    });
    this.refreshPreview();
    new Notice(choice === "local" ? "已将冲突块全部设为采用本地（仍需确认）" : "已将冲突块全部设为采用远端（仍需确认）");
  }

  private computePreview(): string | null {
    const built = buildMergedMarkdown(this.session.merge, this.resolutions, this.manuals);
    return built.ok ? built.markdown : null;
  }

  private refreshPreview(): void {
    const next = this.computePreview();
    if (next == null) {
      new Notice("仍有未处理的冲突块，无法生成完整预览。");
      return;
    }
    this.preview = next;
    this.previewArea?.setValue(next);
  }

  private async confirm(): Promise<void> {
    const built = buildMergedMarkdown(this.session.merge, this.resolutions, this.manuals);
    if (!built.ok) {
      new Notice(built.reason);
      return;
    }
    // Prefer the editable preview so users can tweak the final document.
    const finalMarkdown = this.previewArea?.getValue() ?? this.preview ?? built.markdown;
    try {
      await this.onConfirm({
        resolutions: [...this.resolutions],
        manuals: [...this.manuals],
        finalMarkdown,
      });
      this.close();
    } catch (error) {
      new Notice(error instanceof Error ? error.message : String(error));
    }
  }
}

function shortHash(value: string): string {
  return value ? `${value.slice(0, 8)}…` : "无";
}

function truncate(value: string, max: number): string {
  return value.length <= max ? value : `${value.slice(0, max)}…`;
}
