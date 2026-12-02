import { parseYaml, type App, type FrontMatterCache, type TFile } from "obsidian";
import { marked } from "marked";
import { WikiHttpError, WikiJsClient, type PageWrite, type WikiPage, type WikiSite } from "../api/wiki-client";
import { publicPagePath, resolveWikiLocale } from "../content/locale";
import { isLocalHref, stripHeading, transformMarkdown, type LinkResolution } from "../content/markdown";
import {
  asString,
  mimeType,
  normalizeWikiPath,
  pageHref,
  publicHref,
  readPublishState,
  readTags,
  sanitizeFolderPath,
  sha256Bytes,
  sha256Text,
  truncate,
} from "../content/paths";
import { captureRemoteBaseline, errorPageRecord, pendingPageRecord, syncedPageRecord } from "../storage/records";
import { buildDocumentIdentity, legacyDocumentIdentity, migrateLegacyFrontmatter, type WikiNoteMeta } from "../types";
import type { AssetRecord, DocumentIdentity, PageRecord, SyncItemResult, SyncReport, WikiSyncSettings } from "../types";
import { buildSyncReport } from "../types";
import { blockedConflictResult, planMessage } from "./executor";
import { baselineFromRecord, decideSync } from "./planner";
import { hashRemoteSnapshot, remoteSnapshotFromPage, remoteSnapshotFromWrite } from "./remote-hash";
import { conflictPaths } from "./targets";

const FORMAT_VERSION = 2;
const MAX_ASSET_BYTES = 10 * 1024 * 1024;

marked.use({ gfm: true, breaks: false });

export interface SyncStore {
  records: Record<string, PageRecord>;
  assets: Record<string, AssetRecord>;
  persist(): Promise<void>;
}

export async function syncFiles(
  app: App,
  settings: WikiSyncSettings,
  store: SyncStore,
  files: TFile[],
): Promise<SyncReport> {
  const startedAt = Date.now();
  const client = new WikiJsClient(settings.baseUrl, settings.apiToken);
  const site = await resolveSite(client, settings);
  const siteId = site.id;
  const items: SyncItemResult[] = [];
  let ignored = 0;

  const jobs: Array<{
    file: TFile;
    frontmatter: FrontMatterCache | undefined;
    meta: WikiNoteMeta;
    wikiPath: string;
    locale: string;
    remappedFrom?: string;
  }> = [];

  for (const file of files) {
    const frontmatter = await readFrontmatter(app, file);
    const meta = migrateLegacyFrontmatter(frontmatter as Record<string, unknown> | undefined);
    const wikiPath = normalizeWikiPath(meta.path ?? "");
    if (!wikiPath) {
      ignored += 1;
      continue;
    }
    const requestedLocale = meta.locale || settings.locale.trim() || "";
    const resolvedLocale = resolveWikiLocale(requestedLocale, site.locales);
    jobs.push({
      file,
      frontmatter,
      meta,
      wikiPath,
      locale: resolvedLocale.locale,
      remappedFrom: resolvedLocale.remappedFrom,
    });
  }

  const blocked = conflictPaths(
    jobs.map((job) => ({
      localPath: job.file.path,
      siteId,
      remotePath: job.wikiPath,
      locale: job.locale,
    })),
  );

  for (const job of jobs) {
    const duplicate = blocked.get(job.file.path);
    if (duplicate) {
      const result = blockedConflictResult(job.file.path, job.wikiPath, duplicate.localPaths);
      store.records[job.file.path] = pendingPageRecord({
        previous: store.records[job.file.path],
        identity: identityFor(job.meta, job.file.path, job.wikiPath, job.locale),
        localPath: job.file.path,
        siteId,
        remotePath: job.wikiPath,
        status: "conflict",
        message: result.message ?? "路径冲突",
      });
      await store.persist();
      items.push(result);
      continue;
    }
    items.push(await syncOne(app, client, settings, store, site, job));
  }

  return buildSyncReport(startedAt, ignored, items);
}

async function resolveSite(client: WikiJsClient, settings: WikiSyncSettings): Promise<WikiSite> {
  const site = await client.getSite(settings.siteId.trim() || "current");
  if (!settings.siteId.trim()) settings.siteId = site.id;
  return site;
}

