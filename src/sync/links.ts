import type { App, TFile } from "obsidian";
import { WikiHttpError, type WikiJsClient } from "../api/wiki-client";
import { assetMedia, lookupCachedAsset, retryOnTransientError, storeCachedAsset } from "../content/assets";
import { pageLinkFromFrontmatter } from "../content/links";
import { isLocalHref, stripHeading, transformMarkdown, type LinkResolution } from "../content/markdown";
import { extractMarkdownSection, stripMarkdownFrontmatter } from "../content/sections";
import { mimeType, publicHref, sanitizeFolderPath, sha256Bytes } from "../content/paths";
import type { AssetRecord, WikiSyncSettings } from "../types";

export interface AssetStore {
  assets: Record<string, AssetRecord>;
  persist(): Promise<void>;
}

export const MAX_ASSET_BYTES = 10 * 1024 * 1024;
const MAX_EMBED_DEPTH = 3;

export interface LinkContext {
  app: App;
  client?: WikiJsClient;
  settings: WikiSyncSettings;
  store: AssetStore;
  siteId: string;
  locale: string;
  allowUpload: boolean;
}

export async function resolveWikiLink(
  ctx: LinkContext,
  source: TFile,
  target: string,
  heading: string | undefined,
  embed: boolean,
  stack: string[] = [],
): Promise<LinkResolution> {
  const dest = ctx.app.metadataCache.getFirstLinkpathDest(target, source.path);
  if (!dest) {
    return { warning: `${source.path}：找不到 [[${target}]]` };
  }
  if (dest.extension === "md") {
    if (embed) return transcludeMarkdown(ctx, source, dest, target, heading, stack);
    return pageLinkFor(ctx, dest, heading);
  }
  return resolveAttachment(ctx, source, dest, embed);
}

export async function resolveMarkdownLink(
  ctx: LinkContext,
  source: TFile,
  href: string,
  embed: boolean,
  stack: string[] = [],
): Promise<LinkResolution | undefined> {
  if (!isLocalHref(href)) return undefined;
  const decoded = stripHeading(safeDecode(href));
  const dest = ctx.app.metadataCache.getFirstLinkpathDest(decoded.path, source.path);
  if (!dest) {
    return { warning: `${source.path}：找不到本地链接 ${href}` };
  }
  if (dest.extension === "md") {
    if (embed) return transcludeMarkdown(ctx, source, dest, dest.basename, decoded.heading, stack);
    return pageLinkFor(ctx, dest, decoded.heading);
  }
  return resolveAttachment(ctx, source, dest, embed);
}

function pageLinkFor(ctx: LinkContext, dest: TFile, heading?: string): LinkResolution {
  const frontmatter = ctx.app.metadataCache.getFileCache(dest)?.frontmatter as Record<string, unknown> | undefined;
  return pageLinkFromFrontmatter(frontmatter, dest.path, dest.basename, ctx.locale, heading);
}

async function transcludeMarkdown(
  ctx: LinkContext,
  source: TFile,
  dest: TFile,
  target: string,
  heading: string | undefined,
  stack: string[],
): Promise<LinkResolution> {
  const chain = [...stack, source.path];
  if (chain.includes(dest.path) || chain.length > MAX_EMBED_DEPTH) {
    const link = pageLinkFor(ctx, dest, heading);
    return {
      ...link,
      asPageLink: true,
      warning: `${source.path}：嵌入 ![[${target}]] 发生循环或层级过深，已改成页面链接`,
    };
  }

  const markdown = await ctx.app.vault.read(dest);
  const section = extractMarkdownSection(markdown, heading);
  if (section == null) {
    const link = pageLinkFor(ctx, dest, heading);
    return {
      ...link,
      asPageLink: true,
      warning: `${source.path}：找不到 ![[${target}]] 中的标题 ${heading}`,
    };
  }

  const body = section || stripMarkdownFrontmatter(markdown);
  const inner = await transformMarkdown(
    body,
    (innerTarget, innerHeading, innerEmbed) => resolveWikiLink(ctx, dest, innerTarget, innerHeading, innerEmbed, chain),
    (innerHref, innerEmbed) => resolveMarkdownLink(ctx, dest, innerHref, innerEmbed, chain),
  );
  if (inner.errors.length) {
    return { failed: true, warning: inner.errors.join("；") };
  }
  return {
    transclusion: inner.markdown,
    warning: inner.warnings.length ? inner.warnings.join("；") : undefined,
  };
}

async function resolveAttachment(ctx: LinkContext, source: TFile, dest: TFile, _embed: boolean): Promise<LinkResolution> {
  const media = assetMedia(dest.name);
  if (dest.stat.size > MAX_ASSET_BYTES) {
    return { failed: true, warning: `${source.path}：${dest.name} 超过 10 MB，未上传` };
  }

  const folderPath = plannedAssetFolder(ctx, dest);

  if (!ctx.allowUpload) {
    return {
      href: publicHref(ctx.locale, folderPath, dest.name),
      label: dest.basename,
      media,
    };
  }
  if (!ctx.client) {
    return { failed: true, warning: `${source.path}：无法上传 ${dest.name}` };
  }

  const bytes = await ctx.app.vault.readBinary(dest);
  const hash = await sha256Bytes(bytes);
  const destination = { folderPath, fileName: dest.name, locale: ctx.locale };
  const cached = lookupCachedAsset(ctx.store.assets, ctx.siteId, dest.path, hash, destination);
  if (cached) {
    return {
      href: publicHref(ctx.locale, cached.folderPath, cached.fileName),
      label: dest.basename,
      media,
    };
  }

  try {
    const asset = await retryOnTransientError(() =>
      ctx.client!.uploadAsset(ctx.siteId, dest.name, bytes, mimeType(dest.name), folderPath, ctx.locale),
    );
    storeCachedAsset(ctx.store.assets, {
      localPath: dest.path,
      siteId: ctx.siteId,
      assetId: asset.id,
      folderPath: asset.folderPath ?? folderPath,
      fileName: asset.fileName,
      locale: ctx.locale,
      hash,
      lastUploadTime: Date.now(),
    });
    await ctx.store.persist();
    return {
      href: publicHref(ctx.locale, asset.folderPath ?? folderPath, asset.fileName),
      label: dest.basename,
      media,
    };
  } catch (error) {
    if (error instanceof WikiHttpError && (error.status === 401 || error.status === 403)) {
      return { failed: true, warning: `${source.path}：上传 ${dest.name} 失败：${error.message}` };
    }
    const message = error instanceof Error ? error.message : String(error);
    return { failed: true, warning: `${source.path}：上传 ${dest.name} 失败：${message}` };
  }
}

export function plannedAssetFolder(ctx: Pick<LinkContext, "settings">, dest: { parent?: { path: string } | null }): string {
  return sanitizeFolderPath(
    [ctx.settings.assetFolder.trim() || "attachments", dest.parent?.path === "/" ? "" : dest.parent?.path ?? ""]
      .filter((segment) => Boolean(segment))
      .join("/"),
  );
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
