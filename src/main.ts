import { Notice, Plugin } from "obsidian";
import { WikiHttpError, WikiJsClient, explainWikiError, isSystemApiKey } from "./api/wiki-client";
import type { ConversionPreviewResult } from "./content/convert-preview";
import type { VaultMappingPreview } from "./mapping/preview";
import { WikiSyncSettingTab } from "./settings";
import { adoptLegacyToken, settingsForSave, storeToken, type TokenSecretStorage } from "./token-store";
import { migrateStoredData } from "./storage/migrate";
import { buildIdentityIndex } from "./storage/identity-index";
import type { LoadedDocumentManifest, VersionPublishOutcome } from "./documents";
import type { PullPlan, PullRecord, PullReport } from "./types/pull";
import type { ReviewBatch, SyncOperator } from "./collaboration";
import { DEFAULT_SETTINGS, SCHEMA_VERSION, type StoredData, type SyncReport, type WikiSyncSettings } from "./types";
import { SYNC_VIEW_TYPE, SyncView } from "./ui/sync-view";
import { VERSION_VIEW_TYPE, VersionView } from "./ui/version-view";
import { PULL_VIEW_TYPE, PullView } from "./ui/pull-view";
import { DOCUMENT_CENTER_VIEW_TYPE, DocumentCenterView } from "./ui/document-center-view";
import * as pullCommands from "./plugin/pull-commands";
import * as syncCommands from "./plugin/sync-commands";
import * as documentCommands from "./plugin/document-commands";
import * as releaseDocsCommands from "./plugin/release-docs-commands";
import { buildDiagnosticExport, renderDiagnosticMarkdown } from "./plugin/diagnostics";
import type { WikiSyncHost } from "./plugin/host";
import { MemoryBaselineStore } from "./sync/baseline";
import { MemoryBaseSnapshotStore } from "./storage/base-snapshot-store";
import { openFrontmatterMigration, rollbackMappingConfig } from "./plugin/migration-commands";
import type { DocumentSyncState } from "./sync/state";
import { migrateDocumentSyncKeyMap, migrateToDocumentSyncStates } from "./sync/state";
import * as deletionCommands from "./plugin/deletion-commands";
import * as mergeCommands from "./plugin/merge-commands";

export default class WikiSyncPlugin extends Plugin implements WikiSyncHost {
  settings: WikiSyncSettings = { ...DEFAULT_SETTINGS };
  records: StoredData["records"] = {};
  assets: StoredData["assets"] = {};
  syncHistory: StoredData["syncHistory"];
  lastReport: SyncReport | null = null;
  lastMappingPreview: VaultMappingPreview | null = null;
  lastConversionPreview: ConversionPreviewResult | null = null;
  lastSyncPlan = null;
  pullRecords: Record<string, PullRecord> = {};
  documentSyncStates: Record<string, DocumentSyncState> = {};
  baselineStore = new MemoryBaselineStore();
  v2BaseStore = new MemoryBaseSnapshotStore();
  deletionRecords: Record<string, import("./deletion").DeletionRecord> = {};
  deletionTombstones: Record<string, import("./deletion").DeletionTombstone> = {};
  lastPullPlan: PullPlan | null = null;
  lastPullReport: PullReport | null = null;
  lastPullContents: Map<string, string> | null = null;
  pulling = false;
  documentManifests: LoadedDocumentManifest[] = [];
  lastVersionOutcome: VersionPublishOutcome | null = null;
  reviewBatches: ReviewBatch[] = [];
  lastOperator: SyncOperator | null = null;
  syncing = false;
  private tokenWrite: Promise<void> = Promise.resolve();
  /** True once the in-memory token is backed by SecretStorage, so saveData() can omit it. */
  private tokenIsSecret = false;

