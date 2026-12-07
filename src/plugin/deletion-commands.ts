import { WikiJsClient } from "../api/wiki-client";
import { WikiHttpError } from "../api/http-client";
import { Notice, TFile } from "obsidian";
import { buildDeletionPlanItem, executeDeletion, extractRemoteVersionCode, tombstoneKey } from "../deletion";
import type { DeletionPageProbe } from "../deletion/types";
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
  const documentId = meta.documentId || "";
  const versionCode = normalizeVersionCode(meta.versionCode) || normalizeVersionCode(meta.version) || meta.versionCode || meta.version;
  const locale = meta.locale || plugin.settings.locale || "en";
  const key = documentSyncKey(siteId, pageKey, locale, documentId, versionCode);
  let state = plugin.documentSyncStates?.[key];
  // Fallback: scan by localPath when key shape migrated.
  if (!state && plugin.documentSyncStates) {
    const needle = localPath.replace(/\\/g, "/").toLowerCase();
    const found = Object.values(plugin.documentSyncStates).find(
      (item) => item.localPath.replace(/\\/g, "/").toLowerCase() === needle && item.siteId === siteId,
    );
    if (found) state = found;
  }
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

    // P1-04: re-GET and compare identity/hash immediately before DELETE.
    let revalidate:
      | {
          remotePageId: string;
          remotePath: string;
          locale: string;
          documentId?: string;
          pageKey?: string;
          versionCode?: string | null;
          contentHash: string;
        }
      | undefined;
    try {
      const page = await client.getPage(plan.siteId, plan.remotePageId, {
        locale: plan.locale,
        path: plan.remotePath,
      });
      const snap = remoteSnapshotFromPage(page);
      const contentHash = snap ? await hashRemoteSnapshot(snap) : "";
      revalidate = {
        remotePageId: page.id,
        remotePath: page.path || plan.remotePath,
        locale: page.locale || plan.locale,
        documentId: plan.documentId,
        pageKey: plan.pageKey,
        versionCode: extractRemoteVersionCode(page.content),
        contentHash,
      };
    } catch (error) {
      if (error instanceof WikiHttpError && error.status === 404) {
        new Notice("确认前复查：远端页面已不存在");
      } else {
        new Notice(`确认前复查失败：${error instanceof Error ? error.message : String(error)}`);
        return null;
      }
    }

    const record = await executeDeletion({
      plan,
      revalidate,
      client: {
        deletePage: (sid, pid) => client.deletePage(sid, pid),
        // P1-05: only map explicit 404 to not-found; other errors stay errors.
        getPage: async (sid, pid): Promise<DeletionPageProbe> => {
          try {
            const page = await client.getPage(sid, pid);
            return { kind: "exists", id: page.id, path: page.path, locale: page.locale, content: page.content };
          } catch (error) {
            if (error instanceof WikiHttpError && error.status === 404) {
              return { kind: "not-found" };
            }
            return {
              kind: "error",
              message: error instanceof Error ? error.message : String(error),
              status: error instanceof WikiHttpError ? error.status : undefined,
            };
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
      const syncKey = documentSyncKey(
        state.siteId,
        state.pageKey,
        state.locale,
        state.documentId,
        state.versionCode,
      );
      const current = plugin.documentSyncStates[syncKey] || state;
      if (current) {
        current.publishState = "drop";
        if (record.plan.status === "deleted" || record.plan.status === "already-absent") {
          delete current.remotePageId;
        }
        current.lastError = record.lastError;
        current.lastSyncedAt = Date.now();
        current.lastDirection = "none";
        plugin.documentSyncStates[syncKey] = current;
      }
    }
    await plugin.persist();
    return record;
  });
  modal.open();
}
