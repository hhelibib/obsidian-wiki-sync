import { Notice, TFile, TFolder, type App } from "obsidian";
import { WikiJsClient } from "../api/wiki-client";
import { buildPullPlan, executePullPlan, itemKey } from "../pull/engine";
import { upsertUnifiedAfterPull, findLocalPathCollisions } from "../sync/unified-bridge";
import { hashPullLocal } from "../pull/hash";
import type { PullVault } from "../pull/vault";
import type { PullPlan, PullRequest } from "../types/pull";
import { PullPreviewModal } from "../ui/pull-preview-modal";
import type { WikiSyncHost } from "./host";

type Host = WikiSyncHost & {
  pullRecords: Record<string, import("../types/pull").PullRecord>;
  lastPullPlan: PullPlan | null;
  lastPullReport: import("../types/pull").PullReport | null;
  lastPullContents: Map<string, string> | null;
  pulling: boolean;
  activatePullView(): Promise<void>;
};

export async function openPullView(plugin: Host): Promise<void> {
  await plugin.activatePullView();
}

export async function previewPull(plugin: Host, request: PullRequest): Promise<PullPlan> {
  plugin.assertConfigured();
  if (plugin.pulling || plugin.syncing) throw new Error("已有同步或拉取任务正在进行");
  const notice = new Notice("正在扫描 Wiki.js 并生成拉取计划…", 0);
  plugin.pulling = true;
  try {
    const client = new WikiJsClient(plugin.settings.baseUrl, plugin.settings.apiToken);
    const site = await client.getSite(request.siteId.trim() || plugin.settings.siteId.trim() || "current");
    const built = await buildPullPlan({
      client,
      vault: obsPullVault(plugin.app),
      pullRecords: plugin.pullRecords,
      pushRecords: plugin.records,
      request: { ...request, siteId: site.id },
    });
    plugin.lastPullPlan = built.plan;
    plugin.lastPullContents = built.contents;
    plugin.refreshView();
    notice.hide();
    new Notice(`已生成拉取计划：${built.plan.items.length} 项${built.plan.complete ? "" : "（扫描不完整）"}`);
    return built.plan;
  } catch (error) {
    notice.hide();
    throw error;
  } finally {
    plugin.pulling = false;
  }
}

export async function runSelectedPull(plugin: Host, plan: PullPlan): Promise<void> {
  if (!plugin.lastPullContents) throw new Error("找不到拉取预览的页面源码，请重新扫描");
  await new Promise<void>((resolve, reject) => {
    new PullPreviewModal(plugin.app, plan, async (choice) => {
      try {
        await executeChosen(plugin, plan, choice);
        resolve();
      } catch (error) {
        reject(error);
      }
    }).open();
  });
}

async function executeChosen(
  plugin: Host,
  plan: PullPlan,
  choice: { selectedKeys: string[]; resolutions: Record<string, { resolution: import("../types/pull").PullResolution; confirmOverwriteLocal?: boolean }> },
): Promise<void> {
  if (plugin.pulling || plugin.syncing) throw new Error("已有同步或拉取任务正在进行");
  plugin.pulling = true;
  const notice = new Notice("正在写入本地笔记…", 0);
  try {
    const selected = new Set(choice.selectedKeys);
    const scoped = {
      ...plan,
      items: plan.items.map((item) => ({ ...item, selected: selected.has(itemKey(item)) || Boolean(choice.resolutions[itemKey(item)]) })),
    };
    // Rebuild client so execute can re-fetch remote pages and verify preview freshness.
    const client = new WikiJsClient(plugin.settings.baseUrl, plugin.settings.apiToken);
    const report = await executePullPlan({
      plan: scoped,
      contents: plugin.lastPullContents ?? new Map(),
      vault: obsPullVault(plugin.app),
      pullRecords: plugin.pullRecords,
      resolutions: choice.resolutions,
      client,
    });
    plugin.lastPullReport = report;
    const states = (plugin as any).documentSyncStates as Record<string, import("../sync/state").DocumentSyncState> | undefined;
    const baselines = (plugin as any).baselineStore;
    if (states) {
      const collisions = findLocalPathCollisions(states);
      if (collisions.length) {
        new Notice(`统一同步状态检测到重复本地映射：${collisions.slice(0, 3).join(", ")}${collisions.length > 3 ? "…" : ""}`);
      }
      for (const item of report.items) {
        if (item.action !== "created" && item.action !== "updated") continue;
        const planItem = scoped.items.find((row) => row.localPath === item.localPath);
        if (!planItem) continue;
        const content = (plugin.lastPullContents ?? new Map()).get(`${planItem.locale}::${planItem.remotePageId}`) ?? "";
        const localHash = content ? await hashPullLocal(await obsPullVault(plugin.app).read(item.localPath)) : "";
        upsertUnifiedAfterPull({
          states,
          baselines,
          siteId: planItem.siteId,
          remotePageId: planItem.remotePageId,
          remotePath: planItem.remotePath,
          locale: planItem.locale,
          localPath: item.localPath,
          localHash: localHash || (planItem.plannedLocalHash ?? ""),
          remoteHash: planItem.remoteHash ?? "",
          baseContent: content || undefined,
        });
      }
    }
    await plugin.persist();
    plugin.refreshView();
    notice.hide();
    new Notice(`拉取完成：新建 ${report.created}，更新 ${report.updated}，冲突 ${report.conflicts}，失败 ${report.failed}`);
  } catch (error) {
    notice.hide();
    throw error;
  } finally {
    plugin.pulling = false;
  }
}

export function obsPullVault(app: App): PullVault {
  return {
    async exists(path: string): Promise<boolean> {
      return Boolean(app.vault.getAbstractFileByPath(path));
    },
    async read(path: string): Promise<string> {
      const file = app.vault.getAbstractFileByPath(path);
      if (!(file instanceof TFile)) throw new Error(`找不到本地文件 ${path}`);
      return app.vault.read(file);
    },
    async write(path: string, data: string): Promise<void> {
      const existing = app.vault.getAbstractFileByPath(path);
      if (existing instanceof TFile) {
        await app.vault.modify(existing, data);
        return;
      }
      if (existing instanceof TFolder) throw new Error(`${path} 已是文件夹，不能写成笔记`);
      await ensureFolder(app, parentPath(path));
      await app.vault.create(path, data);
    },
  };
}

async function ensureFolder(app: App, folderPath: string): Promise<void> {
  if (!folderPath) return;
  const existing = app.vault.getAbstractFileByPath(folderPath);
  if (existing instanceof TFolder) return;
  if (existing) throw new Error(`${folderPath} 已存在且不是文件夹`);
  await ensureFolder(app, parentPath(folderPath));
  await app.vault.createFolder(folderPath);
}

function parentPath(path: string): string {
  const normalized = path.replace(/\\/g, "/");
  const slash = normalized.lastIndexOf("/");
  return slash === -1 ? "" : normalized.slice(0, slash);
}