  async onload(): Promise<void> {
    await this.loadStoredData();
    try {
      this.addSettingTab(new WikiSyncSettingTab(this.app, this));

    this.addCommand({
      id: "wiki-sync-frontmatter-migration",
      name: "Frontmatter 迁移预览与确认",
      callback: () => void openFrontmatterMigration(this),
    });
    this.addCommand({
      id: "wiki-sync-rollback-mapping-config",
      name: "回滚映射配置迁移快照",
      callback: () => void rollbackMappingConfig(this),
    });
    } catch (error) {
      console.error("Wiki Sync failed to register settings", error);
      new Notice(`Wiki Sync 设置页注册失败：${error instanceof Error ? error.message : String(error)}`, 0);
    }
    this.registerView(SYNC_VIEW_TYPE, (leaf) => new SyncView(leaf, this));
    this.registerView(VERSION_VIEW_TYPE, (leaf) => new VersionView(leaf, this));
    this.registerView(PULL_VIEW_TYPE, (leaf) => new PullView(leaf, this));
    this.registerView(DOCUMENT_CENTER_VIEW_TYPE, (leaf) => new DocumentCenterView(leaf, this));
    this.registerLocalDocumentCenterEvents();
    this.addRibbonIcon("upload", "推送到 Wiki.js", () => {
      void this.activateView();
    });
    this.addRibbonIcon("download", "从 Wiki.js 拉取", () => {
      void this.activatePullView();
    });
    this.addRibbonIcon("layout-dashboard", "文档管理中心", () => {
      void this.activateDocumentCenterView();
    });
    this.addRibbonIcon("layers", "版本管理", () => {
      void this.activateVersionView();
    });
    this.addCommand({
      id: "open-sync-view",
      name: "打开 Wiki.js 同步面板",
      callback: () => {
        void this.activateView();
      },
    });
    this.addCommand({
      id: "preview-mapping",
      name: "预览 Wiki 目录映射",
      callback: () => {
        void this.previewMappings();
      },
    });
    this.addCommand({
      id: "preview-conversion",
      name: "预览 Markdown 转换",
      callback: () => {
        void this.previewConversion();
      },
    });
    this.addCommand({
      id: "open-version-view",
      name: "打开版本管理",
      callback: () => {
        void this.activateVersionView();
      },
    });
    this.addCommand({
      id: "sync-all",
      name: "同步全部带 wikiPath 的笔记",
      callback: () => {
        void this.syncAll();
      },
    });
    this.addCommand({
      id: "sync-active",
      name: "同步当前笔记到 Wiki.js",
      callback: () => {
        void this.syncActive();
      },
    });
    this.addCommand({
      id: "claim-active",
      name: "认领当前笔记的远端页面",
      callback: () => {
        void this.claimActiveNote();
      },
    });
    this.addCommand({
      id: "open-pull-view",
      name: "打开从 Wiki.js 拉取面板",
      callback: () => {
        void this.activatePullView();
      },
    });
    this.addCommand({
      id: "open-merge-conflict",
      name: "解决当前笔记的三方合并冲突",
      callback: () => {
        const file = this.app.workspace.getActiveFile();
        if (!file) {
          new Notice("当前没有打开的笔记");
          return;
        }
        void mergeCommands.openMergeForPath(this, file.path);
      },
    });
    this.addCommand({
      id: "open-drop-deletion-preview",
      name: "预览并确认 drop 远端删除",
      callback: () => {
        void deletionCommands.openDeletionPreviewForActiveFile(this);
      },
    });

    this.addCommand({
      id: "open-document-center",
      name: "打开文档管理中心",
      callback: () => {
        void this.activateDocumentCenterView();
      },
    });
    this.addCommand({
      id: "record-project-change",
      name: "记录项目功能/缺陷变更",
      callback: () => {
        releaseDocsCommands.openRecordChangeModal(this);
      },
    });
    this.addCommand({
      id: "compile-release-notes",
      name: "整理版本变更",
      callback: () => {
        releaseDocsCommands.openCompileReleaseNotesModal(this);
      },
    });
    this.addCommand({
      id: "export-diagnostics",
      name: "导出脱敏诊断信息",
      callback: () => {
        void this.exportDiagnostics();
      },
    });
  }

