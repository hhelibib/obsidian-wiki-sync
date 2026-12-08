import { Notice, TFile } from "obsidian";
import type { WikiSyncHost } from "./host";
import { FrontmatterMigrationModal } from "../ui/migration/frontmatter-migration-modal";
import { loadLivePathMapper } from "../sync/live-v2-sync";
import { MappingConfigStore } from "../storage/mapping-config-store";

export async function openFrontmatterMigration(plugin: WikiSyncHost): Promise<void> {
  const loaded = await loadLivePathMapper(plugin.app, plugin.settings);
  const mapper = "error" in loaded ? undefined : loaded.mapper;
  if ("error" in loaded) {
    new Notice(`映射加载警告：${loaded.error}（仍可预览无映射路径的旧字段）`);
  }
  new FrontmatterMigrationModal({
    app: plugin.app,
    pathMapper: mapper,
    siteId: plugin.settings.siteId,
  }).open();
}

export async function rollbackMappingConfig(plugin: WikiSyncHost): Promise<void> {
  const store = new MappingConfigStore(
    {
      exists: async (path) => Boolean(plugin.app.vault.getAbstractFileByPath(path)),
      read: async (path) => {
        const f = plugin.app.vault.getAbstractFileByPath(path);
        if (!(f instanceof TFile)) throw new Error(`missing ${path}`);
        return plugin.app.vault.read(f);
      },
      write: async (path, text) => {
        const f = plugin.app.vault.getAbstractFileByPath(path);
        if (f instanceof TFile) {
          await plugin.app.vault.modify(f, text);
          return;
        }
        const folder = path.split("/").slice(0, -1).join("/");
        if (folder && !plugin.app.vault.getAbstractFileByPath(folder)) {
          await plugin.app.vault.createFolder(folder);
        }
        await plugin.app.vault.create(path, text);
      },
    },
    {
      siteName: plugin.settings.siteId,
      baseUrl: plugin.settings.baseUrl,
      defaultSiteId: plugin.settings.siteId,
    },
  );
  await store.load();
  const result = await store.rollback();
  if (!result.ok) {
    new Notice(`回滚失败：${result.error}`);
    return;
  }
  new Notice("已从迁移快照回滚 .wiki-sync/config.yaml");
}
