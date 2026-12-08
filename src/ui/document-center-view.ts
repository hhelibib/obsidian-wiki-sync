import { ItemView, Notice, Setting, TFile, WorkspaceLeaf } from "obsidian";
import type WikiSyncPlugin from "../main";
import {
  aggregateDocumentCenter,
  buildBatchPlanPreview,
  buildDocumentCenterTree,
  buildRecycleBinRows,
  computeVirtualWindow,
  countDocumentCenterRows,
  filterDocumentCenterRows,
  listConflictTodos,
  listFailedTasks,
  mergeDocumentCenterIndex,
  runBatchOpenSingleItemFlows,
  sliceVirtualWindow,
  sortDocumentCenterRows,
  type BatchPlanItem,
  type BatchPlanPreview,
  type DocumentCenterFilter,
  type DocumentCenterRow,
  type DocumentCenterSortKey,
  type DocumentCenterTreeNode,
} from "../document-center";
import * as deletionCommands from "../plugin/deletion-commands";
import { parseMappingConfig } from "../mapping/config";
import { buildMappingPreview, type PreviewNoteInput } from "../mapping/preview";
import { MAPPING_CONFIG_PATHS } from "../mapping/vault";
import { historyLinesForPath, openDocumentCenterFile, openMappingConfig } from "../plugin/document-center-commands";
import { DocumentConflictModal } from "./conflict-modal";
import * as mergeCommands from "../plugin/merge-commands";
import { describeDocumentCenterCounts } from "./document-filter-bar";
import { documentCenterDiagnosticsLabel, documentCenterTargetLabel } from "./document-row";

export const DOCUMENT_CENTER_VIEW_TYPE = "wiki-sync-document-center-view";

export class DocumentCenterView extends ItemView {
  private filter: DocumentCenterFilter = {};
  private sortKey: DocumentCenterSortKey = "localPath";
  private rows: DocumentCenterRow[] = [];
  private checkingRemote = false;
  private panel: "files" | "tree" | "conflicts" | "recycle" | "failed" = "files";
  private selected = new Set<string>();
  private listScrollTop = 0;
  private listViewportHeight = 640;
  private batchPreview: BatchPlanPreview | null = null;
  private batchCancelRequested = false;
  private batchRunning = false;
  private expanded = new Set<string>();

  constructor(
    leaf: WorkspaceLeaf,
    private readonly plugin: WikiSyncPlugin,
  ) {
    super(leaf);
  }

  getViewType(): string {
    return DOCUMENT_CENTER_VIEW_TYPE;
  }

  getDisplayText(): string {
    return "文档管理中心";
  }

  getIcon(): string {
    return "layout-dashboard";
  }

  async onOpen(): Promise<void> {
    await this.refreshLocalIndex();
  }

  async refreshLocalIndex(): Promise<void> {
    const files: Array<{ localPath: string; title: string; frontmatter: Record<string, unknown>; markdown?: string }> = [];
    for (const file of this.plugin.app.vault.getMarkdownFiles()) {
      const cache = this.plugin.app.metadataCache.getFileCache(file);
      const frontmatter = (cache?.frontmatter ?? {}) as Record<string, unknown>;
      const title = typeof frontmatter.title === "string" ? frontmatter.title : file.basename;
      let markdown: string | undefined;
      try {
        markdown = await this.plugin.app.vault.cachedRead(file);
      } catch {
        markdown = undefined;
      }
      files.push({ localPath: file.path, title, frontmatter, markdown });
    }
    const mappingRows = await this.loadLocalMappingRows(files);
    const basePresence: Record<string, boolean> = {};
    for (const f of files) {
      const states = this.plugin.documentSyncStates ?? {};
      basePresence[f.localPath] = Object.values(states).some(
        (s) => (s.localPath || "").replace(/\\/g, "/") === f.localPath.replace(/\\/g, "/"),
      );
    }
    this.rows = aggregateDocumentCenter({
      files,
      mappingRows,
      manifests: this.plugin.documentManifests,
      pushRecords: this.plugin.records,
      pullRecords: this.plugin.pullRecords,
      reviewBatches: this.plugin.reviewBatches,
      history: this.plugin.syncHistory,
      basePresence,
    });
    this.render();
  }