  async loadStoredData(): Promise<void> {
    const migrated = migrateStoredData(await this.loadData());
    this.records = migrated.data.records;
    this.assets = migrated.data.assets;
    this.syncHistory = migrated.data.syncHistory;
    this.pullRecords = migrated.data.pullRecords ?? {};
    const rawUnified =
      migrated.data.documentSyncStates ??
      migrateToDocumentSyncStates({ pageRecords: this.records, pullRecords: this.pullRecords });
    const keyMigration = migrateDocumentSyncKeyMap(rawUnified);
    this.documentSyncStates = keyMigration.states;
    if (keyMigration.conflicts.length > 0) {
      console.warn(
        "Wiki Sync: documentSyncStates key migration conflicts",
        keyMigration.conflicts.length,
        keyMigration.conflicts.slice(0, 5),
      );
    }
    this.baselineStore.load(migrated.data.baselineSnapshots as any);
    this.v2BaseStore = new MemoryBaseSnapshotStore(this.baselineStore);
    this.v2BaseStore.load(migrated.data.v2BaseSnapshots);
    this.deletionRecords = migrated.data.deletionRecords ?? {};
    this.deletionTombstones = migrated.data.deletionTombstones ?? {};
    const settings = { ...DEFAULT_SETTINGS, ...migrated.data.settings };
    let stripLegacy = false;
    try {
      const adopted = adoptLegacyToken(this.requireSecretStorage(), settings.apiToken);
      settings.apiToken = adopted.token;
      stripLegacy = adopted.stripLegacy;
      this.tokenIsSecret = true;
    } catch (error) {
      console.error("Wiki Sync could not access secret storage");
      new Notice(error instanceof Error ? error.message : "无法读取密钥存储");
      this.tokenIsSecret = false;
      this.settings = settings;
      return;
    }
    this.settings = settings;
    if (stripLegacy || migrated.changed || keyMigration.migrated > 0 || keyMigration.conflicts.length > 0 || this.bindExistingRecordsToSite()) await this.persist();
  }

  /** Save a token into SecretStorage and keep it out of data.json. */
  async setApiToken(value: string): Promise<void> {
    const token = value.trim();
    const previous = this.settings.apiToken;
    this.settings.apiToken = token;
    const write = this.tokenWrite.then(async () => {
      if (this.settings.apiToken !== token) return;
      try {
        storeToken(this.requireSecretStorage(), token);
        this.tokenIsSecret = true;
        await this.persist();
      } catch (error) {
        if (this.settings.apiToken === token) this.settings.apiToken = previous;
        throw error;
      }
    });
    this.tokenWrite = write.then(
      () => undefined,
      () => undefined,
    );
    await write;
  }

  async persist(): Promise<void> {
    const data: StoredData = {
      schemaVersion: SCHEMA_VERSION,
      settings: settingsForSave(this.settings, this.tokenIsSecret),
      records: this.records,
      assets: this.assets,
    };
    if (this.syncHistory) data.syncHistory = this.syncHistory;
    data.identityIndex = buildIdentityIndex(this.records);
    data.pullRecords = this.pullRecords;
    data.documentSyncStates = this.documentSyncStates;
    data.baselineSnapshots = this.baselineStore.serialize();
    data.v2BaseSnapshots = this.v2BaseStore.serialize();
    data.deletionRecords = this.deletionRecords;
    data.deletionTombstones = this.deletionTombstones;
    await this.saveData(data);
  }

  private requireSecretStorage(): TokenSecretStorage {
    const storage = this.app.secretStorage as TokenSecretStorage | undefined;
    if (!storage || typeof storage.getSecret !== "function" || typeof storage.setSecret !== "function") {
      throw new Error("当前 Obsidian 不支持密钥存储，请升级到 1.11.5 或更高版本");
    }
    return storage;
  }