async function syncOne(
  app: App,
  client: WikiJsClient,
  settings: WikiSyncSettings,
  store: SyncStore,
  site: WikiSite,
  job: {
    file: TFile;
    frontmatter: FrontMatterCache | undefined;
    meta: WikiNoteMeta;
    wikiPath: string;
    locale: string;
    remappedFrom?: string;
  },
): Promise<SyncItemResult> {
  const { file, meta, wikiPath, locale } = job;
  const siteId = site.id;
  const identity = identityFor(meta, file.path, wikiPath, locale);
  try {
    if (wikiPath.length > 255) {
      throw new Error("wikiPath 超过 255 个字符");
    }

    const source = await app.vault.read(file);
    const body = stripFrontmatter(source, app, file);
    const title = truncate(meta.title || file.basename, 255);
    const description = truncate(meta.description || "", 255);
    const tags = readTags(meta.tags);
    const publishState = readPublishState(meta.publishState, undefined, settings.publishState);
    const assetHashes = await hashReferencedAssets(app, file);
    const contentHash = await sha256Text(
      JSON.stringify({
        version: FORMAT_VERSION,
        wikiPath,
        title,
        description,
        locale,
        publishState,
        tags: tags?.tags ?? null,
        body,
        assetHashes,
      }),
    );

    const existing = store.records[file.path];
    const baseline = baselineFromRecord(existing, siteId);
    const remote = await loadRemotePage(client, siteId, existing, wikiPath, locale);
    const remoteSnapshot = remote ? remoteSnapshotFromPage(remote) : null;
    const remoteHash = remoteSnapshot ? await hashRemoteSnapshot(remoteSnapshot) : null;
    const plan = decideSync({
      identity,
      localPath: file.path,
      remotePath: wikiPath,
      localHash: contentHash,
      remoteHash,
      remoteExists: Boolean(remote),
      baseline,
    });

    const warnings: string[] = [];
    if (job.remappedFrom) {
      warnings.push(`语言 ${job.remappedFrom} 未在站点启用，已改写成 ${locale}。网站只显示已启用的语言`);
    }
    if (tags?.rejected.length) {
      warnings.push(`已忽略不符合 Wiki.js 规则的标签：${tags.rejected.join("、")}`);
    }

    if (plan.action === "skip") {
      if (plan.reason === "legacy-baseline-capture" && existing && remote && remoteHash) {
        store.records[file.path] = captureRemoteBaseline({
          previous: existing,
          siteId,
          remotePath: remote.path || wikiPath,
          remotePageId: remote.id,
          remoteHash,
          capturedAt: Date.now(),
        });
        await store.persist();
      }
      return {
        localPath: file.path,
        wikiPath,
        action: "skipped",
        message: planMessage(plan, warnings),
      };
    }

    if (plan.action === "remote-changed" || plan.action === "conflict" || plan.action === "adopt") {
      const message = planMessage(plan, warnings);
      store.records[file.path] = pendingPageRecord({
        previous: existing,
        identity,
        localPath: file.path,
        siteId,
        remotePath: wikiPath,
        remotePageId: remote?.id,
        remoteHash: remoteHash ?? undefined,
        status: plan.action === "remote-changed" ? "remote-changed" : "conflict",
        message,
      });
      await store.persist();
      return {
        localPath: file.path,
        wikiPath,
        action: plan.action === "adopt" ? "adopted" : plan.action,
        message,
      };
    }

    if (plan.action === "error") {
      throw new Error(planMessage(plan, warnings) || "同步决策失败");
    }

    const transformed = await transformMarkdown(
      body,
      (target, heading, embed) => resolveWikiLink(app, client, settings, store, siteId, file, locale, target, heading, embed),
      (href, embed) => resolveMarkdownLink(app, client, settings, store, siteId, file, locale, href, embed),
    );
    warnings.push(...transformed.warnings);

    const html = await marked.parse(transformed.markdown);
    const page: PageWrite = {
      path: wikiPath,
      title,
      editor: "markdown",
      content: transformed.markdown,
      render: typeof html === "string" ? html : String(html),
      description,
      locale,
      publishState,
    };
    if (tags) page.tags = tags.tags;

    const saved = await executeWrite(client, siteId, plan.action, remote, page, wikiPath, locale);
    if (settings.queueServerRender) {
      try {
        await client.queueRender(siteId, saved.page.id);
      } catch (error) {
        if (!(error instanceof WikiHttpError) || error.status !== 503) {
          warnings.push(`服务器重新渲染未排队：${errorMessage(error)}`);
        }
      }
    }

    const writtenHash = await hashRemoteSnapshot(remoteSnapshotFromWrite(page, saved.page.path || wikiPath));
    store.records[file.path] = syncedPageRecord({
      previous: existing,
      identity,
      localPath: file.path,
      siteId,
      remotePath: saved.page.path || wikiPath,
      remotePageId: saved.page.id,
      localHash: contentHash,
      remoteHash: writtenHash,
      syncedAt: Date.now(),
    });
    await store.persist();

    return {
      localPath: file.path,
      wikiPath: saved.page.path || wikiPath,
      action: saved.created ? "created" : "updated",
      message: [`网站地址 ${publicPagePath(saved.page.path || wikiPath, locale, site.locales)}`, planMessage(plan), ...warnings].filter(Boolean).join("；"),
    };
  } catch (error) {
    const message = errorMessage(error);
    const previous = store.records[file.path];
    store.records[file.path] = errorPageRecord({
      previous,
      identity,
      localPath: file.path,
      siteId,
      remotePath: wikiPath,
      message,
    });
    await store.persist();
    return { localPath: file.path, wikiPath, action: "error", message };
  }
}

