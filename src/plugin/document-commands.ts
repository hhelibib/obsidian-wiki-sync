import { Notice, TFile } from "obsidian";
import { parseMarkdownFrontmatter } from "../content/frontmatter";
import { sha256Bytes } from "../content/paths";
import { stripMarkdownFrontmatter } from "../content/sections";
import { MAX_ASSET_BYTES, resolveMarkdownLink, resolveWikiLink } from "../sync/links";
import {
  applyVersionCopy,
  applyVersionPublishResult,
  collectVersionFilePaths,
  createDocumentVersion as addDocumentVersion,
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
} from "../documents";
import {
  applyReviewStale,
  assertPublishLocalesMatchBatch,
  canPublishWithReview,
  completeReviewedPublish,
  createReviewBatch,
  decideReviewBatch,
  evaluateReviewFreshness,
  hashManifestRevision,
  hashReviewContent,
  latestBatchFor,
  normalizeLocaleList,
  loadReviewBatches,
  ownershipFromFrontmatter,
  resolveOwnership,
  reviewHashInputFromMarkdown,
  saveReviewBatch,
  type ReviewBatch,
} from "../collaboration";
import { VERSION_STATUSES, type SyncReport, type VersionStatus } from "../types";
import { syncFiles } from "../sync/engine";
import { resolveSyncTargets } from "../sync/resolve-targets";
import { mappingConfigForSync, recordSyncOperator, resolveOperator, runSync } from "./sync-commands";
import type { WikiSyncHost } from "./host";

export function documentVault(plugin: WikiSyncHost) {
    return documentVaultFrom(plugin.app.vault.adapter, () => plugin.app.vault.getFiles().map((file) => file.path));
  }

export async function refreshDocuments(plugin: WikiSyncHost): Promise<LoadedDocumentManifest[]> {
    plugin.documentManifests = await loadDocumentManifests(documentVault(plugin));
    await plugin.refreshReviews();
    plugin.refreshVersionView();
    return plugin.documentManifests;
  }

export async function createDocumentCollection(plugin: WikiSyncHost, input: {
    documentId: string;
    title?: string;
    sourceLocale?: string;
    locales?: string[];
  }): Promise<void> {
    const documentId = input.documentId.trim();
    if (!documentId) throw new Error("documentId 不能为空");
    const vault = documentVault(plugin);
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
    await plugin.refreshDocuments();
    new Notice(`已创建文档集 ${manifest.documentId}`);
  }

export async function createDocumentVersion(plugin: WikiSyncHost,
    documentId: string,
    input: { versionId: string; localRoot?: string; remoteRoot?: string },
  ): Promise<void> {
    const vault = documentVault(plugin);
    const loaded = await loadDocumentManifest(vault, documentId.trim());
    if (!loaded) throw new Error(`找不到文档 ${documentId}`);
    const next = addDocumentVersion(loaded.manifest, input);
    await saveDocumentManifest(vault, next);
    await plugin.refreshDocuments();
    new Notice(`已创建版本 ${input.versionId.trim()}`);
  }

export async function copyDocumentVersion(plugin: WikiSyncHost, documentId: string, sourceVersion: string, targetVersion: string): Promise<void> {
    const vault = documentVault(plugin);
    const loaded = await loadDocumentManifest(vault, documentId.trim());
    if (!loaded) throw new Error(`找不到文档 ${documentId}`);
    const source = findVersion(loaded.manifest, sourceVersion.trim());
    const allMarkdown = plugin.app.vault.getMarkdownFiles().map((file) => file.path);
    const files = [];
    for (const path of collectVersionFilePaths(source, allMarkdown)) {
      const file = plugin.app.vault.getAbstractFileByPath(path);
      if (!(file instanceof TFile)) continue;
      files.push({ localPath: path, markdown: await plugin.app.vault.read(file) });
    }
    if (files.length === 0) throw new Error(`版本 ${sourceVersion} 下没有可复制的笔记`);
    const plan = planVersionCopy(loaded.manifest, {
      sourceVersion: sourceVersion.trim(),
      targetVersion: targetVersion.trim(),
      files,
    });
    await applyVersionCopy(vault, plan);
    await plugin.refreshDocuments();
    new Notice(`已复制 ${sourceVersion} 到 ${targetVersion}，共 ${plan.files.length} 篇，未改动源版本文件`);
  }