  async testConnection(): Promise<string> {
    this.assertConfigured();
    const client = new WikiJsClient(this.settings.baseUrl, this.settings.apiToken);
    let user = "Token 已接受";
    try {
      user = await client.whoami();
    } catch (error) {
      if (!(error instanceof WikiHttpError) || error.status !== 403) throw error;
    }
    const site = await client.getSite(this.settings.siteId.trim() || "current");
    this.settings.siteId = site.id;
    await this.persist();
    const primary = site.locales?.primary?.trim();
    const active = site.locales?.active?.filter((code) => code.trim()).join("、");
    const localeText = primary ? ` · 主语言 ${primary}${active && active !== primary ? `（已启用 ${active}）` : ""}` : "";
    return `已连接 ${user} · 站点 ${site.title || site.hostname || site.id}${localeText}`;
  }

  private bindExistingRecordsToSite(): boolean {
    const siteId = this.settings.siteId.trim();
    if (!siteId) return false;
    let changed = false;
    for (const record of Object.values(this.records)) {
      if (!record.siteId) {
        record.siteId = siteId;
        changed = true;
      }
    }
    for (const asset of Object.values(this.assets)) {
      if (!asset.siteId) {
        asset.siteId = siteId;
        changed = true;
      }
    }
    return changed;
  }


  async syncAll(): Promise<void> {
    return await syncCommands.syncAll(this);
  }


  async syncActive(): Promise<void> {
    return await syncCommands.syncActive(this);
  }

  /** Compute a local Markdown conversion preview without uploading or contacting Wiki.js. */

  async previewConversion(): Promise<void> {
    return await syncCommands.previewConversion(this);
  }


  /** Compute a local mapping preview without contacting Wiki.js. */

  async previewMappings(): Promise<void> {
    return await syncCommands.previewMappings(this);
  }



  async buildMappingPreview(): Promise<VaultMappingPreview> {
    return await syncCommands.buildMappingPreview(this);
  }

  async activateView(): Promise<void> {
    const existing = this.app.workspace.getLeavesOfType(SYNC_VIEW_TYPE);
    if (existing.length > 0) {
      await this.app.workspace.revealLeaf(existing[0]);
      this.refreshView();
      return;
    }
    const leaf = this.app.workspace.getRightLeaf(false);
    if (!leaf) {
      new Notice("无法打开同步面板");
      return;
    }
    await leaf.setViewState({ type: SYNC_VIEW_TYPE, active: true });
    await this.app.workspace.revealLeaf(leaf);
  }


  refreshView(): void {
    this.refreshDocumentCenterView();
    for (const leaf of this.app.workspace.getLeavesOfType(SYNC_VIEW_TYPE)) {
      const view = leaf.view;
      if (view instanceof SyncView) view.render();
    }
    this.refreshVersionView();
  }

  refreshVersionView(): void {
    for (const leaf of this.app.workspace.getLeavesOfType(VERSION_VIEW_TYPE)) {
      const view = leaf.view;
      if (view instanceof VersionView) view.render();
    }
  }



  async refreshDocuments(): Promise<LoadedDocumentManifest[]> {
    return await documentCommands.refreshDocuments(this);
  }

  async activateVersionView(): Promise<void> {
    await this.refreshDocuments();
    const existing = this.app.workspace.getLeavesOfType(VERSION_VIEW_TYPE);
    if (existing.length > 0) {
      await this.app.workspace.revealLeaf(existing[0]);
      this.refreshVersionView();
      return;
    }
    const leaf = this.app.workspace.getRightLeaf(false);
    if (!leaf) {
      new Notice("无法打开版本管理");
      return;
    }
    await leaf.setViewState({ type: VERSION_VIEW_TYPE, active: true });
    await this.app.workspace.revealLeaf(leaf);
  }