function identityFor(meta: WikiNoteMeta, localPath: string, remotePath: string, locale: string): DocumentIdentity {
  return (
    buildDocumentIdentity({ ...meta, path: remotePath, locale: meta.locale || locale }, locale) ??
    legacyDocumentIdentity(localPath, remotePath)
  );
}

async function loadRemotePage(
  client: WikiJsClient,
  siteId: string,
  existing: PageRecord | undefined,
  wikiPath: string,
  locale: string,
): Promise<WikiPage | null> {
  const storedId = existing?.siteId === siteId ? existing.remotePageId : undefined;
  if (storedId) {
    try {
      return await client.getPage(siteId, storedId);
    } catch (error) {
      if (!(error instanceof WikiHttpError) || error.status !== 404) throw error;
    }
  }

  const found = await client.findPage(siteId, wikiPath, locale);
  if (!found) return null;
  try {
    return await client.getPage(siteId, found.id);
  } catch (error) {
    if (error instanceof WikiHttpError && error.status === 404) return found;
    throw error;
  }
}

async function executeWrite(
  client: WikiJsClient,
  siteId: string,
  action: "create" | "update",
  remote: WikiPage | null,
  page: PageWrite,
  wikiPath: string,
  locale: string,
): Promise<{ page: WikiPage; created: boolean }> {
  if (action === "update") {
    const pageId = remote?.id;
    if (!pageId) throw new Error("没有可更新的远端页面，已取消写入");
    return { page: await client.updatePage(siteId, pageId, page), created: false };
  }

  try {
    return { page: await client.createPage(siteId, page), created: true };
  } catch (error) {
    if (!(error instanceof WikiHttpError) || (error.status !== 409 && error.status !== 400)) throw error;
    const again = await client.findPage(siteId, wikiPath, locale);
    if (again) {
      throw new Error("Wiki.js 上已有此路径的页面，且没有可靠同步基线，未覆盖");
    }
    throw error;
  }
}

async function resolveWikiLink(
  app: App,
  client: WikiJsClient,
  settings: WikiSyncSettings,
  store: SyncStore,
  siteId: string,
  source: TFile,
  locale: string,
  target: string,
  heading: string | undefined,
  embed: boolean,
): Promise<LinkResolution> {
  const dest = app.metadataCache.getFirstLinkpathDest(target, source.path);
  if (!dest) {
    return { warning: `${source.path}：找不到 [[${target}]]` };
  }
  if (dest.extension === "md") {
    const link = await pageLink(app, locale, dest, heading);
    if (embed && link.href) {
      link.warning = link.warning
        ? `${link.warning}；未展开嵌入 ![[${target}]]`
        : `${source.path}：未展开嵌入 ![[${target}]]，已改成页面链接`;
    }
    return link;
  }
  return uploadLinkedFile(app, client, settings, store, siteId, source, locale, dest, embed);
}

