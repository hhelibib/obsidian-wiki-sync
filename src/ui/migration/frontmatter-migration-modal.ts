import { Modal, Notice, Setting, TFile, type App } from "obsidian";
import {
  applyFrontmatterMigration,
  previewFrontmatterMigration,
  type FrontmatterMigrationItem,
} from "../../metadata/frontmatter-migration-preview";
import type { PathMapper } from "../../mapping/path-mapper";

export interface FrontmatterMigrationModalHost {
  app: App;
  pathMapper?: PathMapper;
  siteId?: string;
}

/**
 * Interactive Frontmatter migration preview + confirm (ISSUE-090-051).
 */
export class FrontmatterMigrationModal extends Modal {
  private items: FrontmatterMigrationItem[] = [];
  private selected = new Set<string>();

  constructor(private readonly host: FrontmatterMigrationModalHost) {
    super(host.app);
  }

  override async onOpen(): Promise<void> {
    this.titleEl.setText("Frontmatter 迁移预览");
    this.contentEl.empty();
    this.contentEl.createEl("p", {
      cls: "wiki-sync-muted",
      text: "展示旧字段、映射路径差异与冲突。不会默认删除旧字段；冲突项需勾选并确认后才写入。",
    });
    const status = this.contentEl.createEl("p", { text: "扫描中…" });
    try {
      await this.scan();
      status.setText(
        `共 ${this.items.length} 篇 · 可迁移 ${this.items.filter((i) => i.action === "migrate").length} · 需确认 ${this.items.filter((i) => i.action === "confirm-required").length} · 阻塞 ${this.items.filter((i) => i.action === "blocked").length}`,
      );
      this.renderList();
      this.renderActions(status);
    } catch (error) {
      status.setText(error instanceof Error ? error.message : String(error));
    }
  }

  private async scan(): Promise<void> {
    const files = this.host.app.vault.getMarkdownFiles();
    const payloads: Array<{ localPath: string; markdown: string }> = [];
    for (const file of files) {
      payloads.push({ localPath: file.path, markdown: await this.host.app.vault.read(file) });
    }
    const preview = previewFrontmatterMigration({
      files: payloads,
      pathMapper: this.host.pathMapper,
      siteId: this.host.siteId,
      defaults: { publishState: "published", locale: undefined },
    });
    this.items = preview.items.filter((i) => i.action !== "skip");
    this.selected.clear();
    for (const item of this.items) {
      if (item.action === "migrate" || item.action === "confirm-required") {
        this.selected.add(item.localPath);
      }
    }
  }

  private renderList(): void {
    const wrap = this.contentEl.createDiv({ cls: "wiki-sync-migration-list" });
    if (!this.items.length) {
      wrap.createEl("p", { text: "没有需要迁移确认的旧字段。" });
      return;
    }
    for (const item of this.items) {
      const row = wrap.createDiv({ cls: "wiki-sync-migration-row" });
      const changeText = item.changes
        .map((c) => `${c.field}: ${JSON.stringify(c.from)} → ${JSON.stringify(c.to)}`)
        .join("; ");
      new Setting(row)
        .setName(`${item.localPath} [${item.action}]`)
        .setDesc(
          [
            item.legacyPath ? `旧路径 ${item.legacyPath}` : "",
            item.mappedRemotePath ? `映射 ${item.mappedRemotePath}` : "",
            changeText,
            item.diagnostics.join("; "),
          ]
            .filter(Boolean)
            .join(" · "),
        )
        .addToggle((t) =>
          t
            .setValue(this.selected.has(item.localPath))
            .setDisabled(item.action === "blocked")
            .onChange((v) => {
              if (v) this.selected.add(item.localPath);
              else this.selected.delete(item.localPath);
            }),
        );
    }
  }

  private renderActions(status: HTMLElement): void {
    new Setting(this.contentEl)
      .addButton((b) =>
        b
          .setButtonText("对选中项执行（含确认冲突）")
          .setCta()
          .onClick(() => void this.applySelected(status)),
      )
      .addButton((b) => b.setButtonText("关闭").onClick(() => this.close()));
  }

  private async applySelected(status: HTMLElement): Promise<void> {
    let ok = 0;
    let fail = 0;
    for (const item of this.items) {
      if (!this.selected.has(item.localPath)) continue;
      if (item.action === "blocked") {
        fail += 1;
        continue;
      }
      const file = this.host.app.vault.getAbstractFileByPath(item.localPath);
      if (!(file instanceof TFile)) {
        fail += 1;
        continue;
      }
      const markdown = await this.host.app.vault.read(file);
      const applied = applyFrontmatterMigration({
        markdown,
        mappedRemotePath: item.mappedRemotePath,
        confirm: item.requiresConfirmation || item.action === "confirm-required",
        deleteLegacyFields: false,
      });
      if (!applied.ok) {
        fail += 1;
        continue;
      }
      await this.host.app.vault.modify(file, applied.markdown);
      ok += 1;
    }
    status.setText(`完成：成功 ${ok}，失败/跳过 ${fail}`);
    new Notice(`Frontmatter 迁移：成功 ${ok}，失败 ${fail}`);
  }
}
