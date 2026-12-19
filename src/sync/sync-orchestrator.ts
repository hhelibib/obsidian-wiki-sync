import type { PathMapper } from "../mapping/path-mapper";
import { classifyFrontmatter } from "../metadata/frontmatter-parser";
import type { BaseSnapshotStore } from "../storage/base-snapshot-store";
import { sha256Text } from "../content/paths";
import { obsidianToUnified } from "../transformer/obsidian-to-unified";
import { unifiedToWikiJs } from "../transformer/unified-to-wikijs";
import { wikiJsToUnified } from "../transformer/wikijs-to-unified";
import { unifiedToObsidian } from "../transformer/unified-to-obsidian";
import type { IdentityResolution } from "../identity/document-identity";
import type { IdentityResolverIndex } from "../identity/identity-resolver";
import type { SyncBaseSnapshot } from "./base-snapshot";
import type { ConflictAnalysis } from "./conflict-model";
import { planSyncPipeline } from "./sync-pipeline";
import { runSyncCommitTransaction, type SyncTransactionResult } from "./sync-transaction";
import type { UnifiedVersionGateResult } from "./version-gate";
import type { SyncErrorCode } from "../types/error-codes";
import {
  inferSyncErrorCodeFromMessage,
  mapVersionGateToSyncErrorCode,
} from "../types/error-codes";

export type OrchestratorDirection = "push" | "pull";

export interface SyncOrchestratorAdapters {
  pathMapper: PathMapper;
  baseStore: BaseSnapshotStore;
  identityIndex?: IdentityResolverIndex;
  hashContent?: (normalizedContent: string) => Promise<string> | string;
}

export interface OrchestratorPushRequest {
  direction: "push";
  siteId: string;
  localPath: string;
  markdown: string;
  locale?: string;
  remoteVersion?: string | null;
  remoteExists?: boolean;
  remotePageId?: string;
  /** When remote exists, provide content so ConflictAnalyzer can run against Base. */
  remoteContent?: string;
  writeRemote: (payload: {
    title: string;
    path: string;
    locale: string;
    content: string;
    pageId?: string;
  }) => Promise<{ remoteRevisionId?: string; remotePageId?: string }>;
}

export interface OrchestratorPullRequest {
  direction: "pull";
  siteId: string;
  remotePath: string;
  remoteContent: string;
  title?: string;
  locale?: string;
  pageId?: string;
  remoteWiki?: {
    documentId?: string;
    versionCode?: string;
    locale?: string;
    publishState?: "published" | "drop" | "draft" | "scheduled";
  };
  existingLocalMarkdown?: string;
  localFileExists?: boolean;
  writeLocal: (payload: { localPath: string; markdown: string }) => Promise<void>;
}

export type OrchestratorRequest = OrchestratorPushRequest | OrchestratorPullRequest;

export interface OrchestratorResult {
  ok: boolean;
  direction: OrchestratorDirection;
  identity?: IdentityResolution;
  versionGate?: UnifiedVersionGateResult;
  conflict?: ConflictAnalysis;
  transaction?: SyncTransactionResult;
  message: string;
  fullySucceeded: boolean;
  /** 07 §11 code when the run did not fully succeed. */
  code?: SyncErrorCode;
}

/**
 * Unified sync orchestrator (ISSUE-090-044).
 * Default live Push/Pull path when syncCoreMode === "v2" (see live-v2-sync.ts).
 * Legacy executors remain available when syncCoreMode === "legacy".
 */

function resolveOrchestratorFailureCode(result: {
  versionGate?: UnifiedVersionGateResult;
  conflict?: ConflictAnalysis;
  transaction?: SyncTransactionResult;
  message: string;
  fullySucceeded: boolean;
}): SyncErrorCode | undefined {
  if (result.fullySucceeded) return undefined;
  if (result.versionGate && result.versionGate.ok === false) {
    return mapVersionGateToSyncErrorCode(result.versionGate.code);
  }
  if (result.conflict && !result.conflict.canAutoApply) {
    return "CONFLICT_REQUIRES_RESOLUTION";
  }
  if (result.transaction && !result.transaction.fullySucceeded) {
    return "SYNC_COMMIT_PARTIAL";
  }
  return inferSyncErrorCodeFromMessage(result.message);
}

