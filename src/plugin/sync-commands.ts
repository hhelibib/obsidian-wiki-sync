import { MarkdownView, Notice, TFile } from "obsidian";
import { WikiJsClient } from "../api/wiki-client";
import type { ConversionPreviewResult } from "../content/convert-preview";
import { parseMarkdownFrontmatter } from "../content/frontmatter";
import { transformMarkdown } from "../content/markdown";
import { stripMarkdownFrontmatter } from "../content/sections";
import { MAX_ASSET_BYTES, type LinkContext, resolveMarkdownLink, resolveWikiLink } from "../sync/links";
import { applyMappingDefaults, loadVaultMappingConfig } from "../mapping/vault";
import { buildMappingPreview as computeVaultMappingPreview, type PreviewNoteInput, type VaultMappingPreview } from "../mapping/preview";
import { applyClaimDecision, buildSyncedRecordAfterOverwrite, claimOverwriteMarkdown } from "../sync/claim";
import { inspectClaimTarget, syncFiles } from "../sync/engine";
import { resolveSyncTargets } from "../sync/resolve-targets";
import { ClaimModal } from "../ui/claim-modal";
import { appendSyncHistory, attachOperatorToReport, historyEntriesFromReport, resolveVerifiedOperator, type SyncOperator } from "../collaboration";
import type { SyncReport, WikiMappingConfig } from "../types";
import { documentVaultFrom, markTranslationsStale, saveDocumentManifest } from "../documents";
import type { WikiSyncHost } from "./host";

export async function syncAll(plugin: WikiSyncHost): Promise<void> {
    await runSync(plugin, plugin.app.vault.getMarkdownFiles());
  }

export async function syncActive(plugin: WikiSyncHost): Promise<void> {
    const file = plugin.app.workspace.getActiveFile();
    if (!file || file.extension !== "md") {
      new Notice("请先打开一篇 Markdown 笔记");
      return;
    }
    await runSync(plugin, [file]);
  }

export async function previewConversion(plugin: WikiSyncHost): Promise<void> {
    const notice = new Notice("正在预览 Markdown 转换…", 0);
    try {
      plugin.lastConversionPreview = await buildConversionPreview(plugin);
      notice.hide();
      const items = plugin.lastConversionPreview.items;
      const blocked = items.filter((item) => item.errors.length).length;
      const warn = items.reduce((sum, item) => sum + item.warnings.length, 0);
      new Notice(
        blocked
          ? `已预览 ${items.length} 篇笔记，其中 ${blocked} 篇存在会阻止发布的附件问题。`
          : warn
            ? `已预览 ${items.length} 篇笔记，共 ${warn} 条提示。`
            : `已预览 ${items.length} 篇笔记的转换结果。`,
      );
      await plugin.activateView();
      plugin.refreshView();
    } catch (error) {
      notice.hide();
      new Notice(error instanceof Error ? error.message : String(error));
    }
  }