  /**
   * P2-03: update only changed/removed paths via mergeDocumentCenterIndex.
   * Mapping-config changes fall back to a full rebuild.
   */
  async refreshLocalIndexPartial(changedPaths: string[], removedPaths: string[] = []): Promise<void> {
    const changed = changedPaths.map((path) => path.replace(/\\/g, "/"));
    const removed = removedPaths.map((path) => path.replace(/\\/g, "/"));
    if (changed.some((path) => (MAPPING_CONFIG_PATHS as readonly string[]).includes(path)) || !this.rows.length) {
      await this.refreshLocalIndex();
      return;
    }
    const files: Array<{ localPath: string; title: string; frontmatter: Record<string, unknown>; markdown?: string }> = [];
    for (const path of changed) {
      if (removed.includes(path)) continue;
      const file = this.plugin.app.vault.getAbstractFileByPath(path);
      if (!(file instanceof TFile) || file.extension !== "md") continue;
      const cache = this.plugin.app.metadataCache.getFileCache(file);
      const frontmatter = (cache?.frontmatter ?? {}) as Record<string, unknown>;
      const title = typeof frontmatter.title === "string" ? frontmatter.title : file.basename;
      files.push({ localPath: file.path, title, frontmatter, markdown: await this.plugin.app.vault.cachedRead(file) });
    }
    const mappingRows = files.length ? await this.loadLocalMappingRows(files) : [];
    const updated = files.length
      ? aggregateDocumentCenter({
          files,
          mappingRows,
          manifests: this.plugin.documentManifests,
          pushRecords: this.plugin.records,
          pullRecords: this.plugin.pullRecords,
          reviewBatches: this.plugin.reviewBatches,
          history: this.plugin.syncHistory,
          basePresence: Object.fromEntries(files.map((f) => [f.localPath, false])),
        })
      : [];
    this.rows = mergeDocumentCenterIndex(this.rows, updated, removed);
    this.render();
  }

  private async loadLocalMappingRows(files: Array<{ localPath: string; title?: string; frontmatter?: Record<string, unknown> }>) {
    if (this.plugin.lastMappingPreview?.rows?.length) {
      // Still rebuild from config so a stale preview cannot hide newly created notes.
    }
    for (const path of MAPPING_CONFIG_PATHS) {
      if (!(await this.plugin.app.vault.adapter.exists(path))) continue;
      try {
        const text = await this.plugin.app.vault.adapter.read(path);
        const config = parseMappingConfig(text);
        const notes: PreviewNoteInput[] = files.map((file) => ({
          localPath: file.localPath,
          frontmatter: file.frontmatter,
        }));
        return buildMappingPreview(notes, config).rows;
      } catch (error) {
        new Notice(`读取映射配置失败：${error instanceof Error ? error.message : String(error)}`);
        return this.plugin.lastMappingPreview?.rows ?? [];
      }
    }
    return this.plugin.lastMappingPreview?.rows ?? [];
  }

