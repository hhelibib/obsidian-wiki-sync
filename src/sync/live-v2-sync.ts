/**
 * Live Push/Pull adapter — real SyncOrchestrator path (ISSUE-090-044).
 * Default when syncCoreMode === "v2".
 */
import { TFile, type App } from "obsidian";
import { marked } from "marked";
import { WikiJsClient, type PageWrite, type WikiPage } from "../api/wiki-client";
import { ConfigPathMapper, type PathMapper } from "../mapping/path-mapper";
import { ensureMappingConfigV2FromYaml, migrateMappingConfigToV2 } from "../mapping/mapping-migration";
import { parseMappingConfig } from "../mapping/config";
import { loadVaultMappingConfig, applyMappingDefaults } from "../mapping/vault";
import { applyPluginPropertyFill, planPluginPropertyFillFromMarkdown } from "../metadata/metadata-migration";
import { classifyFrontmatter } from "../metadata/frontmatter-parser";
import { decodeMetadataBlock } from "../metadata/metadata-codec";
import { MemoryBaseSnapshotStore } from "../storage/base-snapshot-store";
import type { MappingConfigV2 } from "../types/mapping-v2";
import { isMappingError } from "../types/mapping-v2";
import type { SyncItemResult, WikiSyncSettings } from "../types";
import { sha256Text } from "../content/paths";
import { runSyncOrchestrator, type OrchestratorResult } from "./sync-orchestrator";
import { useV2SyncCore } from "./core-bridge";
import { prepareMarkdownForOrchestratedPush } from "./live-v2-prepare";
export { prepareMarkdownForOrchestratedPush };

export interface LiveV2Host {
  app: App;
  settings: WikiSyncSettings;
  persist(): Promise<void>;
  v2BaseStore: MemoryBaseSnapshotStore;
}

export function shouldUseLiveOrchestrator(settings: WikiSyncSettings): boolean {
  return useV2SyncCore(settings);
}

export async function loadLivePathMapper(
  app: App,
  settings: WikiSyncSettings,
): Promise<{ mapper: PathMapper; config: MappingConfigV2; source: "v2" | "v1-migrated" } | { error: string }> {
  const adapter = {
    exists: async (path: string) => Boolean(app.vault.getAbstractFileByPath(path)),
    read: async (path: string) => {
      const file = app.vault.getAbstractFileByPath(path);
      if (!(file instanceof TFile)) throw new Error(`missing ${path}`);
      return app.vault.read(file);
    },
  };
  const loaded = await loadVaultMappingConfig(adapter);
  const defaults = applyMappingDefaults(loaded.config, {
    siteId: settings.siteId,
    locale: settings.locale,
  });

  if (loaded.found && loaded.path) {
    try {
      const text = await adapter.read(loaded.path);
      const ensured = ensureMappingConfigV2FromYaml(text, {
        parseV1: parseMappingConfig,
        siteName: settings.siteId || "default-site",
        baseUrl: settings.baseUrl || "https://example.invalid",
        defaultSiteId: settings.siteId || "default-site",
      });
      if (ensured.ok && ensured.config) {
        const mappings = ensured.config.sites.flatMap((s) => s.mappings);
        if (!mappings.length) return { error: "mapping config has no enabled mappings" };
        return {
          mapper: new ConfigPathMapper(mappings),
          config: ensured.config,
          source: ensured.alreadyV2 ? "v2" : "v1-migrated",
        };
      }
      return { error: ensured.message || "ensure v2 failed" };
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) };
    }
  }

  const migrated = migrateMappingConfigToV2(defaults, {
    siteName: settings.siteId || "default-site",
    baseUrl: settings.baseUrl || "https://example.invalid",
    defaultSiteId: settings.siteId || "default-site",
  });
  if (!migrated.ok || !migrated.config) return { error: migrated.message || "mapping migrate failed" };
  const mappings = migrated.config.sites.flatMap((s) => s.mappings);
  if (!mappings.length) return { error: "no mappings available for PathMapper" };
  return { mapper: new ConfigPathMapper(mappings), config: migrated.config, source: "v1-migrated" };
}

