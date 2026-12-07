import { WikiJsClient } from "../api/wiki-client";
import { Notice, TFile } from "obsidian";
import { buildDeletionPlanItem, executeDeletion, extractRemoteVersionCode, tombstoneKey } from "../deletion";
import { hashRemoteSnapshot, remoteSnapshotFromPage } from "../sync/remote-hash";
import { documentSyncKey } from "../sync/state";
import { DeletionPreviewModal } from "../ui/deletion-preview-modal";
import type WikiSyncPlugin from "../main";
import { migrateLegacyFrontmatter } from "../types/identity";
import { normalizeVersionCode } from "../documents/version-code";
import { isDropRequested, readPluginPublishState } from "../documents/publish-state";

export async function openDeletionPreviewForActiveFile(plugin: WikiSyncPlugin): Promise<void> {
  const file = plugin.app.workspace.getActiveFile();
  if (!file) {
    new Notice("请先打开要回收的笔记");
    return;
  }
  await openDeletionPreviewForPath(plugin, file.path);
}

export async function openDeletionPreviewForPath(plugin: WikiSyncPlugin, localPath: string): Promise<void> {
  const file = plugin.app.vault.getAbstractFileByPath(localPath);
  if (!(file instanceof TFile)) {
    new Notice(`找不到本地文件：${localPath}`);
    return;
  }
  const cache = plugin.app.metadataCache.getFileCache(file);
  const fm = (cache?.frontmatter ?? {}) as Record<string, unknown>;
  const publish = readPluginPublishState(fm);
  if (publish.conflict) {
    new Notice(publish.message || "发布状态冲突");
    return;
  }
  if (!isDropRequested(publish.state)) {
    new Notice("当前笔记未标记 wiki.publishState/wikiPublishState 为 drop");
    return;
  }

  const siteId = plugin.settings.siteId;
  if (!siteId) {
    new Notice("请先配置 siteId");
    return;
  }

  const meta = migrateLegacyFrontmatter(fm);
  const pageKey =
    meta.pageKey ||
    `${meta.documentId || file.path}/${meta.versionCode || meta.version || "1"}/${meta.locale || plugin.settings.locale}`;
  const key = documentSyncKey(siteId, pageKey, meta.locale || plugin.settings.locale || "en");
  let state = plugin.documentSyncStates?.[key];
  const push = plugin.records[localPath];
  if (!state && push) {
    state = {
      siteId: push.siteId || siteId,
      documentId: push.identity.documentId,
      versionCode: normalizeVersionCode(push.identity.version) || push.identity.version,
      locale: push.identity.locale || plugin.settings.locale || "en",
      pageKey: push.identity.pageKey,
      localPath: push.localPath,
      remotePath: push.remotePath,
      remotePageId: push.remotePageId,
      baseHash: push.lastSyncedRemoteHash || push.lastSyncedLocalHash || "",
      localHash: push.lastSyncedLocalHash,
      remoteHash: push.observedRemoteHash || push.lastSyncedRemoteHash,
      lastSyncedAt: push.lastSyncedAt,
      lastDirection: "push",
      conflictStatus: "none",
      publishState: "drop",
    };
  }
  if (!state) {
    new Notice("没有统一同步状态或推送记录，无法安全删除未认领页面");
    return;
  }

  const client = new WikiJsClient(plugin.settings.baseUrl, plugin.settings.apiToken);
  let observedRemoteHash: string | undefined;
  let remoteVersionCode: string | null = null;
  if (state.remotePageId) {
    try {
      const page = await client.getPage(state.siteId, state.remotePageId, {
        locale: state.locale,
        path: state.remotePath,
      });
      const snap = remoteSnapshotFromPage(page);
      observedRemoteHash = snap ? await hashRemoteSnapshot(snap) : undefined;
      remoteVersionCode = extractRemoteVersionCode(page.content);
    } catch (error) {
      new Notice(`读取远端失败：${error instanceof Error ? error.message : String(error)}`);
      return;
    }
  }

  const plan = buildDeletionPlanItem({
    state: { ...state, publishState: "drop" },
    claimed: Boolean(state.remotePageId),
    observedRemoteHash,
    remoteVersionCode,
  });

  const modal = new DeletionPreviewModal(plugin.app, plan, async () => {
    if (plan.status !== "pending-confirm") return null;
    const record = await executeDeletion({
      plan,
      client: {
        deletePage: (sid, pid) => client.deletePage(sid, pid),
        getPage: async (sid, pid) => {
          try {
            return await client.getPage(sid, pid);
          } catch {
            return null;
          }
        },
      },
      operatorLabel: "local-user",
    });
    if (!plugin.deletionRecords) plugin.deletionRecords = {};
    plugin.deletionRecords[record.id] = record;
    if (record.tombstone) {
      if (!plugin.deletionTombstones) plugin.deletionTombstones = {};
      plugin.deletionTombstones[tombstoneKey(record.tombstone.siteId, record.tombstone.remotePageId)] =
        record.tombstone;
    }
    if (plugin.documentSyncStates && state) {
      const syncKey = documentSyncKey(state.siteId, state.pageKey, state.locale);
      const current = plugin.documentSyncStates[syncKey];
      if (current) {
        current.publishState = "drop";
        if (record.plan.status === "deleted" || record.plan.status === "already-absent") {
          delete current.remotePageId;
        }
        current.lastError = record.lastError;
        current.lastSyncedAt = Date.now();
        current.lastDirection = "none";
      }
    }
    await plugin.persist();
    return record;
  });
  modal.open();
}
