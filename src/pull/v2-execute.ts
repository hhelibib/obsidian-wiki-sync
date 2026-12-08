import type { PullItemResult, PullReport } from "../types/pull";
import { executePullPlan, type ExecutePullPlanInput } from "./engine";
import {
  shouldUseLiveOrchestrator,
  pullOneViaOrchestrator,
  loadLivePathMapper,
  type LiveV2Host,
} from "../sync/live-v2-sync";
import { buildPullReport } from "./report";
import type { WikiSyncSettings } from "../types";

function itemKey(item: { locale: string; remotePageId: string }): string {
  return `${item.locale}::${item.remotePageId}`;
}

/**
 * Prefer SyncOrchestrator Pull for create/update when syncCoreMode === v2.
 */
export async function executePullPlanPreferV2(
  input: ExecutePullPlanInput & {
    settings: WikiSyncSettings;
    host: LiveV2Host;
  },
): Promise<PullReport> {
  if (!shouldUseLiveOrchestrator(input.settings) || !input.host.v2BaseStore) {
    return executePullPlan(input);
  }

  const mapperLoad = await loadLivePathMapper(input.host.app, input.settings);
  if ("error" in mapperLoad) {
    return executePullPlan(input);
  }

  const startedAt = Date.now();
  const chosen = input.plan.items.filter(
    (item) => item.selected || Boolean(input.resolutions?.[itemKey(item)]),
  );
  const results: PullItemResult[] = [];

  for (const item of chosen) {
    if (input.signal?.aborted) break;
    const resolution = input.resolutions?.[itemKey(item)]?.resolution;
    const needsWrite =
      item.action === "create-local" ||
      item.action === "update-local" ||
      ((item.action === "conflict" || item.action === "adopt-conflict") &&
        (resolution === "overwrite-local" || resolution === "save-remote-copy"));

    if (!needsWrite) {
      const legacy = await executePullPlan({
        ...input,
        plan: { ...input.plan, items: input.plan.items.map((it) => ({ ...it, selected: it === item })) },
      });
      results.push(...legacy.items);
      continue;
    }

    let source = input.contents.get(itemKey(item)) ?? "";
    if (!source && input.client) {
      try {
        const page = await input.client.getPage(item.siteId, item.remotePageId, {
          locale: item.locale,
          path: item.remotePath,
        });
        source = page.content ?? "";
      } catch (error) {
        results.push({
          localPath: item.localPath,
          remotePath: item.remotePath,
          action: "error",
          message: error instanceof Error ? error.message : String(error),
        });
        continue;
      }
    }
    if (!source) {
      results.push({
        localPath: item.localPath,
        remotePath: item.remotePath,
        action: "error",
        message: "找不到远端正文",
      });
      continue;
    }

    const pulled = await pullOneViaOrchestrator({
      host: input.host,
      mapper: mapperLoad.mapper,
      siteId: item.siteId,
      remotePath: item.remotePath,
      remoteContent: source,
      title: item.remotePath.split("/").filter(Boolean).pop(),
      locale: item.locale,
      pageId: item.remotePageId,
    });

    results.push({
      localPath: pulled.localPath || item.localPath,
      remotePath: item.remotePath,
      action: pulled.ok ? (item.action === "create-local" ? "created" : "updated") : "error",
      message: pulled.message,
      code: pulled.ok ? undefined : pulled.result.code,
    });
  }

  return buildPullReport(startedAt, !input.plan.complete || Boolean(input.signal?.aborted), results);
}