  render(): void {
    const root = this.contentEl;
    root.empty();
    root.addClass("wiki-sync-view");
    root.addClass("wiki-sync-document-center");
    root.createEl("h3", { text: "文档管理中心" });
    root.createEl("p", {
      cls: "wiki-sync-muted",
      text: "默认只汇总本地 Vault、清单和本机记录，打开本视图不会访问 Wiki.js。",
    });

    const tabs = root.createDiv({ cls: "wiki-sync-doc-tabs" });
    for (const [id, label] of [
      ["files", "文件列表"],
      ["tree", "文档集树"],
      ["conflicts", "冲突待办"],
      ["recycle", "回收站"],
      ["failed", "失败任务"],
    ] as const) {
      const btn = tabs.createEl("button", { text: label, cls: this.panel === id ? "is-active" : "" });
      btn.addEventListener("click", () => {
        this.panel = id;
        if (id === "conflicts") this.filter = { ...this.filter, conflictOnly: true, failedOnly: undefined };
        else if (id === "failed") this.filter = { ...this.filter, failedOnly: true, conflictOnly: undefined };
        else this.filter = { ...this.filter, failedOnly: undefined, conflictOnly: undefined };
        this.render();
      });
    }

    const progress = root.createDiv({ cls: "wiki-sync-muted" });
    const report = this.plugin.lastReport;
    if (report) {
      progress.setText(
        `最近推送进度：共 ${report.items.length} 项 · created/updated/skipped/error 见同步面板（本视图只展示状态，不自动写入）`,
      );
    } else {
      progress.setText("尚无本机会话同步进度。刷新本地索引不会访问网络。");
    }

    const visible = sortDocumentCenterRows(filterDocumentCenterRows(this.rows, this.filter), this.sortKey);
    const counts = countDocumentCenterRows(this.rows);
    root.createEl("p", { text: describeDocumentCenterCounts(counts) });

    new Setting(root)
      .setName("搜索")
      .setDesc("按标题、路径、documentId、pageKey 或 Wiki 路径筛选。不会改文档，也不会访问网络。")
      .addText((text) => {
        text.setPlaceholder("搜索");
        text.setValue(this.filter.query ?? "");
        text.onChange((value) => {
          this.filter = { ...this.filter, query: value };
          this.listScrollTop = 0;
          this.render();
        });
      });
    new Setting(root).setName("文档集").addText((text) => {
      text.setValue(this.filter.documentId ?? "");
      text.onChange((value) => {
        this.filter = { ...this.filter, documentId: value.trim() || undefined };
        this.render();
      });
    });
    new Setting(root).setName("技术版本").addText((text) => {
      text.setValue(this.filter.version ?? "");
      text.onChange((value) => {
        this.filter = { ...this.filter, version: value.trim() || undefined };
        this.render();
      });
    });
    new Setting(root).setName("Locale").addText((text) => {
      text.setValue(this.filter.locale ?? "");
      text.onChange((value) => {
        this.filter = { ...this.filter, locale: value.trim() || undefined };
        this.render();
      });
    });
    new Setting(root).setName("推送状态").addText((text) => {
      text.setPlaceholder("synced / conflict / unmapped …");
      text.setValue(this.filter.pushStatus ?? "");
      text.onChange((value) => {
        this.filter = { ...this.filter, pushStatus: value.trim() || undefined };
        this.render();
      });
    });
    new Setting(root).setName("审核状态").addText((text) => {
      text.setValue(this.filter.reviewStatus ?? "");
      text.onChange((value) => {
        this.filter = { ...this.filter, reviewStatus: value.trim() || undefined };
        this.render();
      });
    });
    new Setting(root).setName("排序").addDropdown((dropdown) => {
      dropdown.addOption("localPath", "路径");
      dropdown.addOption("title", "标题");
      dropdown.addOption("pushStatus", "推送状态");
      dropdown.addOption("lastSyncedAt", "最近同步");
      dropdown.setValue(this.sortKey);
      dropdown.onChange((value) => {
        this.sortKey = value as DocumentCenterSortKey;
        this.listScrollTop = 0;
        this.render();
      });
    });

    const actions = root.createDiv({ cls: "wiki-sync-actions" });
    this.button(actions, "刷新本地索引", () => {
      void this.refreshLocalIndex();
    });
    this.button(actions, "检查远端", () => {
      void this.checkRemote();
    });
    this.button(actions, "打开映射配置", () => {
      void openMappingConfig(this.plugin);
    });
    this.button(actions, "批量计划预览（不自动写入）", () => {
      this.showBatchPreview(visible);
    });
    this.button(actions, "全选当前列表", () => {
      for (const row of visible) this.selected.add(row.localPath);
      new Notice(`已选 ${this.selected.size} 项（仅本地选择，不会写入）`);
      this.render();
    });
    this.button(actions, "清空选择", () => {
      this.selected.clear();
      this.render();
    });

    if (this.batchPreview) this.renderBatchPreviewPanel(root, this.batchPreview);

    if (this.panel === "tree") {
      this.renderTree(root, buildDocumentCenterTree(visible));
      return;
    }
    if (this.panel === "conflicts") {
      this.renderConflictTodos(root, visible);
      return;
    }
    if (this.panel === "recycle") {
      this.renderRecycleBin(root);
      return;
    }
    if (this.panel === "failed") {
      this.renderFailed(root, listFailedTasks(visible));
      return;
    }

    const narrow = root.clientWidth > 0 && root.clientWidth < 720;
    if (narrow) this.renderCards(root, visible);
    else this.renderTable(root, visible);
  }

