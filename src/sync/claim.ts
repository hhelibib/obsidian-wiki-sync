import { pendingPageRecord, syncedPageRecord } from "../storage/records";
import type { DocumentIdentity, PageRecord, SyncOperator } from "../types";

export type ClaimChoice = "overwrite-local-from-remote" | "record-state-only" | "accept-local" | "defer";

export interface ClaimProposal {
  localPath: string;
  siteId: string;
  remotePath: string;
  locale: string;
  remotePageId?: string;
  remoteHash?: string | null;
  remoteTitle?: string;
  remoteContent?: string | null;
  remoteExcerpt?: string;
  localExcerpt?: string;
  localHash: string;
  identity: DocumentIdentity;
  operator?: SyncOperator;
  previous?: PageRecord;
}

export type ClaimDecision =
  | {
      choice: "overwrite-local-from-remote";
      shouldPull: true;
      message: string;
    }
  | {
      choice: "record-state-only";
      record: PageRecord;
      action: "skipped";
      message: string;
    }
  | {
      choice: "accept-local";
      shouldWrite: true;
      message: string;
    }
  | {
      choice: "defer";
      action: "skipped";
      message: string;
    };

/**
 * Decide how to resolve a local/remote divergence for an existing Wiki.js page.
 * "以远端为准" must actually download and overwrite the local note, or the
 * record must stay in a protected state. Recording hashes without a pull
 * must never be stored as `synced`.
 */
export function applyClaimDecision(input: {
  proposal: ClaimProposal;
  choice: ClaimChoice;
  confirmOverwriteRemote?: boolean;
  confirmOverwriteLocal?: boolean;
  unsavedLocalChanges?: boolean;
  targetOccupiedByOther?: boolean;
  at?: number;
}): ClaimDecision {
  const { proposal, choice } = input;
  if (choice === "defer") {
    return { choice: "defer", action: "skipped", message: "已暂不处理，未改写本地笔记或远端页面" };
  }
  if (choice === "accept-local") {
    if (!input.confirmOverwriteRemote) {
      throw new Error("以本地为准会把本地内容推送到 Wiki.js 并覆盖远端页面，请再次确认");
    }
    return {
      choice: "accept-local",
      shouldWrite: true,
      message: "已确认以本地为准，将把本地内容推送到 Wiki.js",
    };
  }
  if (choice === "record-state-only") {
    const status = proposal.previous?.lastSyncedLocalHash && proposal.previous.lastSyncedRemoteHash
      ? "remote-changed"
      : "adopt";
    return {
      choice: "record-state-only",
      record: pendingPageRecord({
        previous: proposal.previous,
        identity: proposal.identity,
        localPath: proposal.localPath,
        siteId: proposal.siteId,
        remotePath: proposal.remotePath,
        remotePageId: proposal.remotePageId,
        observedRemoteHash: proposal.remoteHash ?? undefined,
        status,
        message: "已记录当前本地与远端状态，未拉取正文，也未建立无歧义的同步基线",
      }),
      action: "skipped",
      message: "已记录当前状态（不拉取）。本地笔记未改写，同步记录保持保护状态，后续不会把内容仍不同的两端当作已同步而跳过",
    };
  }

  if (!proposal.remotePageId) {
    throw new Error("无法读取远端页面，不能从远端覆盖本地");
  }
  if (!proposal.remoteContent && proposal.remoteContent !== "") {
    throw new Error("无法读取远端正文，不能从远端覆盖本地。写入前二次 GET 需要 withContent=true 且具备读取源码权限");
  }
  if (!input.confirmOverwriteLocal) {
    throw new Error("从远端覆盖本地会改写当前笔记，请再次确认");
  }
  if (input.unsavedLocalChanges) {
    throw new Error("当前笔记有未保存的修改，已阻止从远端覆盖本地。请先保存或放弃本地编辑后再试");
  }
  if (input.targetOccupiedByOther) {
    throw new Error("目标路径已被其他笔记占用，已阻止从远端覆盖本地，避免写错文件");
  }
  return {
    choice: "overwrite-local-from-remote",
    shouldPull: true,
    message: "已确认从远端覆盖本地，将下载 Wiki.js 正文并写入当前笔记，再建立同步基线",
  };
}

export function claimOverwriteMarkdown(input: {
  remoteContent: string;
  localMarkdown?: string;
  remotePath: string;
  locale: string;
  remotePageId?: string;
  siteId?: string;
  title?: string;
}): string {
  const remote = input.remoteContent.replace(/\r\n/g, "\n");
  if (looksLikeFrontmatter(remote)) return remote.endsWith("\n") ? remote : `${remote}\n`;
  const lines = [
    "---",
    ...(input.title ? [`title: ${yamlQuote(input.title)}`] : []),
    "wikiPath: " + yamlQuote(input.remotePath),
    "wikiLocale: " + yamlQuote(input.locale),
    ...(input.remotePageId ? [`wikiPageId: ${yamlQuote(input.remotePageId)}`] : []),
    ...(input.siteId ? [`wikiSiteId: ${yamlQuote(input.siteId)}`] : []),
    "---",
    "",
    remote.replace(/^\n+/, ""),
  ];
  const text = lines.join("\n");
  return text.endsWith("\n") ? text : `${text}\n`;
}

export function excerptForClaim(text: string | null | undefined, limit = 280): string {
  const normalized = (text ?? "").replace(/\r\n/g, "\n").trim();
  if (!normalized) return "（空）";
  return normalized.length <= limit ? normalized : `${normalized.slice(0, limit)}…`;
}

export function buildSyncedRecordAfterOverwrite(input: {
  proposal: ClaimProposal;
  localHash: string;
  remoteHash: string;
  at?: number;
}): PageRecord {
  if (!input.proposal.remotePageId) {
    throw new Error("覆盖本地后缺少远端页面 ID，不能建立同步基线");
  }
  return syncedPageRecord({
    previous: input.proposal.previous,
    identity: input.proposal.identity,
    localPath: input.proposal.localPath,
    siteId: input.proposal.siteId,
    remotePath: input.proposal.remotePath,
    remotePageId: input.proposal.remotePageId,
    localHash: input.localHash,
    remoteHash: input.remoteHash,
    syncedAt: input.at ?? Date.now(),
  });
}

function looksLikeFrontmatter(text: string): boolean {
  return text.startsWith("---\n") || text.startsWith("---\r\n");
}

function yamlQuote(value: string): string {
  if (/^[\w./-]+$/u.test(value)) return value;
  return JSON.stringify(value);
}