export async function runSyncOrchestrator(
  adapters: SyncOrchestratorAdapters,
  request: OrchestratorRequest,
): Promise<OrchestratorResult> {
  const hash = adapters.hashContent ?? ((text: string) => sha256Text(text));
  if (request.direction === "push") return runPush(adapters, request, hash);
  return runPull(adapters, request, hash);
}

async function runPush(
  adapters: SyncOrchestratorAdapters,
  request: OrchestratorPushRequest,
  hash: (text: string) => Promise<string> | string,
): Promise<OrchestratorResult> {
  const unifiedResult = obsidianToUnified({
    markdown: request.markdown,
    localPath: request.localPath,
    pathMapper: adapters.pathMapper,
    siteId: request.siteId,
    locale: request.locale,
  });
  if (!unifiedResult.ok) {
    return {
      ok: false,
      direction: "push",
      message: unifiedResult.message,
      fullySucceeded: false,
      code: inferSyncErrorCodeFromMessage(unifiedResult.message) ?? "FRONTMATTER_INVALID",
    };
  }
  const unified = unifiedResult.value;
  const wiki = unifiedToWikiJs(unified);
  if (!wiki.ok) {
    return {
      ok: false,
      direction: "push",
      message: wiki.message,
      fullySucceeded: false,
      code: inferSyncErrorCodeFromMessage(wiki.message) ?? "FRONTMATTER_INVALID",
    };
  }

  const normalizedForHash = wiki.value.content;
  const localHash = await hash(normalizedForHash);
  const documentId = unified.frontmatter.wiki.documentId || "";
  const baseSnap = documentId
    ? adapters.baseStore.getLatest({
        siteId: request.siteId,
        documentId,
        pageKey: unified.resolvedPath.pageKey,
        locale: unified.resolvedPath.locale,
        versionCode: unified.frontmatter.wiki.versionCode,
      })
    : undefined;

  let conflictInput: Parameters<typeof planSyncPipeline>[0]["conflict"];
  if (request.remoteExists && request.remoteContent != null) {
    const remoteHash = await hash(request.remoteContent);
    const remoteClassified = classifyFrontmatter(request.remoteContent);
    const localHashStr = typeof localHash === "string" ? localHash : await localHash;
    const remoteHashStr = typeof remoteHash === "string" ? remoteHash : await remoteHash;
    conflictInput = {
      base: baseSnap && baseSnap.propertyBaselineKnown !== false
        ? {
            contentHash: baseSnap.contentHash,
            normalizedContent: baseSnap.normalizedContent,
            pluginProperties: baseSnap.pluginProperties,
            obsidianProperties: baseSnap.obsidianProperties,
            wikiPageFields: baseSnap.wikiPageFields,
          }
        : undefined,
      local: {
        contentHash: localHashStr,
        normalizedContent: normalizedForHash,
        pluginProperties: unified.frontmatter.wiki,
        obsidianProperties: unified.frontmatter.obsidian,
        wikiPageFields: unified.wikiPage,
      },
      remote: {
        contentHash: remoteHashStr,
        normalizedContent: request.remoteContent,
        pluginProperties: remoteClassified.wiki,
        obsidianProperties: remoteClassified.obsidian,
        wikiPageFields: {
          title: unified.wikiPage.title,
          path: unified.resolvedPath.remotePath,
          locale: unified.resolvedPath.locale,
          pageId: request.remotePageId,
        },
      },
    };
  }

  const plan = planSyncPipeline({
    identity: {
      siteId: request.siteId,
      locale: unified.resolvedPath.locale,
      documentId: unified.frontmatter.wiki.documentId,
      versionCode: unified.frontmatter.wiki.versionCode,
      pageKey: unified.resolvedPath.pageKey,
      localPath: unified.resolvedPath.localPath,
      remotePath: unified.resolvedPath.remotePath,
      remotePageId: request.remotePageId,
      index: adapters.identityIndex,
    },
    version: {
      direction: "push",
      localVersion: unified.frontmatter.wiki.versionCode,
      remoteVersion: request.remoteVersion,
      remoteExists: request.remoteExists,
      scope: {
        siteId: request.siteId,
        documentId: unified.frontmatter.wiki.documentId || "",
        pageKey: unified.resolvedPath.pageKey,
        locale: unified.resolvedPath.locale,
      },
    },
    conflict: conflictInput,
  });

  if (plan.blocked) {
    const blocked = {
      ok: false as const,
      direction: "push" as const,
      identity: plan.identity,
      versionGate: plan.versionGate,
      conflict: plan.conflict,
      message: plan.blockReason || "blocked",
      fullySucceeded: false,
    };
    return {
      ...blocked,
      code: resolveOrchestratorFailureCode(blocked),
    };
  }

  const normalizedContent = normalizedForHash;
  const contentHash = typeof localHash === "string" ? localHash : await localHash;
  const lockKey = unified.frontmatter.wiki.documentId || request.remotePageId || wiki.value.path;

  const transaction = await runSyncCommitTransaction({
    siteId: request.siteId,
    lockKey,
    write: () =>
      request.writeRemote({
        title: wiki.value.title,
        path: wiki.value.path,
        locale: wiki.value.locale,
        content: wiki.value.content,
        pageId: wiki.value.pageId,
      }),
    baseStore: adapters.baseStore,
    buildBaseSnapshot: (writeResult): Omit<SyncBaseSnapshot, "id"> => ({
      siteId: request.siteId,
      documentId: unified.frontmatter.wiki.documentId || "",
      mappingId: unified.resolvedPath.mappingId,
      pageKey: unified.resolvedPath.pageKey,
      locale: unified.resolvedPath.locale,
      versionCode: unified.frontmatter.wiki.versionCode,
      contentHash,
      normalizedContent,
      pluginProperties: unified.frontmatter.wiki,
      obsidianProperties: unified.frontmatter.obsidian,
      wikiPageFields: unified.wikiPage,
      remoteRevisionId: writeResult.remoteRevisionId,
      remotePageId: writeResult.remotePageId || request.remotePageId,
      localPath: unified.resolvedPath.localPath,
      remotePath: unified.resolvedPath.remotePath,
      capturedAt: Date.now(),
      propertyBaselineKnown: true,
    }),
  });

    const pushResult = {
    ok: transaction.fullySucceeded,
    direction: "push" as const,
    identity: plan.identity,
    versionGate: plan.versionGate,
    conflict: plan.conflict,
    transaction,
    message: transaction.fullySucceeded ? "push committed" : transaction.error || "push failed",
    fullySucceeded: transaction.fullySucceeded,
  };
  return {
    ...pushResult,
    code: resolveOrchestratorFailureCode(pushResult),
  };
}