  private showBatchPreview(rows: DocumentCenterRow[]): void {
    const selectedRows = rows.filter((row) => this.selected.has(row.localPath));
    const target = selectedRows.length ? selectedRows : rows.slice(0, 50);
    this.batchPreview = buildBatchPlanPreview(target);
    this.batchCancelRequested = false;
    this.render();
  }

  private renderBatchPreviewPanel(root: HTMLElement, preview: BatchPlanPreview): void {
    const panel = root.createDiv({ cls: "wiki-sync-batch-preview" });
    panel.createEl("h3", { text: "批量计划预览" });
    panel.createEl("p", { cls: "wiki-sync-muted", text: preview.modeLabel });
    panel.createEl("p", { text: preview.summary });
    const list = panel.createEl("ul");
    for (const item of preview.items.slice(0, 100)) {
      list.createEl("li", { text: `${item.action}: ${item.localPath} — ${item.reason}` });
    }
    if (preview.items.length > 100) {
      panel.createEl("p", { cls: "wiki-sync-muted", text: `…另有 ${preview.items.length - 100} 项未展开显示` });
    }
    const actions = panel.createDiv({ cls: "wiki-sync-actions" });
    this.button(actions, "逐项打开预览/合并（安全门禁复用单项流程）", () => {
      void this.runBatchOpenFlows(preview);
    });
    this.button(actions, this.batchRunning ? "请求取消" : "关闭预览", () => {
      if (this.batchRunning) {
        this.batchCancelRequested = true;
        new Notice("已请求取消批量打开");
        return;
      }
      this.batchPreview = null;
      this.render();
    });
  }

  private async runBatchOpenFlows(preview: BatchPlanPreview): Promise<void> {
    if (this.batchRunning) {
      new Notice("批量打开仍在进行");
      return;
    }
    this.batchRunning = true;
    this.batchCancelRequested = false;
    const notice = new Notice("正在按计划逐项打开…", 0);
    try {
      const { results, cancelled } = await runBatchOpenSingleItemFlows({
        preview,
        shouldCancel: () => this.batchCancelRequested,
        onProgress: (done, total, item) => {
          notice.setMessage(`批量打开 ${done + 1}/${total}：${item.localPath}`);
        },
        openItem: async (item: BatchPlanItem) => {
          const row = this.rows.find((entry) => entry.localPath === item.localPath);
          if (!row) throw new Error(`找不到行 ${item.localPath}`);
          if (item.action === "open-merge") {
            this.openConflict(row);
            return;
          }
          if (item.action === "push-preview") {
            await this.previewPush(row);
            return;
          }
          if (item.action === "pull-preview") {
            await this.previewPull(row);
            return;
          }
        },
      });
      const opened = results.filter((item) => item.status === "opened").length;
      const failed = results.filter((item) => item.status === "failed").length;
      notice.hide();
      new Notice(
        cancelled
          ? `批量打开已取消：成功打开 ${opened}，失败 ${failed}`
          : `批量打开完成：成功打开 ${opened}，失败 ${failed}（均为单项预览入口，未绕过安全门禁）`,
      );
    } catch (error) {
      notice.hide();
      new Notice(`批量打开失败：${error instanceof Error ? error.message : String(error)}`);
    } finally {
      this.batchRunning = false;
      this.render();
    }
  }

  private renderTree(root: HTMLElement, nodes: DocumentCenterTreeNode[]): void {
    const box = root.createDiv({ cls: "wiki-sync-doc-tree" });
    const walk = (list: DocumentCenterTreeNode[], depth: number) => {
      for (const node of list) {
        const row = box.createDiv({ cls: "wiki-sync-doc-tree-row" });
        row.style.paddingLeft = `${depth * 14}px`;
        const expandable = node.children.length > 0;
        const open = this.expanded.has(node.id) || depth < 1;
        const mark = expandable ? (open ? "▼" : "▶") : "•";
        const label = row.createEl("button", {
          text: `${mark} ${node.label}  (${node.counts.files} 文件${node.counts.conflicts ? ` · ${node.counts.conflicts} 冲突` : ""}${node.counts.errors ? ` · ${node.counts.errors} 失败` : ""})`,
        });
        label.addEventListener("click", () => {
          if (expandable) {
            if (this.expanded.has(node.id)) this.expanded.delete(node.id);
            else this.expanded.add(node.id);
            this.render();
            return;
          }
          if (node.row) void openDocumentCenterFile(this.plugin, node.row.localPath);
        });
        if (node.row) {
          this.button(row, "解决冲突", () => this.openConflict(node.row!));
        }
        if (expandable && open) walk(node.children, depth + 1);
      }
    };
    walk(nodes, 0);
  }