export async function changeVersionStatus(plugin: WikiSyncHost, documentId: string, versionId: string, status: string): Promise<void> {
    const nextStatus = status.trim() as VersionStatus;
    if (!(VERSION_STATUSES as readonly string[]).includes(nextStatus)) {
      throw new Error("状态只能是 draft、active、maintenance、deprecated 或 archived");
    }
    const vault = documentVault(plugin);
    const loaded = await loadDocumentManifest(vault, documentId.trim());
    if (!loaded) throw new Error(`找不到文档 ${documentId}`);
    const next = transitionVersionStatus(loaded.manifest, versionId.trim(), nextStatus);
    await saveDocumentManifest(vault, next);
    await plugin.refreshDocuments();
    new Notice(`版本 ${versionId} 已改为 ${nextStatus}。归档不会删除历史内容。`);
  }

export async function publishDocumentVersion(plugin: WikiSyncHost,
    documentId: string,
    versionId: string,
    options?: { locales?: string[]; setAsDefault?: boolean },
  ): Promise<void> {
    plugin.assertConfigured();
    if (plugin.syncing) {
      new Notice("同步正在进行");
      return;
    }
    const vault = documentVault(plugin);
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
      const file = plugin.app.vault.getAbstractFileByPath(note.localPath);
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
      plugin.lastVersionOutcome = outcome;
      await plugin.refreshDocuments();
      plugin.refreshView();
      const missingText = integrity.missingFiles.join("、");
      throw new Error(
        `版本清单中有 ${integrity.missing} 个页面在库中缺失${missingText ? `：${missingText}` : ""}。已阻止发布，默认版本未切换。`,
      );
    }

    const publishLocales = options?.locales && options.locales.length > 0 ? normalizeLocaleList(options.locales) : undefined;
    let batch = latestBatchFor(plugin.reviewBatches, documentId.trim(), versionId.trim(), publishLocales);
    if (plugin.settings.requireReviewBeforeVersionPublish && batch) {
      assertPublishLocalesMatchBatch(batch, publishLocales ?? batch.locales);
      const currentHashes = await currentReviewHashes(plugin, notes);
      const revision = await hashManifestRevision(loaded.manifest, versionId.trim(), batch.locales ?? publishLocales);
      const freshness = evaluateReviewFreshness({ batch, currentHashes, manifestRevision: revision });
      if (!freshness.fresh) {
        batch = applyReviewStale(batch, freshness);
        await saveReviewBatch(vault, batch);
        await plugin.refreshReviews();
        const changed = freshness.staleItems.join("、");
        throw new Error(`${freshness.staleReason ?? "审核内容已过期，需重新提交审核"}${changed ? `：${changed}` : ""}`);
      }
    }
    const reviewGate = canPublishWithReview({
      requireReview: plugin.settings.requireReviewBeforeVersionPublish,
      batch,
    });
    if (!reviewGate.allowed) {
      const staleHint = reviewGate.reason === "batch-stale" || reviewGate.reason === "batch-missing-hash"
        ? "审核通过后内容已变化或缺少哈希锁定，请重新提交审核后再发布。"
        : "该版本尚未审核通过，不能发布。可先在版本管理里提交并批准审核。普通笔记同步不要求审核，也不要求走 Git。";
      throw new Error(staleHint);
    }

    plugin.syncing = true;
    const notice = new Notice(`正在发布 ${documentId} ${versionId}…`, 0);
    try {
      const mapping = await mappingConfigForSync(plugin);
      const pathHints: Record<string, string> = {};
      for (const note of notes) {
        if (note.remotePath) pathHints[note.localPath] = note.remotePath;
      }
      const approvedHashes = batch && (batch.status === "approved" || batch.status === "published")
        ? Object.fromEntries(batch.items.map((item) => [item.localPath, item.approvedHash ?? item.submittedHash ?? ""]).filter((entry) => entry[1]))
        : undefined;
      const report = await syncFiles(plugin.app, plugin.settings, {
        records: plugin.records,
        assets: plugin.assets,
        documentSyncStates: (plugin as any).documentSyncStates,
        baselineStore: (plugin as any).baselineStore,
        v2BaseStore: (plugin as any).v2BaseStore,
        persist: () => plugin.persist(),
      }, files, {
        mappingConfig: mapping.config,
        pathHints,
        failFast: true,
        publishSnapshot: approvedHashes
          ? {
              hashes: approvedHashes,
              rehash: async (localPath: string) => {
                const note = notes.find((item) => item.localPath === localPath);
                if (!note) throw new Error(`发布快照中找不到 ${localPath}`);
                return hashNoteForReview(plugin, note);
              },
            }
          : undefined,
      });
      plugin.lastReport = await recordSyncOperator(plugin, report);
      await plugin.persist();
      const outcome = applyVersionPublishResult(loaded.manifest, {
        versionId: versionId.trim(),
        notes,
        report,
        setAsDefault: options?.setAsDefault,
        sourceLocale: loaded.manifest.sourceLocale,
      });
      await saveDocumentManifest(vault, outcome.manifest);
      plugin.lastVersionOutcome = outcome;
      const publishedBatch = latestBatchFor(plugin.reviewBatches, documentId.trim(), versionId.trim(), publishLocales ?? batch?.locales);
      if (publishedBatch && (publishedBatch.status === "approved" || publishedBatch.status === "published")) {
        const completed = completeReviewedPublish(publishedBatch, outcome.success);
        await saveReviewBatch(vault, completed);
        await plugin.refreshReviews();
      }
      await plugin.refreshDocuments();
      notice.hide();
      new Notice(
        outcome.success
          ? `版本 ${versionId} 发布成功${outcome.defaultVersionSwitched ? `，默认版本已切换为 ${outcome.defaultVersion}` : ""}`
          : `版本 ${versionId} 发布未完全成功，默认版本仍为 ${outcome.defaultVersion ?? "未设置"}`,
      );
      plugin.refreshView();
    } catch (error) {
      notice.hide();
      throw error;
    } finally {
      plugin.syncing = false;
    }
  }

