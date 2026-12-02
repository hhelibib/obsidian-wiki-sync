import { Notice, Plugin, TFile } from "obsidian";
import { WikiHttpError, WikiJsClient, explainWikiError, isSystemApiKey } from "./api/wiki-client";
import type { ConversionPreviewResult } from "./content/convert-preview";
import { parseMarkdownFrontmatter } from "./content/frontmatter";
import { sha256Bytes } from "./content/paths";
import { transformMarkdown } from "./content/markdown";
import { stripMarkdownFrontmatter } from "./content/sections";
import { MAX_ASSET_BYTES, type LinkContext, resolveMarkdownLink, resolveWikiLink } from "./sync/links";
import { applyMappingDefaults, loadVaultMappingConfig } from "./mapping/vault";
import { buildMappingPreview, type PreviewNoteInput, type VaultMappingPreview } from "./mapping/preview";
import { WikiSyncSettingTab } from "./settings";
import { applyClaimDecision } from "./sync/claim";
import { inspectClaimTarget, syncFiles } from "./sync/engine";
import { resolveSyncTargets } from "./sync/resolve-targets";
import { ClaimModal } from "./ui/claim-modal";
import { adoptLegacyToken, settingsForSave, storeToken, type TokenSecretStorage } from "./token-store";
import { migrateStoredData } from "./storage/migrate";
import {
  applyVersionCopy,
  applyVersionPublishResult,
  collectVersionFilePaths,
  createDocumentVersion,
  createEmptyManifest,
  documentVaultFrom,
  findVersion,
  loadDocumentManifest,
  inspectVersionNotes,
  loadDocumentManifests,
  markTranslationsStale,
  notesForVersionPublish,
  planVersionCopy,
  removeMissingVersionPages,
  saveDocumentManifest,
  transitionVersionStatus,
  validateVersionManifest,
  type LoadedDocumentManifest,
  type VersionNote,
  type VersionPublishOutcome,
} from "./documents";
import {
  appendSyncHistory,
  applyReviewStale,
  attachOperatorToReport,
  canPublishWithReview,
  completeReviewedPublish,
  createReviewBatch,
  decideReviewBatch,
  evaluateReviewFreshness,
  hashManifestRevision,
  hashReviewContent,
  historyEntriesFromReport,
  latestBatchFor,
  loadReviewBatches,
  ownershipFromFrontmatter,
  resolveOwnership,
  resolveVerifiedOperator,
  reviewHashInputFromMarkdown,
  saveReviewBatch,
  type ReviewBatch,
  type SyncOperator,
} from "./collaboration";
import { DEFAULT_SETTINGS, SCHEMA_VERSION, VERSION_STATUSES, type StoredData, type SyncReport, type VersionStatus, type WikiMappingConfig, type WikiSyncSettings } from "./types";
import { SYNC_VIEW_TYPE, SyncView } from "./ui/sync-view";
import { VERSION_VIEW_TYPE, VersionView } from "./ui/version-view";

export default class WikiSyncPlugin extends Plugin {
  settings: WikiSyncSettings = { ...DEFAULT_SETTINGS };
  records: StoredData["records"] = {};
  assets: StoredData["assets"] = {};
  syncHistory: StoredData["syncHistory"];
  lastReport: SyncReport | null = null;
  lastMappingPreview: VaultMappingPreview | null = null;
  lastConversionPreview: ConversionPreviewResult | null = null;
  documentManifests: LoadedDocumentManifest[] = [];
  lastVersionOutcome: VersionPublishOutcome | null = null;
  reviewBatches: ReviewBatch[] = [];
  lastOperator: SyncOperator | null = null;
  private syncing = false;
  private tokenWrite: Promise<void> = Promise.resolve();
  /** True once the in-memory token is backed by SecretStorage, so saveData() can omit it. */
  private tokenIsSecret = false;