export async function buildConversionPreview(plugin: WikiSyncHost): Promise<ConversionPreviewResult> {
    const files = plugin.app.vault.getMarkdownFiles();
    const ctx: LinkContext = {
      app: plugin.app,
      settings: plugin.settings,
      store: { assets: plugin.assets, persist: () => plugin.persist() },
      siteId: plugin.settings.siteId,
      locale: plugin.settings.locale || "zh",
      allowUpload: false,
    };
    const items = [];
    for (const file of files) {
      const source = await plugin.app.vault.read(file);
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

export async function previewMappings(plugin: WikiSyncHost): Promise<void> {
    const notice = new Notice("正在计算映射预览…", 0);
    try {
      const preview = await buildMappingPreview(plugin);
      plugin.lastMappingPreview = preview;
      notice.hide();
      const conflictCount = preview.conflicts.length;
      new Notice(
        conflictCount
          ? `映射预览：${preview.items.length} 篇可发布，${conflictCount} 组路径冲突`
          : `映射预览：${preview.items.length} 篇可发布`,
      );
      await plugin.activateView();
      plugin.refreshView();
    } catch (error) {
      notice.hide();
      new Notice(error instanceof Error ? error.message : String(error));
    }
  }

export async function mappingConfigForSync(plugin: WikiSyncHost): Promise<{ config: WikiMappingConfig; error?: string }> {
    const loaded = await loadVaultMappingConfig(plugin.app.vault.adapter);
    return {
      config: applyMappingDefaults(loaded.config, {
        siteId: plugin.settings.siteId,
        locale: plugin.settings.locale,
      }),
      error: loaded.error,
    };
  }

export async function buildMappingPreview(plugin: WikiSyncHost): Promise<VaultMappingPreview> {
    const loaded = await loadVaultMappingConfig(plugin.app.vault.adapter);
    const config = applyMappingDefaults(loaded.config, {
      siteId: plugin.settings.siteId,
      locale: plugin.settings.locale,
    });
    const notes: PreviewNoteInput[] = [];
    for (const file of plugin.app.vault.getMarkdownFiles()) {
      const cached = plugin.app.metadataCache.getFileCache(file)?.frontmatter;
      const frontmatter = cached ?? parseMarkdownFrontmatter(await plugin.app.vault.read(file));
      notes.push({ localPath: file.path, frontmatter });
    }
    const preview = computeVaultMappingPreview(notes, config);
    return {
      ...preview,
      config,
      configPath: loaded.path,
      configFound: loaded.found,
      configError: loaded.error,
    };
  }

export async function runSync(plugin: WikiSyncHost, files: TFile[]): Promise<void> {
    if (plugin.syncing) {
      new Notice("同步正在进行");
      return;
    }
    try {
      plugin.assertConfigured();
    } catch (error) {
      new Notice(error instanceof Error ? error.message : String(error));
      return;
    }

    plugin.syncing = true;
    const notice = new Notice("正在同步到 Wiki.js…", 0);
    try {
      const mapping = await mappingConfigForSync(plugin);
      if (mapping.error) {
        new Notice(`映射配置无法使用：${mapping.error}。将只同步写了显式路径的笔记。`);
      }
      plugin.lastReport = await syncFiles(plugin.app, plugin.settings, {
        records: plugin.records,
        assets: plugin.assets,
        documentSyncStates: (plugin as any).documentSyncStates,
        baselineStore: (plugin as any).baselineStore,
        v2BaseStore: (plugin as any).v2BaseStore,
        persist: () => plugin.persist(),
      }, files, { mappingConfig: mapping.config });
      plugin.lastReport = await recordSyncOperator(plugin, plugin.lastReport);
      await plugin.persist();
      const report = plugin.lastReport;
      await touchTranslationsFromReport(plugin, report);
      notice.hide();
      new Notice(`同步完成：新建 ${report.created}，更新 ${report.updated}，冲突 ${report.conflicts}，远端已改 ${report.remoteChanged}，未覆盖 ${report.adopted}，失败 ${report.failed}`);
      plugin.refreshView();
    } catch (error) {
      notice.hide();
      new Notice(error instanceof Error ? error.message : String(error));
    } finally {
      plugin.syncing = false;
    }
  }

export async function resolveOperator(plugin: WikiSyncHost): Promise<SyncOperator | undefined> {
    const resolution = await resolveCurrentOperator(plugin);
    return resolution.operatorVerified ? resolution.operator : undefined;
  }

export async function resolveCurrentOperator(plugin: WikiSyncHost) {
    const client = new WikiJsClient(plugin.settings.baseUrl, plugin.settings.apiToken);
    const resolution = await resolveVerifiedOperator(() => client.whoamiProfile());
    if (resolution.operatorVerified && resolution.operator) {
      plugin.lastOperator = resolution.operator;
    }
    return resolution;
  }

export async function recordSyncOperator(plugin: WikiSyncHost, report: SyncReport): Promise<SyncReport> {
    const resolution = await resolveCurrentOperator(plugin);
    const next = attachOperatorToReport(report, resolution);
    plugin.syncHistory = appendSyncHistory(plugin.syncHistory, historyEntriesFromReport(next));
    return next;
  }

export async function claimActiveNote(plugin: WikiSyncHost): Promise<void> {
    try {
      plugin.assertConfigured();
    } catch (error) {
      new Notice(error instanceof Error ? error.message : String(error));
      return;
    }
    const file = plugin.app.workspace.getActiveFile();
    if (!file || file.extension !== "md") {
      new Notice("请先打开一篇 Markdown 笔记");
      return;
    }
    const notice = new Notice("正在读取远端页面…", 0);
    try {
      const mapping = await mappingConfigForSync(plugin);
      const frontmatter = plugin.app.metadataCache.getFileCache(file)?.frontmatter ?? parseMarkdownFrontmatter(await plugin.app.vault.read(file));
      const resolved = resolveSyncTargets([{ localPath: file.path, frontmatter }], mapping.config);
      const target = resolved.targets[0];
      if (!target) {
        const blocked = resolved.blocked[0];
        throw new Error(blocked?.message ?? "当前笔记没有可认领的映射目标。请先写 wikiPath / wiki.path，或把它放到已配置的目录映射中。");
      }
      const client = new WikiJsClient(plugin.settings.baseUrl, plugin.settings.apiToken);
      const site = await client.getSite(target.siteId.trim() || "current");
      const proposal = await inspectClaimTarget(plugin.app, plugin.settings, {
        records: plugin.records,
        assets: plugin.assets,
        documentSyncStates: (plugin as any).documentSyncStates,
        baselineStore: (plugin as any).baselineStore,
        v2BaseStore: (plugin as any).v2BaseStore,
        persist: () => plugin.persist(),
      }, file, target, client, site);
      const current = await resolveCurrentOperator(plugin);
      notice.hide();
      const unsavedLocalChanges = hasUnsavedChanges(plugin.app, file);
      new ClaimModal(plugin.app, {
        proposal,
        currentOperator: current.operatorVerified ? current.operator : undefined,
        lastIdentifiedOperator: plugin.lastOperator ?? undefined,
        unsavedLocalChanges,
      }, async (choice, flags) => {
        const decision = applyClaimDecision({
          proposal,
          choice,
          confirmOverwriteRemote: flags.confirmOverwriteRemote,
          confirmOverwriteLocal: flags.confirmOverwriteLocal,
          unsavedLocalChanges,
        });
        if (decision.choice === "defer") {
          new Notice(decision.message);
          return;
        }
        if (decision.choice === "record-state-only") {
          plugin.records[proposal.localPath] = decision.record;
          await plugin.persist();
          new Notice(decision.message);
          plugin.refreshView();
          return;
        }
        if (decision.choice === "overwrite-local-from-remote") {
          if (proposal.remoteContent == null) throw new Error("无法读取远端正文，不能覆盖本地");
          const markdown = claimOverwriteMarkdown({
            remoteContent: proposal.remoteContent,
            localMarkdown: await plugin.app.vault.read(file),
            remotePath: proposal.remotePath,
            locale: proposal.locale,
            remotePageId: proposal.remotePageId,
            siteId: proposal.siteId,
            title: proposal.remoteTitle,
          });
          await plugin.app.vault.modify(file, markdown);
          const after = await inspectClaimTarget(plugin.app, plugin.settings, {
            records: plugin.records,
            assets: plugin.assets,
            persist: () => plugin.persist(),
          }, file, target, client, site);
          if (!after.remotePageId || !after.remoteHash) {
            throw new Error("已写入本地，但无法计算远端哈希，未把记录标为已同步");
          }
          plugin.records[proposal.localPath] = buildSyncedRecordAfterOverwrite({
            proposal: after,
            localHash: after.localHash,
            remoteHash: after.remoteHash,
          });
          await plugin.persist();
          new Notice(decision.message);
          plugin.refreshView();
          return;
        }
        plugin.lastReport = await syncFiles(plugin.app, plugin.settings, {
          records: plugin.records,
          assets: plugin.assets,
          documentSyncStates: (plugin as any).documentSyncStates,
        baselineStore: (plugin as any).baselineStore,
        v2BaseStore: (plugin as any).v2BaseStore,
        persist: () => plugin.persist(),
        }, [file], {
          mappingConfig: mapping.config,
          claimWrites: {
            [file.path]: { confirm: true, plannedRemoteHash: proposal.remoteHash },
          },
        });
        plugin.lastReport = await recordSyncOperator(plugin, plugin.lastReport);
        await plugin.persist();
        new Notice(plugin.lastReport.items[0]?.message ?? decision.message);
        plugin.refreshView();
      }).open();
    } catch (error) {
      notice.hide();
      new Notice(error instanceof Error ? error.message : String(error));
    }
  }

export async function touchTranslationsFromReport(plugin: WikiSyncHost, report: SyncReport): Promise<void> {
    const updated = report.items.filter((item) => item.action === "created" || item.action === "updated");
    if (updated.length === 0) return;
    await plugin.refreshDocuments();
    const vault = documentVaultFrom(plugin.app.vault.adapter, () => plugin.app.vault.getFiles().map((file) => file.path));
    for (const loaded of plugin.documentManifests) {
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
    if (plugin.documentManifests.length > 0) await plugin.refreshDocuments();
  }

function hasUnsavedChanges(app: import("obsidian").App, file: TFile): boolean {
  const leaves = app.workspace.getLeavesOfType("markdown");
  for (const leaf of leaves) {
    const view = leaf.view;
    if (!(view instanceof MarkdownView) || view.file?.path !== file.path) continue;
    const buffer = view.editor?.getValue();
    if (typeof buffer !== "string") continue;
    const saved = (view as MarkdownView & { data?: string }).data;
    if (typeof saved === "string") return buffer !== saved;
  }
  return false;
}