async function resolveMarkdownLink(
  app: App,
  client: WikiJsClient,
  settings: WikiSyncSettings,
  store: SyncStore,
  siteId: string,
  source: TFile,
  locale: string,
  href: string,
  embed: boolean,
): Promise<LinkResolution | undefined> {
  if (!isLocalHref(href)) return undefined;
  const decoded = stripHeading(safeDecode(href));
  const dest = app.metadataCache.getFirstLinkpathDest(decoded.path, source.path);
  if (!dest) {
    return { warning: `${source.path}：找不到本地链接 ${href}` };
  }
  if (dest.extension === "md") return pageLink(app, locale, dest, decoded.heading);
  return uploadLinkedFile(app, client, settings, store, siteId, source, locale, dest, embed);
}

async function pageLink(app: App, locale: string, dest: TFile, heading?: string): Promise<LinkResolution> {
  const frontmatter = app.metadataCache.getFileCache(dest)?.frontmatter;
  const wikiPath = normalizeWikiPath(asString(frontmatter?.wikiPath) ?? "");
  if (!wikiPath) {
    return { warning: `${dest.path} 没有 wikiPath，内部链接保持原样` };
  }
  const targetLocale = asString(frontmatter?.wikiLocale) || locale;
  return { href: pageHref(targetLocale, wikiPath, heading), label: asString(frontmatter?.wikiTitle) || dest.basename };
}

async function uploadLinkedFile(
  app: App,
  client: WikiJsClient,
  settings: WikiSyncSettings,
  store: SyncStore,
  siteId: string,
  source: TFile,
  locale: string,
  dest: TFile,
  embed: boolean,
): Promise<LinkResolution> {
  if (dest.stat.size > MAX_ASSET_BYTES) {
    return { warning: `${source.path}：${dest.name} 超过 10 MB，未上传` };
  }

  const bytes = await app.vault.readBinary(dest);
  const hash = await sha256Bytes(bytes);
  const cached = store.assets[dest.path];
  if (cached?.siteId === siteId && cached.hash === hash) {
    return { href: publicHref(locale, cached.folderPath, cached.fileName), label: dest.basename };
  }

  const folderPath = sanitizeFolderPath(
    [settings.assetFolder.trim() || "attachments", dest.parent?.path === "/" ? "" : dest.parent?.path ?? ""]
      .filter((segment) => Boolean(segment))
      .join("/"),
  );
  const asset = await client.uploadAsset(siteId, dest.name, bytes, mimeType(dest.name), folderPath, locale);
  store.assets[dest.path] = {
    localPath: dest.path,
    siteId,
    assetId: asset.id,
    folderPath: asset.folderPath ?? folderPath,
    fileName: asset.fileName,
    hash,
    lastUploadTime: Date.now(),
  };
  await store.persist();
  return {
    href: publicHref(locale, asset.folderPath ?? folderPath, asset.fileName),
    label: embed ? "" : dest.basename,
  };
}

async function hashReferencedAssets(app: App, source: TFile): Promise<Record<string, string>> {
  const hashes: Record<string, string> = {};
  const cache = app.metadataCache.getFileCache(source);
  const links = [...(cache?.embeds ?? []), ...(cache?.links ?? [])];
  for (const link of links) {
    const dest = app.metadataCache.getFirstLinkpathDest(link.link.split("#")[0], source.path);
    if (!dest || dest.extension === "md" || dest.stat.size > MAX_ASSET_BYTES) continue;
    if (hashes[dest.path]) continue;
    hashes[dest.path] = await sha256Bytes(await app.vault.readBinary(dest));
  }
  return hashes;
}

function stripFrontmatter(source: string, app: App, file: TFile): string {
  const position = app.metadataCache.getFileCache(file)?.frontmatterPosition;
  if (position) return source.slice(position.end.offset).replace(/^\r?\n/, "");
  return source.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "");
}

async function readFrontmatter(app: App, file: TFile): Promise<FrontMatterCache | undefined> {
  const cached = app.metadataCache.getFileCache(file)?.frontmatter;
  if (cached) return cached;
  const source = await app.vault.read(file);
  const match = source.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) return undefined;
  try {
    const parsed = parseYaml(match[1]);
    if (parsed && typeof parsed === "object") return parsed as FrontMatterCache;
  } catch {
    return undefined;
  }
  return undefined;
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