  async activatePullView(): Promise<void> {
    const existing = this.app.workspace.getLeavesOfType(PULL_VIEW_TYPE);
    if (existing.length > 0) {
      await this.app.workspace.revealLeaf(existing[0]);
      for (const leaf of existing) {
        const view = leaf.view;
        if (view instanceof PullView) view.render();
      }
      return;
    }
    const leaf = this.app.workspace.getRightLeaf(false);
    if (!leaf) {
      new Notice("无法打开拉取面板");
      return;
    }
    await leaf.setViewState({ type: PULL_VIEW_TYPE, active: true });
    await this.app.workspace.revealLeaf(leaf);
  }

  async activateDocumentCenterView(): Promise<void> {
    const existing = this.app.workspace.getLeavesOfType(DOCUMENT_CENTER_VIEW_TYPE);
    const leaf = existing[0] ?? this.app.workspace.getRightLeaf(false) ?? this.app.workspace.getLeaf(true);
    await leaf.setViewState({ type: DOCUMENT_CENTER_VIEW_TYPE, active: true });
    this.app.workspace.revealLeaf(leaf);
    this.refreshDocumentCenterView();
  }

  refreshDocumentCenterView(): void {
    for (const leaf of this.app.workspace.getLeavesOfType(DOCUMENT_CENTER_VIEW_TYPE)) {
      const view = leaf.view;
      if (view instanceof DocumentCenterView) void view.refreshLocalIndex();
    }
  }

  private registerLocalDocumentCenterEvents(): void {
    let timer: number | undefined;
    const pendingChanged = new Set<string>();
    const pendingRemoved = new Set<string>();
    const flush = () => {
      const changed = [...pendingChanged];
      const removed = [...pendingRemoved];
      pendingChanged.clear();
      pendingRemoved.clear();
      this.refreshDocumentCenterViewPartial(changed, removed);
    };
    const schedule = (changed: string[] = [], removed: string[] = []) => {
      for (const path of changed) pendingChanged.add(path);
      for (const path of removed) pendingRemoved.add(path);
      if (timer !== undefined) window.clearTimeout(timer);
      timer = window.setTimeout(flush, 300);
    };
    this.registerEvent(this.app.vault.on("create", (file) => schedule([file.path])));
    this.registerEvent(this.app.vault.on("modify", (file) => schedule([file.path])));
    this.registerEvent(this.app.vault.on("delete", (file) => schedule([], [file.path])));
    this.registerEvent(this.app.vault.on("rename", (file, oldPath) => schedule([file.path], [oldPath])));
    this.registerEvent(this.app.metadataCache.on("changed", (file) => schedule([file.path])));
  }

  refreshDocumentCenterViewPartial(changedPaths: string[], removedPaths: string[] = []): void {
    for (const leaf of this.app.workspace.getLeavesOfType(DOCUMENT_CENTER_VIEW_TYPE)) {
      const view = leaf.view;
      if (view instanceof DocumentCenterView) {
        void view.refreshLocalIndexPartial(changedPaths, removedPaths);
      }
    }
  }


  async createDocumentCollection(input: {
    documentId: string;
    title?: string;
    sourceLocale?: string;
    locales?: string[];
  }): Promise<void> {
    return await documentCommands.createDocumentCollection(this, input);
  }


  async createDocumentVersion(
    documentId: string,
    input: { versionId: string; localRoot?: string; remoteRoot?: string },
  ): Promise<void> {
    return await documentCommands.createDocumentVersion(this, documentId, input);
  }


  async copyDocumentVersion(documentId: string, sourceVersion: string, targetVersion: string): Promise<void> {
    return await documentCommands.copyDocumentVersion(this, documentId, sourceVersion, targetVersion);
  }


  async changeVersionStatus(documentId: string, versionId: string, status: string): Promise<void> {
    return await documentCommands.changeVersionStatus(this, documentId, versionId, status);
  }


  async publishDocumentVersion(
    documentId: string,
    versionId: string,
    options?: { locales?: string[]; setAsDefault?: boolean },
  ): Promise<void> {
    return await documentCommands.publishDocumentVersion(this, documentId, versionId, options);
  }



