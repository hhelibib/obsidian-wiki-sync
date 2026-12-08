/**
 * Pure helpers for v2 orchestrated push prep (no Obsidian runtime import).
 */
import { applyPluginPropertyFill, planPluginPropertyFillFromMarkdown } from "../metadata/metadata-migration";

export function prepareMarkdownForOrchestratedPush(
  markdown: string,
  opts: { mappedRemotePath?: string; locale?: string },
): { ok: true; markdown: string } | { ok: false; message: string } {
  const fill = planPluginPropertyFillFromMarkdown(markdown, {
    mappedRemotePath: opts.mappedRemotePath,
    remote: {},
    defaults: { locale: opts.locale, publishState: "published" },
  });
  if (fill.flags.wikiNamespaceConflict) {
    return { ok: false, message: "wiki 命名空间冲突，已阻止推送" };
  }
  if (fill.flags.legacyPathMismatch && fill.flags.requiresConfirmation) {
    return {
      ok: false,
      message: "legacyPathMismatch：旧 wikiPath 与映射路径不一致，请先运行 Frontmatter 迁移确认",
    };
  }
  if (fill.flags.needsVersionInitialization || !fill.wiki.versionCode) {
    return {
      ok: false,
      message: "versionCode 缺失（needsVersionInitialization），拒绝伪造默认版本",
    };
  }

  let next = markdown;
  if (!fill.wiki.documentId) {
    const id = `doc_${randomId()}`;
    const withId = planPluginPropertyFillFromMarkdown(markdown, {
      mappedRemotePath: opts.mappedRemotePath,
      remote: {},
      defaults: { locale: opts.locale, publishState: "published", documentId: id },
    });
    const applied = applyPluginPropertyFill(markdown, withId);
    if (!applied.ok) return { ok: false, message: applied.reason };
    next = applied.markdown;
  } else if (fill.canAutoWrite) {
    const applied = applyPluginPropertyFill(markdown, fill);
    if (applied.ok) next = applied.markdown;
  }
  return { ok: true, markdown: next };
}

function randomId(): string {
  try {
    const c = globalThis.crypto as Crypto | undefined;
    if (c?.randomUUID) return c.randomUUID().replace(/-/g, "").slice(0, 16);
  } catch {
    /* ignore */
  }
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