export async function refreshReviews(plugin: WikiSyncHost): Promise<ReviewBatch[]> {
    plugin.reviewBatches = await loadReviewBatches(documentVault(plugin));
    plugin.refreshVersionView();
    return plugin.reviewBatches;
  }

export async function submitVersionReview(plugin: WikiSyncHost, documentId: string, versionId: string, options?: { locales?: string[] }): Promise<ReviewBatch> {
    await plugin.refreshDocuments();
    await plugin.refreshReviews();
    const loaded = plugin.documentManifests.find((item) => item.manifest.documentId === documentId.trim());
    if (!loaded) throw new Error(`找不到文档 ${documentId}`);
    const notes = notesForVersionPublish(loaded.manifest, versionId.trim(), options?.locales);
    if (notes.length === 0) throw new Error(`版本 ${versionId} 没有可审核的笔记`);
    const existing = notes
      .map((note) => note.localPath)
      .filter((path) => {
        const file = plugin.app.vault.getAbstractFileByPath(path);
        return file instanceof TFile && file.extension === "md";
      });
    const integrity = inspectVersionNotes(notes, existing);
    if (integrity.missing > 0) {
      throw new Error(`提交审核前有 ${integrity.missing} 个清单页面在库中缺失：${integrity.missingFiles.join("、")}`);
    }
    const hashes = await currentReviewHashes(plugin, notes);
    const items = [];
    for (const note of notes) {
      const file = plugin.app.vault.getAbstractFileByPath(note.localPath);
      const frontmatter = file instanceof TFile
        ? (plugin.app.metadataCache.getFileCache(file)?.frontmatter ?? parseMarkdownFrontmatter(await plugin.app.vault.read(file)))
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
      locales: normalizeLocaleList(options?.locales ?? notes.map((note) => note.locale)),
      items,
      requestedBy: await resolveOperator(plugin),
      manifestRevision: await hashManifestRevision(loaded.manifest, versionId.trim(), options?.locales),
    });
    await saveReviewBatch(documentVault(plugin), batch);
    await plugin.refreshReviews();
    new Notice(`已提交 ${documentId} ${versionId} 审核，共 ${items.length} 篇`);
    return batch;
  }

