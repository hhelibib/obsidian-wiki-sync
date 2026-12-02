import type { WikiPage } from "../api/api-types";

/**
 * Pre-write revalidation after planning. This repository has no Wiki.js OpenAPI
 * and the REST helpers do not send or honor ETag / If-Match / revision headers,
 * so this is a check-then-act refresh, not a strict compare-and-swap. A very
 * small race remains between the second GET and the PATCH.
 */
export type PreWriteReason = "unchanged" | "remote-changed" | "remote-missing" | "remote-hash-unknown" | "appeared";

export interface PreWriteDecision {
  allow: boolean;
  reason: PreWriteReason;
}

export function evaluatePreWriteRemote(input: {
  action: "create" | "update";
  plannedRemoteHash?: string | null;
  latestRemoteHash?: string | null;
  remoteExists: boolean;
}): PreWriteDecision {
  if (input.action === "create") {
    return input.remoteExists ? { allow: false, reason: "appeared" } : { allow: true, reason: "unchanged" };
  }
  if (!input.remoteExists) return { allow: false, reason: "remote-missing" };
  if (input.latestRemoteHash == null || input.latestRemoteHash === "") {
    return { allow: false, reason: "remote-hash-unknown" };
  }
  if (input.plannedRemoteHash == null || input.plannedRemoteHash === "") {
    return { allow: false, reason: "remote-hash-unknown" };
  }
  if (input.latestRemoteHash !== input.plannedRemoteHash) {
    return { allow: false, reason: "remote-changed" };
  }
  return { allow: true, reason: "unchanged" };
}

export async function revalidateRemoteForWrite(input: {
  action: "create" | "update";
  plannedRemoteHash?: string | null;
  loadRemote: () => Promise<WikiPage | null>;
  hashRemote: (page: WikiPage) => Promise<string | null>;
}): Promise<PreWriteDecision & { page: WikiPage | null; remoteHash: string | null }> {
  const page = await input.loadRemote();
  const remoteHash = page ? await input.hashRemote(page) : null;
  const decision = evaluatePreWriteRemote({
    action: input.action,
    plannedRemoteHash: input.plannedRemoteHash,
    latestRemoteHash: remoteHash,
    remoteExists: Boolean(page),
  });
  return { ...decision, page, remoteHash };
}

export function preWriteBlockMessage(reason: PreWriteReason): string {
  switch (reason) {
    case "remote-changed":
      return "规划之后远端页面已被他人修改，已中止写入";
    case "remote-missing":
      return "规划之后远端页面已不存在，已中止写入";
    case "remote-hash-unknown":
      return "写入前无法再次确认远端内容哈希，已中止写入";
    case "appeared":
      return "规划之后 Wiki.js 上已出现此路径的页面，已中止写入";
    default:
      return "";
  }
}
