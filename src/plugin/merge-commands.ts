import { Notice, TFile } from "obsidian";
import { WikiJsClient } from "../api/wiki-client";
import { applyConfirmedMerge } from "../merge/apply-merge";
import { buildMergeSession } from "../merge/session";
import { findUnifiedByLocalPath } from "../sync/unified-bridge";
import { MergeConflictModal } from "../ui/merge-conflict-modal";
import type { WikiSyncHost } from "./host";
import type { MemoryBaselineStore } from "../sync/baseline";
import type { DocumentSyncState } from "../sync/state";

type MergeHost = WikiSyncHost & {
  documentSyncStates: Record<string, DocumentSyncState>;
  baselineStore: MemoryBaselineStore;
};

export async function openMergeForPath(plugin: MergeHost, localPath: string): Promise<void> {
  plugin.assertConfigured();
  const state = findUnifiedByLocalPath(plugin.documentSyncStates, localPath);
  if (!state) {
    new Notice("找不到该文件的统一同步状态，请先完成一次成功推送或拉取以建立基线。");
    return;
  }
  if (!state.baseSnapshotId || !state.baseHash) {
    new Notice("没有共同 Base 快照，不能打开三方合并。请先认领远端或完成一次成功同步。");
    return;
  }
  const file = plugin.app.vault.getAbstractFileByPath(localPath);
  if (!(file instanceof TFile)) {
    new Notice(`找不到本地文件：${localPath}`);
    return;
  }
  const client = new WikiJsClient(plugin.settings.baseUrl, plugin.settings.apiToken);
  const notice = new Notice("正在准备三方合并…", 0);
  try {
    const session = await buildMergeSession({
      state,
      baselines: plugin.baselineStore,
      readLocal: () => plugin.app.vault.read(file),
      fetchRemote: async () => {
        if (!state.remotePageId) throw new Error("缺少 remotePageId");
        const page = await client.getPage(state.siteId, state.remotePageId, {
          locale: state.locale,
          path: state.remotePath,
        });
        if (typeof page.content !== "string") throw new Error("远端页面没有 content");
        return { id: String(page.id), path: String(page.path || state.remotePath), content: page.content, title: page.title };
      },
    });
    notice.hide();
    if (state.baseSnapshotId) plugin.baselineStore.freeze(state.baseSnapshotId);
    state.conflictStatus = "needs-merge";
    await plugin.persist();

    new MergeConflictModal(plugin.app, session, async (choice) => {
      const working = new Notice("正在校验并写回合并结果…", 0);
      try {
        const result = await applyConfirmedMerge({
          session,
          finalMarkdown: choice.finalMarkdown,
          states: plugin.documentSyncStates,
          baselines: plugin.baselineStore,
          client,
          readLocal: () => plugin.app.vault.read(file),
          writeLocal: async (markdown) => {
            await plugin.app.vault.modify(file, markdown);
          },
          fetchRemote: async () => {
            const page = await client.getPage(session.siteId, session.remotePageId, {
              locale: session.locale,
              path: session.remotePath,
            });
            if (typeof page.content !== "string") throw new Error("远端页面没有 content");
            return { id: String(page.id), path: String(page.path || session.remotePath), content: page.content };
          },
          publishState: plugin.settings.publishState === "draft" ? "draft" : "published",
        });
        const pageRecord = plugin.records[localPath];
        if (pageRecord) {
          pageRecord.lastSyncedLocalHash = result.localHash;
          pageRecord.lastSyncedRemoteHash = result.remoteHash;
          pageRecord.status = "synced";
          pageRecord.lastSyncedAt = Date.now();
          delete pageRecord.lastError;
          delete pageRecord.observedRemoteHash;
        }
        for (const pull of Object.values(plugin.pullRecords)) {
          if (pull.localPath.replace(/\\/g, "/").toLowerCase() !== localPath.replace(/\\/g, "/").toLowerCase()) continue;
          pull.lastPulledLocalHash = result.localHash;
          pull.lastPulledRemoteHash = result.remoteHash;
          pull.status = "pulled";
          pull.lastPulledAt = Date.now();
          delete pull.lastError;
          delete pull.observedRemoteHash;
        }
        await plugin.persist();
        plugin.refreshDocumentCenterView();
        plugin.refreshView();
        working.hide();
        new Notice("合并已写回本地与远端，统一基线已更新。");
      } catch (error) {
        working.hide();
        throw error;
      }
    }).open();
  } catch (error) {
    notice.hide();
    new Notice(error instanceof Error ? error.message : String(error));
  }
}