  private renderConflictTodos(root: HTMLElement, rows: DocumentCenterRow[]): void {
    const todos = listConflictTodos(rows);
    root.createEl("p", { text: `冲突待办 ${todos.length} 项` });
    for (const item of todos) {
      const card = root.createDiv({ cls: "wiki-sync-doc-card" });
      card.createEl("strong", { text: item.title });
      card.createEl("div", { text: `${item.localPath} · ${item.source}`, cls: "wiki-sync-muted" });
      if (item.message) card.createEl("div", { text: item.message });
      const actions = card.createDiv({ cls: "wiki-sync-actions" });
      this.button(actions, "打开", () => void openDocumentCenterFile(this.plugin, item.localPath));
      this.button(actions, "解决冲突", () => void mergeCommands.openMergeForPath(this.plugin as any, item.localPath));
    }
  }

  private renderRecycleBin(root: HTMLElement): void {
    const recycle = buildRecycleBinRows({
      rows: this.rows,
      deletionRecords: this.plugin.deletionRecords,
      tombstones: this.plugin.deletionTombstones,
    });
    root.createEl("p", {
      text: `回收站 ${recycle.length} 条（drop 不删本地；可打开删除预览确认远端删除）`,
    });
    for (const item of recycle) {
      const card = root.createDiv({ cls: "wiki-sync-doc-card" });
      card.createEl("strong", { text: item.localPath });
      card.createEl("div", {
        text: `${item.status} · ${item.remotePath ?? "—"} · ${item.remotePageId ?? "—"}`,
        cls: "wiki-sync-muted",
      });
      if (item.message) card.createEl("div", { text: item.message });
      const actions = card.createDiv({ cls: "wiki-sync-actions" });
      this.button(actions, "打开本地", () => void openDocumentCenterFile(this.plugin, item.localPath));
      this.button(actions, "删除预览", () => void deletionCommands.openDeletionPreviewForPath(this.plugin, item.localPath));
    }
  }

  private renderFailed(root: HTMLElement, rows: DocumentCenterRow[]): void {
    root.createEl("p", { text: `失败/待恢复 ${rows.length} 项（可重试打开推送/拉取面板，不会自动写入）` });
    for (const row of rows) {
      const card = root.createDiv({ cls: "wiki-sync-doc-card" });
      card.createEl("strong", { text: row.title });
      card.createEl("div", { text: row.localPath, cls: "wiki-sync-muted" });
      card.createEl("div", { text: row.lastError || row.pushStatus });
      const actions = card.createDiv({ cls: "wiki-sync-actions" });
      this.button(actions, "打开", () => void openDocumentCenterFile(this.plugin, row.localPath));
      this.button(actions, "重试推送预览", () => void this.previewPush(row));
      this.button(actions, "重试拉取预览", () => void this.previewPull(row));
      this.button(actions, "解决冲突", () => this.openConflict(row));
    }
  }