  async onload(): Promise<void> {
    await this.loadStoredData();
    try {
      this.addSettingTab(new WikiSyncSettingTab(this.app, this));
    } catch (error) {
      console.error("Wiki Sync failed to register settings", error);
      new Notice(`Wiki Sync 设置页注册失败：${error instanceof Error ? error.message : String(error)}`, 0);
    }
    this.registerView(SYNC_VIEW_TYPE, (leaf) => new SyncView(leaf, this));
    this.registerView(VERSION_VIEW_TYPE, (leaf) => new VersionView(leaf, this));
    this.addRibbonIcon("upload", "Wiki.js 同步", () => {
      void this.activateView();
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
  }

  async loadStoredData(): Promise<void> {
    const migrated = migrateStoredData(await this.loadData());
    this.records = migrated.data.records;
    this.assets = migrated.data.assets;
    this.syncHistory = migrated.data.syncHistory;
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
    if (stripLegacy || migrated.changed || this.bindExistingRecordsToSite()) await this.persist();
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
    await this.runSync(this.app.vault.getMarkdownFiles());
  }

  async syncActive(): Promise<void> {
    const file = this.app.workspace.getActiveFile();
    if (!file || file.extension !== "md") {
      new Notice("请先打开一篇 Markdown 笔记");
      return;
    }
    await this.runSync([file]);
  }

  /** Compute a local Markdown conversion preview without uploading or contacting Wiki.js. */
  async previewConversion(): Promise<void> {
    const notice = new Notice("正在预览 Markdown 转换…", 0);
    try {
      this.lastConversionPreview = await this.buildConversionPreview();
      notice.hide();
      const items = this.lastConversionPreview.items;
      const blocked = items.filter((item) => item.errors.length).length;
      const warn = items.reduce((sum, item) => sum + item.warnings.length, 0);
      new Notice(
        blocked
          ? `已预览 ${items.length} 篇笔记，其中 ${blocked} 篇存在会阻止发布的附件问题。`
          : warn
            ? `已预览 ${items.length} 篇笔记，共 ${warn} 条提示。`
            : `已预览 ${items.length} 篇笔记的转换结果。`,
      );
      await this.activateView();
      this.refreshView();
    } catch (error) {
      notice.hide();
      new Notice(error instanceof Error ? error.message : String(error));
    }
  }

  private async buildConversionPreview(): Promise<ConversionPreviewResult> {
    const files = this.app.vault.getMarkdownFiles();
    const ctx: LinkContext = {
      app: this.app,
      settings: this.settings,
      store: { assets: this.assets, persist: () => this.persist() },
      siteId: this.settings.siteId,
      locale: this.settings.locale || "zh",
      allowUpload: false,
    };
    const items = [];
    for (const file of files) {
      const source = await this.app.vault.read(file);
      const body = stripMarkdownFrontmatter(source).replace(/^\r?\n/, "");
      const transformed = await transformMarkdown(
        body,
        (target, heading, embed) => resolveWikiLink(ctx, file, target, heading, embed),
        (href, embed) => resolveMarkdownLink(ctx, file, href, embed),
      );
      items.push({ localPath: file.path, ...transformed });
    }
    return { items, scope: "vault" };
  }

  /** Compute a local mapping preview without contacting Wiki.js. */
  async previewMappings(): Promise<void> {
    const notice = new Notice("正在计算映射预览…", 0);
    try {
      this.lastMappingPreview = await this.buildMappingPreview();
      notice.hide();
      const preview = this.lastMappingPreview;
      const conflictCount = preview.conflicts.length;
      new Notice(
        conflictCount
          ? `映射预览：${preview.items.length} 篇可发布，${conflictCount} 组路径冲突`
          : `映射预览：${preview.items.length} 篇可发布`,
      );
      await this.activateView();
      this.refreshView();
    } catch (error) {
      notice.hide();
      new Notice(error instanceof Error ? error.message : String(error));
    }
  }

  private async mappingConfigForSync(): Promise<{ config: WikiMappingConfig; error?: string }> {
    const loaded = await loadVaultMappingConfig(this.app.vault.adapter);
    return {
      config: applyMappingDefaults(loaded.config, {
        siteId: this.settings.siteId,
        locale: this.settings.locale,
      }),
      error: loaded.error,
    };
  }

  async buildMappingPreview(): Promise<VaultMappingPreview> {
    const loaded = await loadVaultMappingConfig(this.app.vault.adapter);
    const config = applyMappingDefaults(loaded.config, {
      siteId: this.settings.siteId,
      locale: this.settings.locale,
    });
    const notes: PreviewNoteInput[] = [];
    for (const file of this.app.vault.getMarkdownFiles()) {
      const cached = this.app.metadataCache.getFileCache(file)?.frontmatter;
      const frontmatter = cached ?? parseMarkdownFrontmatter(await this.app.vault.read(file));
      notes.push({ localPath: file.path, frontmatter });
    }
    const preview = buildMappingPreview(notes, config);
    return {
      ...preview,
      config,
      configPath: loaded.path,
      configFound: loaded.found,
      configError: loaded.error,
    };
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

  private async runSync(files: TFile[]): Promise<void> {
    if (this.syncing) {
      new Notice("同步正在进行");
      return;
    }
    try {
      this.assertConfigured();
    } catch (error) {
      new Notice(error instanceof Error ? error.message : String(error));
      return;
    }

    this.syncing = true;
    const notice = new Notice("正在同步到 Wiki.js…", 0);
    try {
      const mapping = await this.mappingConfigForSync();
      if (mapping.error) {
        new Notice(`映射配置无法使用：${mapping.error}。将只同步写了显式路径的笔记。`);
      }
      this.lastReport = await syncFiles(this.app, this.settings, {
        records: this.records,
        assets: this.assets,
        persist: () => this.persist(),
      }, files, { mappingConfig: mapping.config });
      this.lastReport = await this.recordSyncOperator(this.lastReport);
      await this.persist();
      const report = this.lastReport;
      await this.touchTranslationsFromReport(report);
      notice.hide();
      new Notice(`同步完成：新建 ${report.created}，更新 ${report.updated}，冲突 ${report.conflicts}，远端已改 ${report.remoteChanged}，未覆盖 ${report.adopted}，失败 ${report.failed}`);
      this.refreshView();
    } catch (error) {
      notice.hide();
      new Notice(error instanceof Error ? error.message : String(error));
    } finally {
      this.syncing = false;
    }
  }

  private refreshView(): void {
    for (const leaf of this.app.workspace.getLeavesOfType(SYNC_VIEW_TYPE)) {
      const view = leaf.view;
      if (view instanceof SyncView) view.render();
    }
    this.refreshVersionView();
  }

  private refreshVersionView(): void {
    for (const leaf of this.app.workspace.getLeavesOfType(VERSION_VIEW_TYPE)) {
      const view = leaf.view;
      if (view instanceof VersionView) view.render();
    }
  }

  private documentVault() {
    return documentVaultFrom(this.app.vault.adapter, () => this.app.vault.getFiles().map((file) => file.path));
  }

  async refreshDocuments(): Promise<LoadedDocumentManifest[]> {
    this.documentManifests = await loadDocumentManifests(this.documentVault());
    await this.refreshReviews();
    this.refreshVersionView();
    return this.documentManifests;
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

  async createDocumentCollection(input: {
    documentId: string;
    title?: string;
    sourceLocale?: string;
    locales?: string[];
  }): Promise<void> {
    const documentId = input.documentId.trim();
    if (!documentId) throw new Error("documentId 不能为空");
    const vault = this.documentVault();
    if (await loadDocumentManifest(vault, documentId)) {
      throw new Error(`文档 ${documentId} 已存在`);
    }
    const manifest = createEmptyManifest({
      documentId,
      title: input.title,
      sourceLocale: input.sourceLocale,
      locales: input.locales,
    });
    await saveDocumentManifest(vault, manifest);
    await this.refreshDocuments();
    new Notice(`已创建文档集 ${manifest.documentId}`);
  }

  async createDocumentVersion(
    documentId: string,
    input: { versionId: string; localRoot?: string; remoteRoot?: string },
  ): Promise<void> {
    const vault = this.documentVault();
    const loaded = await loadDocumentManifest(vault, documentId.trim());
    if (!loaded) throw new Error(`找不到文档 ${documentId}`);
    const next = createDocumentVersion(loaded.manifest, input);
    await saveDocumentManifest(vault, next);
    await this.refreshDocuments();
    new Notice(`已创建版本 ${input.versionId.trim()}`);
  }

  async copyDocumentVersion(documentId: string, sourceVersion: string, targetVersion: string): Promise<void> {
    const vault = this.documentVault();
    const loaded = await loadDocumentManifest(vault, documentId.trim());
    if (!loaded) throw new Error(`找不到文档 ${documentId}`);
    const source = findVersion(loaded.manifest, sourceVersion.trim());
    const allMarkdown = this.app.vault.getMarkdownFiles().map((file) => file.path);
    const files = [];
    for (const path of collectVersionFilePaths(source, allMarkdown)) {
      const file = this.app.vault.getAbstractFileByPath(path);
      if (!(file instanceof TFile)) continue;
      files.push({ localPath: path, markdown: await this.app.vault.read(file) });
    }
    if (files.length === 0) throw new Error(`版本 ${sourceVersion} 下没有可复制的笔记`);
    const plan = planVersionCopy(loaded.manifest, {
      sourceVersion: sourceVersion.trim(),
      targetVersion: targetVersion.trim(),
      files,
    });
    await applyVersionCopy(vault, plan);
    await this.refreshDocuments();
    new Notice(`已复制 ${sourceVersion} 到 ${targetVersion}，共 ${plan.files.length} 篇，未改动源版本文件`);
  }

  async changeVersionStatus(documentId: string, versionId: string, status: string): Promise<void> {
    const nextStatus = status.trim() as VersionStatus;
    if (!(VERSION_STATUSES as readonly string[]).includes(nextStatus)) {
      throw new Error("状态只能是 draft、active、maintenance、deprecated 或 archived");
    }
    const vault = this.documentVault();
    const loaded = await loadDocumentManifest(vault, documentId.trim());
    if (!loaded) throw new Error(`找不到文档 ${documentId}`);
    const next = transitionVersionStatus(loaded.manifest, versionId.trim(), nextStatus);
    await saveDocumentManifest(vault, next);
    await this.refreshDocuments();
    new Notice(`版本 ${versionId} 已改为 ${nextStatus}。归档不会删除历史内容。`);
  }

  async publishDocumentVersion(
    documentId: string,
    versionId: string,
    options?: { locales?: string[]; setAsDefault?: boolean },
  ): Promise<void> {
    this.assertConfigured();
    if (this.syncing) {
      new Notice("同步正在进行");
      return;
    }
    const vault = this.documentVault();
    const loaded = await loadDocumentManifest(vault, documentId.trim());
    if (!loaded) throw new Error(`找不到文档 ${documentId}`);
    const notes = notesForVersionPublish(loaded.manifest, versionId.trim(), options?.locales);
    if (notes.length === 0) throw new Error(`版本 ${versionId} 没有可发布的笔记`);
    const manifestIssues = validateVersionManifest(loaded.manifest, versionId.trim());
    if (manifestIssues.length > 0) {
      throw new Error(`版本清单无效，已阻止发布：${manifestIssues.map((issue) => issue.message).join("；")}`);
    }
    const existing: string[] = [];
    const unavailable: string[] = [];
    const files: TFile[] = [];
    for (const note of notes) {
      const file = this.app.vault.getAbstractFileByPath(note.localPath);
      if (file instanceof TFile && file.extension === "md") {
        existing.push(note.localPath);
        files.push(file);
      } else if (file) {
        unavailable.push(note.localPath);
      }
    }
    const integrity = inspectVersionNotes(notes, existing, { unavailablePaths: unavailable });
    if (integrity.missing > 0 || integrity.unavailable > 0) {
      const outcome = applyVersionPublishResult(loaded.manifest, {
        versionId: versionId.trim(),
        notes,
        report: { items: [], ignored: 0 },
        setAsDefault: options?.setAsDefault,
        sourceLocale: loaded.manifest.sourceLocale,
        missingFiles: integrity.missingFiles,
        unavailableFiles: integrity.unavailableFiles,
        attempted: 0,
      });
      await saveDocumentManifest(vault, outcome.manifest);
      this.lastVersionOutcome = outcome;
      await this.refreshDocuments();
      this.refreshView();
      const missingText = integrity.missingFiles.join("、");
      throw new Error(
        `版本清单中有 ${integrity.missing} 个页面在库中缺失${missingText ? `：${missingText}` : ""}。已阻止发布，默认版本未切换。`,
      );
    }

    let batch = latestBatchFor(this.reviewBatches, documentId.trim(), versionId.trim());
    if (this.settings.requireReviewBeforeVersionPublish && batch) {
      const currentHashes = await this.currentReviewHashes(notes);
      const revision = await hashManifestRevision(loaded.manifest, versionId.trim(), options?.locales);
      const freshness = evaluateReviewFreshness({ batch, currentHashes, manifestRevision: revision });
      if (!freshness.fresh) {
        batch = applyReviewStale(batch, freshness);
        await saveReviewBatch(vault, batch);
        await this.refreshReviews();
        const changed = freshness.staleItems.join("、");
        throw new Error(`${freshness.staleReason ?? "审核内容已过期，需重新提交审核"}${changed ? `：${changed}` : ""}`);
      }
    }
    const reviewGate = canPublishWithReview({
      requireReview: this.settings.requireReviewBeforeVersionPublish,
      batch,
    });
    if (!reviewGate.allowed) {
      const staleHint = reviewGate.reason === "batch-stale" || reviewGate.reason === "batch-missing-hash"
        ? "审核通过后内容已变化或缺少哈希锁定，请重新提交审核后再发布。"
        : "该版本尚未审核通过，不能发布。可先在版本管理里提交并批准审核。普通笔记同步不要求审核，也不要求走 Git。";
      throw new Error(staleHint);
    }

    this.syncing = true;
    const notice = new Notice(`正在发布 ${documentId} ${versionId}…`, 0);
    try {
      const mapping = await this.mappingConfigForSync();
      const pathHints: Record<string, string> = {};
      for (const note of notes) {
        if (note.remotePath) pathHints[note.localPath] = note.remotePath;
      }
      const report = await syncFiles(this.app, this.settings, {
        records: this.records,
        assets: this.assets,
        persist: () => this.persist(),
      }, files, { mappingConfig: mapping.config, pathHints });
      this.lastReport = await this.recordSyncOperator(report);
      await this.persist();
      const outcome = applyVersionPublishResult(loaded.manifest, {
        versionId: versionId.trim(),
        notes,
        report,
        setAsDefault: options?.setAsDefault,
        sourceLocale: loaded.manifest.sourceLocale,
      });
      await saveDocumentManifest(vault, outcome.manifest);
      this.lastVersionOutcome = outcome;
      const batch = latestBatchFor(this.reviewBatches, documentId.trim(), versionId.trim());
      if (batch && (batch.status === "approved" || batch.status === "published")) {
        const completed = completeReviewedPublish(batch, outcome.success);
        await saveReviewBatch(vault, completed);
        await this.refreshReviews();
      }
      await this.refreshDocuments();
      notice.hide();
      new Notice(
        outcome.success
          ? `版本 ${versionId} 发布成功${outcome.defaultVersionSwitched ? `，默认版本已切换为 ${outcome.defaultVersion}` : ""}`
          : `版本 ${versionId} 发布未完全成功，默认版本仍为 ${outcome.defaultVersion ?? "未设置"}`,
      );
      this.refreshView();
    } catch (error) {
      notice.hide();
      throw error;
    } finally {
      this.syncing = false;
    }
  }


  async refreshReviews(): Promise<ReviewBatch[]> {
    this.reviewBatches = await loadReviewBatches(this.documentVault());
    this.refreshVersionView();
    return this.reviewBatches;
  }

  private async resolveOperator(): Promise<SyncOperator | undefined> {
    const resolution = await this.resolveCurrentOperator();
    return resolution.operatorVerified ? resolution.operator : undefined;
  }

  private async resolveCurrentOperator() {
    const client = new WikiJsClient(this.settings.baseUrl, this.settings.apiToken);
    const resolution = await resolveVerifiedOperator(() => client.whoamiProfile());
    if (resolution.operatorVerified && resolution.operator) {
      this.lastOperator = resolution.operator;
    }
    return resolution;
  }

  private async recordSyncOperator(report: SyncReport): Promise<SyncReport> {
    const resolution = await this.resolveCurrentOperator();
    const next = attachOperatorToReport(report, resolution);
    this.syncHistory = appendSyncHistory(this.syncHistory, historyEntriesFromReport(next));
    return next;
  }

  async claimActiveNote(): Promise<void> {
    try {
      this.assertConfigured();
    } catch (error) {
      new Notice(error instanceof Error ? error.message : String(error));
      return;
    }
    const file = this.app.workspace.getActiveFile();
    if (!file || file.extension !== "md") {
      new Notice("请先打开一篇 Markdown 笔记");
      return;
    }
    const notice = new Notice("正在读取远端页面…", 0);
    try {
      const mapping = await this.mappingConfigForSync();
      const frontmatter = this.app.metadataCache.getFileCache(file)?.frontmatter ?? parseMarkdownFrontmatter(await this.app.vault.read(file));
      const resolved = resolveSyncTargets([{ localPath: file.path, frontmatter }], mapping.config);
      const target = resolved.targets[0];
      if (!target) {
        const blocked = resolved.blocked[0];
        throw new Error(blocked?.message ?? "当前笔记没有可认领的映射目标。请先写 wikiPath / wiki.path，或把它放到已配置的目录映射中。");
      }
      const client = new WikiJsClient(this.settings.baseUrl, this.settings.apiToken);
      const site = await client.getSite(target.siteId.trim() || "current");
      const proposal = await inspectClaimTarget(this.app, this.settings, {
        records: this.records,
        assets: this.assets,
        persist: () => this.persist(),
      }, file, target, client, site);
      const current = await this.resolveCurrentOperator();
      notice.hide();
      new ClaimModal(this.app, {
        proposal,
        currentOperator: current.operatorVerified ? current.operator : undefined,
        lastIdentifiedOperator: this.lastOperator ?? undefined,
      }, async (choice, confirmOverwriteRemote) => {
        const decision = applyClaimDecision({ proposal, choice, confirmOverwriteRemote });
        if (decision.choice === "defer") {
          new Notice(decision.message);
          return;
        }
        if (decision.choice === "accept-remote") {
          this.records[proposal.localPath] = decision.record;
          await this.persist();
          new Notice(decision.message);
          this.refreshView();
          return;
        }
        this.lastReport = await syncFiles(this.app, this.settings, {
          records: this.records,
          assets: this.assets,
          persist: () => this.persist(),
        }, [file], {
          mappingConfig: mapping.config,
          claimWrites: {
            [file.path]: { confirm: true, plannedRemoteHash: proposal.remoteHash },
          },
        });
        this.lastReport = await this.recordSyncOperator(this.lastReport);
        await this.persist();
        new Notice(this.lastReport.items[0]?.message ?? decision.message);
        this.refreshView();
      }).open();
    } catch (error) {
      notice.hide();
      new Notice(error instanceof Error ? error.message : String(error));
    }
  }

  async submitVersionReview(documentId: string, versionId: string): Promise<ReviewBatch> {
    await this.refreshDocuments();
    await this.refreshReviews();
    const loaded = this.documentManifests.find((item) => item.manifest.documentId === documentId.trim());
    if (!loaded) throw new Error(`找不到文档 ${documentId}`);
    const notes = notesForVersionPublish(loaded.manifest, versionId.trim());
    if (notes.length === 0) throw new Error(`版本 ${versionId} 没有可审核的笔记`);
    const existing = notes
      .map((note) => note.localPath)
      .filter((path) => {
        const file = this.app.vault.getAbstractFileByPath(path);
        return file instanceof TFile && file.extension === "md";
      });
    const integrity = inspectVersionNotes(notes, existing);
    if (integrity.missing > 0) {
      throw new Error(`提交审核前有 ${integrity.missing} 个清单页面在库中缺失：${integrity.missingFiles.join("、")}`);
    }
    const hashes = await this.currentReviewHashes(notes);
    const items = [];
    for (const note of notes) {
      const file = this.app.vault.getAbstractFileByPath(note.localPath);
      const frontmatter = file instanceof TFile
        ? (this.app.metadataCache.getFileCache(file)?.frontmatter ?? parseMarkdownFrontmatter(await this.app.vault.read(file)))
        : undefined;
      const ownership = resolveOwnership(
        ownershipFromFrontmatter(frontmatter as Record<string, unknown> | undefined),
        note.locale,
        { pageOwner: loaded.manifest.owner, localeOwners: loaded.manifest.localeOwners },
      );
      items.push({
        localPath: note.localPath,
        pageKey: note.pageKey,
        locale: note.locale,
        owner: ownership.pageOwner,
        languageOwner: ownership.languageOwner,
        submittedHash: hashes[note.localPath],
      });
    }
    const batch = createReviewBatch({
      id: `${documentId.trim()}-${versionId.trim()}-${Date.now()}`,
      documentId: documentId.trim(),
      versionId: versionId.trim(),
      locales: [...new Set(notes.map((note) => note.locale))],
      items,
      requestedBy: await this.resolveOperator(),
      manifestRevision: await hashManifestRevision(loaded.manifest, versionId.trim()),
    });
    await saveReviewBatch(this.documentVault(), batch);
    await this.refreshReviews();
    new Notice(`已提交 ${documentId} ${versionId} 审核，共 ${items.length} 篇`);
    return batch;
  }

  async decideVersionReview(batchId: string, decision: "approved" | "rejected", comment?: string): Promise<ReviewBatch> {
    await this.refreshReviews();
    const current = this.reviewBatches.find((batch) => batch.id === batchId);
    if (!current) throw new Error(`找不到审核批次 ${batchId}`);
    const reviewer = await this.resolveOperator();
    if (!reviewer) throw new Error("无法确认审核人。请先用个人访问令牌测试连接。");
    const next = decideReviewBatch(current, decision, reviewer, comment);
    await saveReviewBatch(this.documentVault(), next);
    await this.refreshReviews();
    new Notice(decision === "approved" ? `已批准 ${batchId}，可以发布` : `已驳回 ${batchId}`);
    return next;
  }

  private async touchTranslationsFromReport(report: SyncReport): Promise<void> {
    const updated = report.items.filter((item) => item.action === "created" || item.action === "updated");
    if (updated.length === 0) return;
    await this.refreshDocuments();
    const vault = this.documentVault();
    for (const loaded of this.documentManifests) {
      const sourceLocale = loaded.manifest.sourceLocale;
      if (!sourceLocale) continue;
      let manifest = loaded.manifest;
      let dirty = false;
      for (const version of loaded.manifest.versions) {
        for (const page of version.pages) {
          const source = page.locales[sourceLocale];
          if (!source) continue;
          if (!updated.some((item) => item.localPath === source.localPath)) continue;
          manifest = markTranslationsStale(manifest, {
            versionId: version.id,
            pageKey: page.pageKey,
            sourceLocale,
          });
          dirty = true;
        }
      }
      if (dirty) await saveDocumentManifest(vault, manifest);
    }
    if (this.documentManifests.length > 0) await this.refreshDocuments();
  }

  async removeMissingDocumentPages(documentId: string, versionId: string): Promise<number> {
    const vault = this.documentVault();
    const loaded = await loadDocumentManifest(vault, documentId.trim());
    if (!loaded) throw new Error(`找不到文档 ${documentId}`);
    const existing = this.app.vault.getMarkdownFiles().map((file) => file.path);
    const result = removeMissingVersionPages(loaded.manifest, versionId.trim(), existing);
    if (result.removed.length === 0) {
      new Notice(`版本 ${versionId} 没有需要从清单移除的缺失页面`);
      return 0;
    }
    await saveDocumentManifest(vault, result.manifest);
    await this.refreshDocuments();
    new Notice(`已从版本 ${versionId} 清单移除 ${result.removed.length} 个缺失页面，未写入 Wiki.js`);
    return result.removed.length;
  }

  private async currentReviewHashes(notes: VersionNote[]): Promise<Record<string, string>> {
    const hashes: Record<string, string> = {};
    for (const note of notes) {
      hashes[note.localPath] = await this.hashNoteForReview(note);
    }
    return hashes;
  }

  private async hashNoteForReview(note: VersionNote): Promise<string> {
    const file = this.app.vault.getAbstractFileByPath(note.localPath);
    if (!(file instanceof TFile)) throw new Error(`找不到笔记 ${note.localPath}`);
    const markdown = await this.app.vault.read(file);
    const assetHashes = await this.hashReferencedAssetsForReview(file);
    return hashReviewContent(reviewHashInputFromMarkdown(note.localPath, markdown, {
      locale: note.locale,
      remotePath: note.remotePath,
      assetHashes,
    }));
  }

  private async hashReferencedAssetsForReview(source: TFile): Promise<Record<string, string>> {
    const hashes: Record<string, string> = {};
    const cache = this.app.metadataCache.getFileCache(source);
    const links = [...(cache?.embeds ?? []), ...(cache?.links ?? [])];
    for (const link of links) {
      const dest = this.app.metadataCache.getFirstLinkpathDest(link.link.split("#")[0], source.path);
      if (!dest || dest.extension === "md" || dest.stat.size > MAX_ASSET_BYTES) continue;
      if (hashes[dest.path]) continue;
      hashes[dest.path] = await sha256Bytes(await this.app.vault.readBinary(dest));
    }
    return hashes;
  }

    private assertConfigured(): void {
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
}