async function toPageWrite(payload: {
  title: string;
  path: string;
  locale: string;
  content: string;
}): Promise<PageWrite> {
  const path = payload.path.replace(/^\//, "");
  const html = await marked.parse(payload.content);
  return {
    path,
    title: payload.title,
    editor: "markdown",
    content: payload.content,
    render: typeof html === "string" ? html : String(html),
    locale: payload.locale,
    publishState: "published",
  };
}

export async function pushOneViaOrchestrator(input: {
  host: LiveV2Host;
  file: TFile;
  mapper: PathMapper;
  client: WikiJsClient;
  siteId: string;
}): Promise<SyncItemResult> {
  const { host, file, mapper, client, siteId } = input;
  const source = await host.app.vault.read(file);
  const resolved = mapper.resolveLocal(file.path, siteId);
  if (isMappingError(resolved)) {
    return {
      localPath: file.path,
      action: "error",
      message: `PathMapper: ${resolved.code} — ${resolved.message}`,
    };
  }

  const prepared = prepareMarkdownForOrchestratedPush(source, {
    mappedRemotePath: resolved.remotePath,
    locale: resolved.locale || host.settings.locale,
  });
  if (!prepared.ok) {
    return { localPath: file.path, wikiPath: resolved.remotePath, action: "error", message: prepared.message };
  }
  if (prepared.markdown !== source) {
    await host.app.vault.modify(file, prepared.markdown);
  }

  const wikiPath = resolved.remotePath.replace(/^\//, "");
  const locale = resolved.locale || host.settings.locale || "en";
  let remote: WikiPage | null = null;
  try {
    remote = await client.findPage(siteId, wikiPath, locale);
    if (remote?.id) {
      remote = await client.getPage(siteId, remote.id, { locale, path: wikiPath });
    }
  } catch {
    remote = null;
  }
  const remoteExists = Boolean(remote?.id);
  const remoteContent = remote?.content ?? "";
  const remoteVersion = remoteContent ? classifyFrontmatter(remoteContent).wiki.versionCode : undefined;

  const result = await runSyncOrchestrator(
    {
      pathMapper: mapper,
      baseStore: host.v2BaseStore,
      hashContent: (t) => sha256Text(t),
    },
    {
      direction: "push",
      siteId,
      localPath: file.path,
      markdown: prepared.markdown,
      locale,
      remoteExists,
      remoteVersion: remoteVersion ?? null,
      remotePageId: remote?.id,
      remoteContent: remoteExists ? remoteContent : undefined,
      writeRemote: async (payload) => {
        const page = await toPageWrite(payload);
        if (payload.pageId || remote?.id) {
          const id = payload.pageId || remote!.id;
          const updated = await client.updatePage(siteId, id, page);
          return { remotePageId: updated.id, remoteRevisionId: undefined };
        }
        const created = await client.createPage(siteId, page);
        return { remotePageId: created.id, remoteRevisionId: undefined };
      },
    },
  );

  await host.persist();
  return orchestratorToSyncItem(file.path, resolved.remotePath, result);
}

export async function pullOneViaOrchestrator(input: {
  host: LiveV2Host;
  mapper: PathMapper;
  siteId: string;
  remotePath: string;
  remoteContent: string;
  title?: string;
  locale?: string;
  pageId?: string;
}): Promise<{ ok: boolean; localPath?: string; message: string; result: OrchestratorResult }> {
  const { host, mapper, siteId, remotePath, remoteContent, title, locale, pageId } = input;
  const resolved = mapper.resolveRemote(remotePath.startsWith("/") ? remotePath : `/${remotePath}`, siteId);
  if (isMappingError(resolved)) {
    return {
      ok: false,
      message: `PathMapper: ${resolved.code} — ${resolved.message}`,
      result: { ok: false, direction: "pull", message: resolved.message, fullySucceeded: false },
    };
  }

  const localFile = host.app.vault.getAbstractFileByPath(resolved.localPath);
  let existing: string | undefined;
  if (localFile instanceof TFile) {
    existing = await host.app.vault.read(localFile);
    const remoteMeta = decodeMetadataBlock(remoteContent);
    if (
      existing &&
      (remoteMeta.status === "duplicated" ||
        remoteMeta.status === "invalid" ||
        remoteMeta.status === "unsupported")
    ) {
      return {
        ok: false,
        localPath: resolved.localPath,
        message: `远端元数据块状态=${remoteMeta.status}，已阻止覆盖本地属性`,
        result: {
          ok: false,
          direction: "pull",
          message: `metadata block ${remoteMeta.status}`,
          fullySucceeded: false,
        },
      };
    }
  }

  const classified = classifyFrontmatter(remoteContent);
  const result = await runSyncOrchestrator(
    {
      pathMapper: mapper,
      baseStore: host.v2BaseStore,
      hashContent: (t) => sha256Text(t),
    },
    {
      direction: "pull",
      siteId,
      remotePath: resolved.remotePath,
      remoteContent,
      title,
      locale: locale || resolved.locale,
      pageId,
      remoteWiki: {
        documentId: classified.wiki.documentId,
        versionCode: classified.wiki.versionCode,
        locale: classified.wiki.locale || locale || resolved.locale,
        publishState: classified.wiki.publishState,
      },
      existingLocalMarkdown: existing,
      localFileExists: Boolean(existing),
      writeLocal: async (payload) => {
        const abstract = host.app.vault.getAbstractFileByPath(payload.localPath);
        if (abstract instanceof TFile) {
          await host.app.vault.modify(abstract, payload.markdown);
          return;
        }
        const folder = payload.localPath.split("/").slice(0, -1).join("/");
        if (folder && !host.app.vault.getAbstractFileByPath(folder)) {
          await host.app.vault.createFolder(folder);
        }
        await host.app.vault.create(payload.localPath, payload.markdown);
      },
    },
  );

  await host.persist();
  return {
    ok: result.fullySucceeded,
    localPath: resolved.localPath,
    message: result.message,
    result,
  };
}

function orchestratorToSyncItem(localPath: string, wikiPath: string, result: OrchestratorResult): SyncItemResult {
  if (result.fullySucceeded) {
    return { localPath, wikiPath, action: "updated", message: result.message };
  }
  if (result.conflict && !result.conflict.canAutoApply) {
    return { localPath, wikiPath, action: "conflict", message: result.message };
  }
  return { localPath, wikiPath, action: "error", message: result.message };
}

export function listMappedMarkdownFiles(app: App, mapper: PathMapper, siteId: string): TFile[] {
  return app.vault.getMarkdownFiles().filter((f) => !isMappingError(mapper.resolveLocal(f.path, siteId)));
}