  async refreshReviews(): Promise<ReviewBatch[]> {
    return await documentCommands.refreshReviews(this);
  }





  async claimActiveNote(): Promise<void> {
    return await syncCommands.claimActiveNote(this);
  }


  async submitVersionReview(documentId: string, versionId: string): Promise<ReviewBatch> {
    return await documentCommands.submitVersionReview(this, documentId, versionId);
  }


  async decideVersionReview(batchId: string, decision: "approved" | "rejected", comment?: string): Promise<ReviewBatch> {
    return await documentCommands.decideVersionReview(this, batchId, decision, comment);
  }



  async removeMissingDocumentPages(documentId: string, versionId: string): Promise<number> {
    return await documentCommands.removeMissingDocumentPages(this, documentId, versionId);
  }




  assertConfigured(): void {
    if (!this.settings.baseUrl.trim()) throw new Error("请先填写 Wiki.js 地址");
    if (!this.settings.apiToken.trim()) throw new Error("请先填写个人访问令牌");
    if (isSystemApiKey(this.settings.apiToken)) {
      throw new Error(explainWikiError("use a personal access token"));
    }
    let url: URL;
    try {
      url = new URL(this.settings.baseUrl);
    } catch {
      throw new Error("Wiki.js 地址不是有效的 URL");
    }
    if (url.protocol !== "https:" && url.protocol !== "http:") {
      throw new Error("Wiki.js 地址需要以 http:// 或 https:// 开头");
    }
  }

  async exportDiagnostics(): Promise<string> {
    const mapping = await syncCommands.mappingConfigForSync(this);
    const snapshot = buildDiagnosticExport({
      generatedAt: Date.now(),
      pluginVersion: this.manifest.version,
      minAppVersion: this.manifest.minAppVersion ?? "1.11.5",
      appVersion: typeof (this.app as { appVersion?: string }).appVersion === "string"
        ? (this.app as { appVersion?: string }).appVersion
        : undefined,
      settings: {
        baseUrl: this.settings.baseUrl,
        apiToken: this.settings.apiToken,
        siteId: this.settings.siteId,
        locale: this.settings.locale,
        publishState: this.settings.publishState,
        assetFolder: this.settings.assetFolder,
        queueServerRender: this.settings.queueServerRender,
        requireReviewBeforeVersionPublish: this.settings.requireReviewBeforeVersionPublish,
      },
      recordCount: Object.keys(this.records).length,
      assetCount: Object.keys(this.assets).length,
      historyCount: this.syncHistory?.length ?? 0,
      lastReport: this.lastReport
        ? {
            created: this.lastReport.created,
            updated: this.lastReport.updated,
            skipped: this.lastReport.skipped,
            failed: this.lastReport.failed,
            conflicts: this.lastReport.conflicts,
            remoteChanged: this.lastReport.remoteChanged,
            adopted: this.lastReport.adopted,
            ignored: this.lastReport.ignored,
            operatorVerified: this.lastReport.operatorVerified,
            operatorSource: this.lastReport.operatorSource,
          }
        : null,
      lastOperator: this.lastOperator,
      mapping: { hasConfig: Boolean(mapping.config), error: mapping.error },
      documents: this.documentManifests.map((loaded) => ({
        documentId: loaded.manifest.documentId,
        versions: loaded.manifest.versions.length,
        defaultVersion: loaded.manifest.defaultVersion,
      })),
      reviewBatchCount: this.reviewBatches.length,
    });
    const markdown = renderDiagnosticMarkdown(snapshot);
    const folder = ".wiki-sync";
    const path = `${folder}/diagnostics-export.md`;
    if (!(await this.app.vault.adapter.exists(folder))) {
      await this.app.vault.adapter.mkdir(folder);
    }
    await this.app.vault.adapter.write(path, markdown);
    new Notice(`已写入脱敏诊断：${path}`);
    return path;
  }

}