  private renderTable(root: HTMLElement, rows: DocumentCenterRow[]): void {
    const useVirtual = rows.length > 200;
    const scroller = root.createDiv({ cls: "wiki-sync-virtual-scroll" });
    scroller.style.maxHeight = "640px";
    scroller.style.overflow = "auto";
    scroller.style.position = "relative";

    const table = scroller.createEl("table", { cls: "wiki-sync-doc-table" });
    const head = table.createEl("thead").createEl("tr");
    for (const label of ["选", "文档", "目标", "文档集", "技术版本", "推送", "拉取", "审核", "翻译", "诊断", "最近操作", "操作"]) {
      head.createEl("th", { text: label });
    }
    const body = table.createEl("tbody");
    const viewportHeight = Math.max(120, scroller.clientHeight || this.listViewportHeight);
    this.listViewportHeight = viewportHeight;
    const itemHeight = 44;
    const window = computeVirtualWindow({
      total: rows.length,
      scrollTop: this.listScrollTop,
      viewportHeight,
      itemHeight,
    });
    if (useVirtual) {
      root.createEl("p", {
        cls: "wiki-sync-muted",
        text: `虚拟列表：显示 ${window.start + 1}-${window.end} / ${rows.length}（滚动 ${Math.round(this.listScrollTop)}px）`,
      });
      const topPad = body.createEl("tr");
      const topCell = topPad.createEl("td");
      topCell.colSpan = 12;
      topCell.style.height = `${window.offset}px`;
      topCell.style.padding = "0";
      topCell.style.border = "none";
    }
    const visibleRows = useVirtual ? sliceVirtualWindow(rows, window) : rows;
    for (const row of visibleRows) {
      const tr = body.createEl("tr");
      const selectTd = tr.createEl("td");
      const checkbox = selectTd.createEl("input");
      checkbox.type = "checkbox";
      checkbox.checked = this.selected.has(row.localPath);
      checkbox.addEventListener("change", () => {
        if (checkbox.checked) this.selected.add(row.localPath);
        else this.selected.delete(row.localPath);
      });
      const doc = tr.createEl("td");
      doc.createEl("div", { text: row.title, cls: "wiki-sync-doc-title" });
      doc.createEl("div", { text: row.localPath, cls: "wiki-sync-muted" });
      tr.createEl("td", { text: documentCenterTargetLabel(row) });
      tr.createEl("td", { text: row.documentId ?? "—" });
      tr.createEl("td", { text: row.version ? `${row.version}${row.versionStatus ? ` (${row.versionStatus})` : ""}` : "—" });
      tr.createEl("td", { text: row.pushStatus });
      tr.createEl("td", { text: row.pullStatus ?? "not-pulled" });
      tr.createEl("td", { text: row.reviewStatus ?? "none" });
      tr.createEl("td", { text: row.translationStale ? "源语言已更新/翻译过期" : "最新" });
      const diagTd = tr.createEl("td");
      diagTd.createEl("div", { text: documentCenterDiagnosticsLabel(row), cls: row.diagnosticsSummary ? "wiki-sync-error" : "wiki-sync-muted" });
      if (row.diagnostics?.length) {
        diagTd.title = row.diagnostics.map((d) => `${d.severity}: ${d.code} — ${d.message}`).join("\n");
      }
      tr.createEl("td", { text: this.recentLabel(row) });
      this.renderRowActions(tr.createEl("td"), row);
    }
    if (useVirtual) {
      const bottomPad = body.createEl("tr");
      const bottomCell = bottomPad.createEl("td");
      bottomCell.colSpan = 12;
      const bottomHeight = Math.max(0, window.scrollHeight - window.offset - visibleRows.length * itemHeight);
      bottomCell.style.height = `${bottomHeight}px`;
      bottomCell.style.padding = "0";
      bottomCell.style.border = "none";
      scroller.scrollTop = this.listScrollTop;
      scroller.addEventListener("scroll", () => {
        const next = scroller.scrollTop;
        if (Math.abs(next - this.listScrollTop) < 1) return;
        this.listScrollTop = next;
        this.listViewportHeight = scroller.clientHeight || this.listViewportHeight;
        this.render();
      }, { passive: true });
    }
  }

  private renderCards(root: HTMLElement, rows: DocumentCenterRow[]): void {
    const list = root.createDiv({ cls: "wiki-sync-doc-cards" });
    for (const row of rows) {
      const card = list.createDiv({ cls: "wiki-sync-doc-card" });
      card.createEl("strong", { text: row.title });
      card.createEl("div", { text: row.localPath, cls: "wiki-sync-muted" });
      card.createEl("div", { text: documentCenterTargetLabel(row) });
      card.createEl("div", {
        text: `推送 ${row.pushStatus}  ·  拉取 ${row.pullStatus ?? "not-pulled"}  ·  审核 ${row.reviewStatus ?? "none"}  ·  翻译 ${row.translationStale ? "过期" : "最新"}`,
      });
      card.createEl("div", {
        cls: row.diagnosticsSummary ? "wiki-sync-error" : "wiki-sync-muted",
        text: `诊断：${documentCenterDiagnosticsLabel(row)}`,
      });
      this.renderRowActions(card.createDiv({ cls: "wiki-sync-actions" }), row);
    }
  }

