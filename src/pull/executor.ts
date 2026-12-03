import type { PullItemResult, PullPlanItem, PullRecord, PullResolution } from "../types/pull";
import { hashPullLocal } from "./hash";
import { mergePulledMarkdown, PullFrontmatterError } from "./markdown";
import { findPullRecord, pendingPullRecord, pulledRecord, upsertPullRecord } from "./records";
import { remoteCopyPath, uniquePath, type PullVault } from "./vault";

export interface ExecutePullItemInput {
  item: PullPlanItem;
  remoteContent: string;
  vault: PullVault;
  records: Record<string, PullRecord>;
  resolution?: PullResolution;
  confirmOverwriteLocal?: boolean;
  at?: Date;
}

export async function executePullItem(input: ExecutePullItemInput): Promise<PullItemResult> {
  const { item, vault, records } = input;
  const previous = findPullRecord(records, {
    siteId: item.siteId,
    remotePageId: item.remotePageId,
    locale: item.locale,
    localPath: item.localPath,
  });

  if (item.action === "skip" || item.action === "unknown") {
    return { localPath: item.localPath, remotePath: item.remotePath, action: "skipped", message: item.reason };
  }
  if (item.action === "keep-local") {
    upsertPullRecord(records, pendingPullRecord({
      previous,
      siteId: item.siteId,
      remotePageId: item.remotePageId,
      remotePath: item.remotePath,
      locale: item.locale,
      localPath: item.localPath,
      status: "local-changed",
      observedRemoteHash: item.remoteHash,
      message: "本地有未推送修改，未用远端覆盖",
    }));
    return { localPath: item.localPath, remotePath: item.remotePath, action: "kept", message: "已保留本地修改，未覆盖" };
  }
  if (item.action === "remote-missing") {
    upsertPullRecord(records, pendingPullRecord({
      previous,
      siteId: item.siteId,
      remotePageId: item.remotePageId,
      remotePath: item.remotePath,
      locale: item.locale,
      localPath: item.localPath,
      status: "remote-missing",
      message: "完整扫描中未找到该远端页面，未删除本地文件",
    }));
    return { localPath: item.localPath, remotePath: item.remotePath, action: "remote-missing", message: "远端页面缺失，本地文件已保留" };
  }
  if (item.action === "error") {
    return { localPath: item.localPath, remotePath: item.remotePath, action: "error", message: reasonMessage(item.reason) };
  }

  const resolution = input.resolution ?? defaultResolution(item.action);
  if (item.action === "conflict" || item.action === "adopt-conflict") {
    if (resolution === "defer" || resolution === "keep-local") {
      upsertPullRecord(records, pendingPullRecord({
        previous,
        siteId: item.siteId,
        remotePageId: item.remotePageId,
        remotePath: item.remotePath,
        locale: item.locale,
        localPath: item.localPath,
        status: "conflict",
        observedRemoteHash: item.remoteHash,
        message: "冲突尚未处理",
      }));
      return { localPath: item.localPath, remotePath: item.remotePath, action: resolution === "keep-local" ? "kept" : "conflict", message: resolution === "keep-local" ? "已保留本地" : "已暂不处理，保持冲突" };
    }
    if (resolution === "save-remote-copy") {
      return writeRemoteCopy(input, previous);
    }
    if (resolution === "overwrite-local") {
      if (!input.confirmOverwriteLocal) {
        return { localPath: item.localPath, remotePath: item.remotePath, action: "error", message: "用远端覆盖本地需要二次确认" };
      }
      return writeLocal(input, previous, "updated");
    }
  }

  if (item.action === "create-local" || item.action === "update-local") {
    const existed = await vault.exists(item.localPath);
    return writeLocal(input, previous, existed ? "updated" : "created");
  }

  return { localPath: item.localPath, remotePath: item.remotePath, action: "skipped", message: item.reason };
}

async function writeLocal(input: ExecutePullItemInput, previous: PullRecord | undefined, action: "created" | "updated"): Promise<PullItemResult> {
  const { item, vault, records } = input;
  try {
    const existing = (await vault.exists(item.localPath)) ? await vault.read(item.localPath) : undefined;
    const merged = mergePulledMarkdown({
      remoteContent: input.remoteContent,
      existingMarkdown: existing,
      remotePath: item.remotePath,
      locale: item.locale,
      remotePageId: item.remotePageId,
      siteId: item.siteId,
      title: item.remoteTitle,
    });
    await vault.write(item.localPath, merged.markdown);
    const localHash = await hashPullLocal(merged.markdown);
    upsertPullRecord(records, pulledRecord({
      previous,
      siteId: item.siteId,
      remotePageId: item.remotePageId,
      remotePath: item.remotePath,
      locale: item.locale,
      localPath: item.localPath,
      remoteHash: item.remoteHash ?? "",
      localHash,
      at: (input.at ?? new Date()).getTime(),
    }));
    return {
      localPath: item.localPath,
      remotePath: item.remotePath,
      action,
      message: `${action === "created" ? "已新建" : "已更新"} ${item.localPath}${merged.assetLinkCount ? `，保留 ${merged.assetLinkCount} 个外链附件` : ""}`,
    };
  } catch (error) {
    const message = error instanceof PullFrontmatterError ? error.message : (error instanceof Error ? error.message : String(error));
    upsertPullRecord(records, pendingPullRecord({
      previous,
      siteId: item.siteId,
      remotePageId: item.remotePageId,
      remotePath: item.remotePath,
      locale: item.locale,
      localPath: item.localPath,
      status: "error",
      observedRemoteHash: item.remoteHash,
      message,
    }));
    return { localPath: item.localPath, remotePath: item.remotePath, action: "error", message };
  }
}

async function writeRemoteCopy(input: ExecutePullItemInput, previous: PullRecord | undefined): Promise<PullItemResult> {
  const { item, vault, records } = input;
  const desired = remoteCopyPath(item.localPath, input.at ?? new Date());
  const dest = await uniquePath(vault, desired);
  const merged = mergePulledMarkdown({
    remoteContent: input.remoteContent,
    remotePath: item.remotePath,
    locale: item.locale,
    remotePageId: item.remotePageId,
    siteId: item.siteId,
    title: item.remoteTitle,
  });
  await vault.write(dest, merged.markdown);
  upsertPullRecord(records, pendingPullRecord({
    previous,
    siteId: item.siteId,
    remotePageId: item.remotePageId,
    remotePath: item.remotePath,
    locale: item.locale,
    localPath: item.localPath,
    status: "conflict",
    observedRemoteHash: item.remoteHash,
    message: `已另存远端副本 ${dest}，原文件未改`,
  }));
  return { localPath: dest, remotePath: item.remotePath, action: "copied", message: `已另存远端副本 ${dest}，原文件未改` };
}

function defaultResolution(action: PullPlanItem["action"]): PullResolution {
  if (action === "conflict" || action === "adopt-conflict") return "defer";
  return "overwrite-local";
}

function reasonMessage(reason?: string): string {
  switch (reason) {
    case "push-pull-overlap":
      return "该本地路径已由推送映射管理，第一阶段禁止与拉取重叠";
    case "remote-content-unreadable":
      return "无法读取远端正文源码，未写入本地";
    case "local-unreadable":
      return "本地文件无法读取，未覆盖";
    default:
      return reason ?? "拉取失败";
  }
}
