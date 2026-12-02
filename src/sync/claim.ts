import { syncedPageRecord } from "../storage/records";
import type { DocumentIdentity, PageRecord, SyncOperator } from "../types";

export type ClaimChoice = "accept-remote" | "accept-local" | "defer";

export interface ClaimProposal {
  localPath: string;
  siteId: string;
  remotePath: string;
  locale: string;
  remotePageId?: string;
  remoteHash?: string | null;
  remoteTitle?: string;
  localHash: string;
  identity: DocumentIdentity;
  operator?: SyncOperator;
  previous?: PageRecord;
}

export type ClaimDecision =
  | {
      choice: "accept-remote";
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
 * Decide how to re-establish a device baseline for an existing Wiki.js page.
 * Accepting the remote side never overwrites the local note; it only stores
 * hashes so later sync can skip instead of staying blocked on adopt.
 * Accepting the local side requires an explicit second confirmation and
 * results in a push, not a pull.
 */
export function applyClaimDecision(input: {
  proposal: ClaimProposal;
  choice: ClaimChoice;
  confirmOverwriteRemote?: boolean;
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
  if (!proposal.remotePageId || !proposal.remoteHash) {
    throw new Error("无法读取远端页面或内容哈希，不能以远端为准建立基线");
  }
  return {
    choice: "accept-remote",
    record: syncedPageRecord({
      previous: proposal.previous,
      identity: proposal.identity,
      localPath: proposal.localPath,
      siteId: proposal.siteId,
      remotePath: proposal.remotePath,
      remotePageId: proposal.remotePageId,
      localHash: proposal.localHash,
      remoteHash: proposal.remoteHash,
      syncedAt: input.at ?? Date.now(),
    }),
    action: "skipped",
    message: "已接受远端页面并建立本机同步基线，未覆盖本地笔记，也未从 Wiki.js 拉取正文",
  };
}
