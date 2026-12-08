/**
 * Vault attachment / embed upload for live v2 Push (parity with legacy transformMarkdown).
 */
import type { TFile } from "obsidian";
import { publishBlockedReason, transformMarkdown } from "../content/markdown";
import { splitFrontmatter } from "../metadata/frontmatter-parser";
import type { WikiJsClient } from "../api/wiki-client";
import type { AssetRecord, WikiSyncSettings } from "../types";
import { resolveMarkdownLink, resolveWikiLink, type AssetStore, type LinkContext } from "./links";

export interface PrepareAssetsInput {
  markdown: string;
  file: TFile;
  app: LinkContext["app"];
  client: WikiJsClient;
  settings: WikiSyncSettings;
  assets: Record<string, AssetRecord>;
  persist: () => Promise<void>;
  siteId: string;
  locale: string;
  allowUpload?: boolean;
}

export type PrepareAssetsResult =
  | { ok: true; markdown: string; warnings: string[] }
  | { ok: false; message: string; warnings: string[] };

/**
 * Rewrite vault wikilinks/embeds in the note body and upload attachments when allowUpload.
 * Frontmatter fence is preserved; only the body is transformed (legacy engine parity).
 */
export async function preparePushMarkdownWithVaultAssets(
  input: PrepareAssetsInput,
): Promise<PrepareAssetsResult> {
  const split = splitFrontmatter(input.markdown);
  const body = split.body;
  const store: AssetStore = {
    assets: input.assets,
    persist: input.persist,
  };
  const linkCtx: LinkContext = {
    app: input.app,
    client: input.client,
    settings: input.settings,
    store,
    siteId: input.siteId,
    locale: input.locale,
    allowUpload: input.allowUpload !== false,
  };
  const transformed = await transformMarkdown(
    body,
    (target, heading, embed) => resolveWikiLink(linkCtx, input.file, target, heading, embed),
    (href, embed) => resolveMarkdownLink(linkCtx, input.file, href, embed),
  );
  const blocked = publishBlockedReason(transformed);
  if (blocked) {
    return { ok: false, message: blocked, warnings: transformed.warnings };
  }

  let markdown: string;
  if (split.fenceMatched) {
    const fenceEnd = input.markdown.indexOf(split.body);
    const head = fenceEnd >= 0 ? input.markdown.slice(0, fenceEnd) : rebuildFence(input.markdown, split.body);
    markdown = `${head}${transformed.markdown}`;
  } else {
    markdown = transformed.markdown;
  }
  return { ok: true, markdown, warnings: transformed.warnings };
}

function rebuildFence(original: string, body: string): string {
  const idx = original.lastIndexOf(body);
  if (idx >= 0) return original.slice(0, idx);
  const match = original.match(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n)?/);
  return match ? match[0] : "";
}