export async function decideVersionReview(plugin: WikiSyncHost, batchId: string, decision: "approved" | "rejected", comment?: string): Promise<ReviewBatch> {
    await plugin.refreshReviews();
    const current = plugin.reviewBatches.find((batch) => batch.id === batchId);
    if (!current) throw new Error(`找不到审核批次 ${batchId}`);
    const reviewer = await resolveOperator(plugin);
    if (!reviewer) throw new Error("无法确认审核人。请先用个人访问令牌测试连接。");
    const next = decideReviewBatch(current, decision, reviewer, comment);
    await saveReviewBatch(documentVault(plugin), next);
    await plugin.refreshReviews();
    new Notice(decision === "approved" ? `已批准 ${batchId}，可以发布` : `已驳回 ${batchId}`);
    return next;
  }


export async function removeMissingDocumentPages(plugin: WikiSyncHost, documentId: string, versionId: string): Promise<number> {
    const vault = documentVault(plugin);
    const loaded = await loadDocumentManifest(vault, documentId.trim());
    if (!loaded) throw new Error(`找不到文档 ${documentId}`);
    const existing = plugin.app.vault.getMarkdownFiles().map((file) => file.path);
    const result = removeMissingVersionPages(loaded.manifest, versionId.trim(), existing);
    if (result.removed.length === 0) {
      new Notice(`版本 ${versionId} 没有需要从清单移除的缺失页面`);
      return 0;
    }
    await saveDocumentManifest(vault, result.manifest);
    await plugin.refreshDocuments();
    new Notice(`已从版本 ${versionId} 清单移除 ${result.removed.length} 个缺失页面，未写入 Wiki.js`);
    return result.removed.length;
  }

export async function currentReviewHashes(plugin: WikiSyncHost, notes: VersionNote[]): Promise<Record<string, string>> {
    const hashes: Record<string, string> = {};
    for (const note of notes) {
      hashes[note.localPath] = await hashNoteForReview(plugin, note);
    }
    return hashes;
  }

export async function hashNoteForReview(plugin: WikiSyncHost, note: VersionNote): Promise<string> {
    const file = plugin.app.vault.getAbstractFileByPath(note.localPath);
    if (!(file instanceof TFile)) throw new Error(`找不到笔记 ${note.localPath}`);
    const markdown = await plugin.app.vault.read(file);
    const assetHashes = await hashReferencedAssetsForReview(plugin, file);
    return hashReviewContent(reviewHashInputFromMarkdown(note.localPath, markdown, {
      locale: note.locale,
      remotePath: note.remotePath,
      assetHashes,
    }));
  }

export async function hashReferencedAssetsForReview(plugin: WikiSyncHost, source: TFile): Promise<Record<string, string>> {
    const hashes: Record<string, string> = {};
    const cache = plugin.app.metadataCache.getFileCache(source);
    const links = [...(cache?.embeds ?? []), ...(cache?.links ?? [])];
    for (const link of links) {
      const dest = plugin.app.metadataCache.getFirstLinkpathDest(link.link.split("#")[0], source.path);
      if (!dest || dest.extension === "md" || dest.stat.size > MAX_ASSET_BYTES) continue;
      if (hashes[dest.path]) continue;
      hashes[dest.path] = await sha256Bytes(await plugin.app.vault.readBinary(dest));
    }
    return hashes;
  }