async function runPull(
  adapters: SyncOrchestratorAdapters,
  request: OrchestratorPullRequest,
  hash: (text: string) => Promise<string> | string,
): Promise<OrchestratorResult> {
  const unifiedResult = wikiJsToUnified({
    content: request.remoteContent,
    remotePath: request.remotePath,
    siteId: request.siteId,
    pathMapper: adapters.pathMapper,
    title: request.title,
    locale: request.locale,
    pageId: request.pageId,
    remoteWiki: request.remoteWiki,
    existingLocalMarkdown: request.existingLocalMarkdown,
  });
  if (!unifiedResult.ok) {
    return {
      ok: false,
      direction: "pull",
      message: unifiedResult.message,
      fullySucceeded: false,
      code: inferSyncErrorCodeFromMessage(unifiedResult.message) ?? "METADATA_PARSE_ERROR",
    };
  }
  const unified = unifiedResult.value;
  const note = unifiedToObsidian(unified);
  if (!note.ok) {
    return {
      ok: false,
      direction: "pull",
      message: note.message,
      fullySucceeded: false,
      code: inferSyncErrorCodeFromMessage(note.message) ?? "FRONTMATTER_INVALID",
    };
  }

  const existing = request.existingLocalMarkdown
    ? classifyFrontmatter(request.existingLocalMarkdown)
    : undefined;
  const localVersion = existing?.wiki.versionCode;
  const remoteVersion = request.remoteWiki?.versionCode ?? unified.frontmatter.wiki.versionCode;
  const documentId =
    unified.frontmatter.wiki.documentId || existing?.wiki.documentId || request.remoteWiki?.documentId || "";
  const remoteNormalized = note.value.markdown;
  const localNormalized = request.existingLocalMarkdown ?? remoteNormalized;
  const localHash = await hash(localNormalized);
  const remoteHash = await hash(remoteNormalized);
  const baseSnap = documentId
    ? adapters.baseStore.getLatest({
        siteId: request.siteId,
        documentId,
        pageKey: unified.resolvedPath.pageKey,
        locale: unified.resolvedPath.locale,
        versionCode: remoteVersion,
      })
    : undefined;
  const conflictInput: Parameters<typeof planSyncPipeline>[0]["conflict"] = {
      base: baseSnap && baseSnap.propertyBaselineKnown !== false
      ? {
          contentHash: baseSnap.contentHash,
          normalizedContent: baseSnap.normalizedContent,
          pluginProperties: baseSnap.pluginProperties,
          obsidianProperties: baseSnap.obsidianProperties,
          wikiPageFields: baseSnap.wikiPageFields,
        }
      : undefined,
    local: {
      contentHash: localHash,
      normalizedContent: localNormalized,
      pluginProperties: existing?.wiki ?? unified.frontmatter.wiki,
      obsidianProperties: existing?.obsidian ?? unified.frontmatter.obsidian,
    },
    remote: {
      contentHash: remoteHash,
      normalizedContent: remoteNormalized,
      pluginProperties: unified.frontmatter.wiki,
      obsidianProperties: unified.frontmatter.obsidian,
      wikiPageFields: unified.wikiPage,
    },
  };

  const plan = planSyncPipeline({
    identity: {
      siteId: request.siteId,
      locale: unified.resolvedPath.locale,
      documentId: documentId || undefined,
      versionCode: remoteVersion || localVersion,
      pageKey: unified.resolvedPath.pageKey,
      localPath: unified.resolvedPath.localPath,
      remotePath: unified.resolvedPath.remotePath,
      remotePageId: request.pageId,
      index: adapters.identityIndex,
    },
    version: {
      direction: "pull",
      localVersion,
      remoteVersion,
      localFileExists: request.localFileExists ?? Boolean(request.existingLocalMarkdown),
      scope: {
        siteId: request.siteId,
        documentId,
        pageKey: unified.resolvedPath.pageKey,
        locale: unified.resolvedPath.locale,
      },
    },
    conflict: conflictInput,
  });

  if (plan.blocked) {
    const blocked = {
      ok: false as const,
      direction: "pull" as const,
      identity: plan.identity,
      versionGate: plan.versionGate,
      conflict: plan.conflict,
      message: plan.blockReason || "blocked",
      fullySucceeded: false,
    };
    return {
      ...blocked,
      code: resolveOrchestratorFailureCode(blocked),
    };
  }

  const normalizedContent = note.value.markdown;
  const contentHash = await hash(normalizedContent);
  const lockKey = documentId || note.value.localPath;

  const transaction = await runSyncCommitTransaction({
    siteId: request.siteId,
    lockKey,
    write: () => request.writeLocal({ localPath: note.value.localPath, markdown: note.value.markdown }),
    baseStore: adapters.baseStore,
    buildBaseSnapshot: (): Omit<SyncBaseSnapshot, "id"> => ({
      siteId: request.siteId,
      documentId,
      mappingId: unified.resolvedPath.mappingId,
      pageKey: unified.resolvedPath.pageKey,
      locale: unified.resolvedPath.locale,
      versionCode: remoteVersion,
      contentHash,
      normalizedContent,
      pluginProperties: unified.frontmatter.wiki,
      obsidianProperties: unified.frontmatter.obsidian,
      wikiPageFields: unified.wikiPage,
      remotePageId: request.pageId,
      localPath: note.value.localPath,
      remotePath: unified.resolvedPath.remotePath,
      capturedAt: Date.now(),
      propertyBaselineKnown: true,
    }),
  });

    const pullResult = {
    ok: transaction.fullySucceeded,
    direction: "pull" as const,
    identity: plan.identity,
    versionGate: plan.versionGate,
    transaction,
    message: transaction.fullySucceeded ? "pull committed" : transaction.error || "pull failed",
    fullySucceeded: transaction.fullySucceeded,
  };
  return {
    ...pullResult,
    code: resolveOrchestratorFailureCode(pullResult),
  };
}
