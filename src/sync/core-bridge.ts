/**
 * 0.9.0 sync-core bridge (E5).
 * Live Push/Pull keep using sync/engine + pull/executor, but version/identity/content
 * preparation can go through the unified 0.9 modules when syncCoreMode === "v2".
 * Set syncCoreMode to "legacy" to restore 0.8.1 gate entrypoints only.
 */
import { ConfigPathMapper, type PathMapper } from "../mapping/path-mapper";
import { migrateMappingConfigToV2 } from "../mapping/mapping-migration";
import type { MappingDefinition } from "../types/mapping-v2";
import type { WikiMappingConfig } from "../types/mapping";
import { evaluatePullVersionGate, evaluatePushVersionGate } from "../documents/version-code";
import {
  evaluateSyncVersionGate,
  type UnifiedVersionGateInput,
  type UnifiedVersionGateResult,
  type VersionGateScope,
} from "./version-gate";
import { resolveDocumentIdentity } from "../identity/identity-resolver";
import { classifyFrontmatter } from "../metadata/frontmatter-parser";
import { defaultMetadataCodec } from "../metadata/metadata-codec";
import { upsertMetadataDisplay } from "../metadata/metadata-display";
import { obsidianToUnified } from "../transformer/obsidian-to-unified";
import { unifiedToWikiJs } from "../transformer/unified-to-wikijs";

export type SyncCoreMode = "v2" | "legacy";

export function normalizeSyncCoreMode(value: unknown): SyncCoreMode {
  return value === "legacy" ? "legacy" : "v2";
}

export function useV2SyncCore(settings: { syncCoreMode?: SyncCoreMode } | null | undefined): boolean {
  return normalizeSyncCoreMode(settings?.syncCoreMode) === "v2";
}

/** Build a PathMapper from v1 project config (in-memory migrate). */
export function pathMapperFromV1Config(
  config: WikiMappingConfig,
  options?: { siteName?: string; baseUrl?: string },
): { mapper: PathMapper; mappings: MappingDefinition[] } | null {
  const migrated = migrateMappingConfigToV2(config, {
    siteName: options?.siteName,
    baseUrl: options?.baseUrl || "https://example.invalid",
    defaultSiteId: config.siteId || "default-site",
  });
  if (!migrated.ok || !migrated.config) return null;
  const mappings = migrated.config.sites.flatMap((site) => site.mappings);
  if (mappings.length === 0) return null;
  return { mapper: new ConfigPathMapper(mappings), mappings };
}

export function guardPushVersion(input: {
  mode: SyncCoreMode;
  localVersion?: string | null;
  remoteVersion?: string | null;
  remoteExists?: boolean;
  scope: VersionGateScope;
  remoteScope?: VersionGateScope;
}): UnifiedVersionGateResult | { ok: true; relation: string; direction: "push" } | { ok: false; code: string; message: string } {
  if (input.mode === "legacy") {
    const gate = evaluatePushVersionGate({
      localVersion: input.localVersion,
      remoteVersion: input.remoteVersion,
      remoteExists: input.remoteExists,
      scope: input.scope,
      remoteScope: input.remoteScope,
    });
    return gate.ok
      ? { ok: true, relation: gate.relation, direction: "push" }
      : { ok: false, code: gate.code, message: gate.message };
  }
  return evaluateSyncVersionGate({
    direction: "push",
    localVersion: input.localVersion,
    remoteVersion: input.remoteVersion,
    remoteExists: input.remoteExists,
    scope: input.scope,
    remoteScope: input.remoteScope,
  } satisfies UnifiedVersionGateInput);
}

export function guardPullVersion(input: {
  mode: SyncCoreMode;
  localVersion?: string | null;
  remoteVersion?: string | null;
  localFileExists?: boolean;
  scope: VersionGateScope;
  remoteScope?: VersionGateScope;
}): UnifiedVersionGateResult | { ok: true; relation: string; direction: "pull" } | { ok: false; code: string; message: string } {
  if (input.mode === "legacy") {
    const gate = evaluatePullVersionGate({
      localVersion: input.localVersion,
      remoteVersion: input.remoteVersion,
      localFileExists: input.localFileExists,
      scope: input.scope,
      remoteScope: input.remoteScope,
    });
    return gate.ok
      ? { ok: true, relation: gate.relation, direction: "pull" }
      : { ok: false, code: gate.code, message: gate.message };
  }
  return evaluateSyncVersionGate({
    direction: "pull",
    localVersion: input.localVersion,
    remoteVersion: input.remoteVersion,
    localFileExists: input.localFileExists,
    scope: input.scope,
    remoteScope: input.remoteScope,
  });
}

/**
 * When v2 core is on, encode Obsidian user properties into the Wiki.js content
 * via MetadataCodec, and prefer PathMapper remote path when available.
 */
export function prepareV2PushContent(input: {
  markdown: string;
  localPath: string;
  siteId: string;
  transformedBody: string;
  pathMapper?: PathMapper | null;
  locale?: string;
}): {
  ok: true;
  content: string;
  remotePath?: string;
  title: string;
  diagnostics: string[];
} | {
  ok: false;
  message: string;
} {
  if (!input.pathMapper) {
    // Still encode metadata block using classified props + transformed body.
    const classified = classifyFrontmatter(input.markdown);
    if (classified.wikiConflict) {
      return { ok: false, message: "wiki 命名空间冲突，已阻止 v2 推送转换" };
    }
    const withBlock = defaultMetadataCodec.replace(input.transformedBody, classified.obsidian);
    const content = upsertMetadataDisplay(withBlock, classified.obsidian);
    const title =
      (typeof classified.obsidian.title === "string" && classified.obsidian.title.trim()) ||
      input.localPath.split("/").pop()?.replace(/\.md$/i, "") ||
      input.localPath;
    return { ok: true, content, title, diagnostics: classified.diagnostics.map((d) => d.message) };
  }

  const unified = obsidianToUnified({
    markdown: input.markdown,
    localPath: input.localPath,
    pathMapper: input.pathMapper,
    siteId: input.siteId,
    locale: input.locale,
  });
  if (!unified.ok) {
    return { ok: false, message: unified.message };
  }
  // Prefer link-transformed body while keeping user props encoding.
  const withBody = {
    ...unified.value,
    body: input.transformedBody,
  };
  const wiki = unifiedToWikiJs(withBody);
  if (!wiki.ok) return { ok: false, message: wiki.message };
  return {
    ok: true,
    content: wiki.value.content,
    remotePath: wiki.value.path,
    title: wiki.value.title,
    diagnostics: wiki.diagnostics.map((d) => d.message),
  };
}

/** Identity pre-check used by v2 push/pull before writes. */
export function precheckIdentity(input: {
  siteId: string;
  documentId?: string;
  versionCode?: string;
  locale?: string;
  localPath?: string;
  remotePath?: string;
  remotePageId?: string;
}): { ok: true } | { ok: false; message: string } {
  const resolved = resolveDocumentIdentity({
    siteId: input.siteId,
    documentId: input.documentId,
    versionCode: input.versionCode,
    locale: input.locale,
    localPath: input.localPath,
    remotePath: input.remotePath,
    remotePageId: input.remotePageId,
  });
  if (resolved.status === "ambiguous" || resolved.status === "conflict") {
    return { ok: false, message: resolved.message };
  }
  return { ok: true };
}