  private renderRowActions(parent: HTMLElement, row: DocumentCenterRow): void {
    this.button(parent, "打开", () => void openDocumentCenterFile(this.plugin, row.localPath));
    this.button(parent, "推送", () => void this.previewPush(row));
    this.button(parent, "拉取", () => void this.previewPull(row));
    this.button(parent, "查看记录", () => this.showHistory(row));
    this.button(parent, "解决冲突", () => this.openConflict(row));
  }

  private recentLabel(row: DocumentCenterRow): string {
    const at = row.lastSyncedAt ?? row.lastPulledAt;
    if (!at) return row.lastOperator ?? "—";
    const stamp = new Date(at).toLocaleString();
    return row.lastOperator ? `${stamp}  ·  ${row.lastOperator}` : stamp;
  }

  private button(parent: HTMLElement, label: string, onClick: () => void): void {
    const button = parent.createEl("button", { text: label });
    button.addEventListener("click", onClick);
  }

  private async previewPush(row: DocumentCenterRow): Promise<void> {
    const file = this.plugin.app.vault.getAbstractFileByPath(row.localPath);
    if (!(file instanceof TFile)) {
      new Notice(`找不到文件：${row.localPath}`);
      return;
    }
    await this.plugin.app.workspace.getLeaf(true).openFile(file);
    await this.plugin.activateView();
    new Notice(`已打开推送面板，请先查看 ${row.localPath} 的同步计划再执行。不会批量覆盖。`);
  }

  private async previewPull(row: DocumentCenterRow): Promise<void> {
    await this.plugin.activatePullView();
    new Notice(`已打开拉取面板。默认只应更新本地未变化的页面：${row.localPath}`);
  }

  private showHistory(row: DocumentCenterRow): void {
    const lines = historyLinesForPath(this.plugin, row.localPath);
    const remote = [row.remotePageId ? `远端 Page ID：${row.remotePageId}` : "", row.remotePath ? `远端路径：${row.remotePath}` : ""].filter(Boolean);
    new Notice(["本地同步记录：", ...remote, ...lines].join("\n"), 0);
  }

  private openConflict(row: DocumentCenterRow): void {
    void mergeCommands.openMergeForPath(this.plugin as any, row.localPath);
  }

  private async checkRemote(): Promise<void> {
    if (this.checkingRemote) return;
    const visible = filterDocumentCenterRows(this.rows, this.filter);
    new Notice(`检查远端只会针对当前筛选的 ${visible.length} 篇文档访问 Wiki.js，不会在打开视图时自动执行。`);
    try {
      this.plugin.assertConfigured();
    } catch (error) {
      new Notice(error instanceof Error ? error.message : String(error));
      return;
    }
    this.checkingRemote = true;
    try {
      const siteId = this.plugin.settings.siteId;
      const { WikiJsClient } = await import("../api/wiki-client");
      const { PageCatalogApi } = await import("../api/page-catalog");
      const client = new WikiJsClient(this.plugin.settings.baseUrl, this.plugin.settings.apiToken);
      const catalog = new PageCatalogApi(client.http);
      const locales = [...new Set(visible.map((row) => row.locale).filter((item): item is string => Boolean(item)))];
      const codes = locales.length ? locales : this.plugin.settings.locale ? [this.plugin.settings.locale] : ["en"];
      let complete = true;
      const remotePaths = new Set<string>();
      for (const locale of codes) {
        const result = await catalog.scan(siteId, locale);
        complete = complete && result.complete;
        for (const page of result.entries) remotePaths.add(`${page.locale}::${page.path}`);
      }
      const missing = visible.filter((row) => row.remotePath && !remotePaths.has(`${row.locale ?? ""}::${row.remotePath}`));
      new Notice(
        complete
          ? `远端检查完成：筛选范围内 ${visible.length} 篇，目录命中 ${remotePaths.size} 条路径，未命中 ${missing.length} 篇。未修改本地文件。`
          : `远端目录不完整，未推断删除。目录命中 ${remotePaths.size} 条路径。未修改本地文件。`,
        0,
      );
    } catch (error) {
      new Notice(`检查远端失败：${error instanceof Error ? error.message : String(error)}`);
    } finally {
      this.checkingRemote = false;
    }
  }
}
