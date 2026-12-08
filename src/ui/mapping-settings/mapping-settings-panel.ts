/**
 * ISSUE-090-050 — MappingConfigV2 settings panel (Obsidian Setting style).
 */
import { Notice, Setting, TFile, type App } from "obsidian";
import type { MappingConfigV2 } from "../../types/mapping-v2";
import { MAPPING_CONFIG_PATHS } from "../../mapping/vault";
import { MappingConfigStore } from "../../storage/mapping-config-store";
import {
  addMapping,
  addSite,
  emptyMappingConfigV2,
  loadMappingEditorFromYaml,
  removeMapping,
  removeSite,
  serializeDraft,
  setMappingEnabled,
  updateMapping,
  updateSite,
  validateDraft,
} from "./mapping-editor-model";

export interface MappingSettingsHost {
  app: App;
  settings: { siteId: string; baseUrl: string; locale: string };
}

/**
 * Render multi-site / multi-mapping editor into a settings container.
 * Saves to `.wiki-sync/config.yaml` only when validation passes.
 */
export function renderMappingSettingsPanel(container: HTMLElement, host: MappingSettingsHost): void {
  const root = container.createDiv({ cls: "wiki-sync-mapping-settings" });
  root.createEl("h3", { text: "映射配置（schema v2）" });
  root.createEl("p", {
    cls: "wiki-sync-muted",
    text: "管理多站点与多目录映射。保存前会校验重叠、碰撞与非法路径；非法配置不会覆盖磁盘上的有效文件。",
  });

  const statusEl = root.createEl("p", { cls: "wiki-sync-muted", text: "加载中…" });
  const listEl = root.createDiv({ cls: "wiki-sync-mapping-list" });
  const issuesEl = root.createDiv({ cls: "wiki-sync-error" });

  let draft: MappingConfigV2 = emptyMappingConfigV2();
  let configPath: string = MAPPING_CONFIG_PATHS[0];
  let dirty = false;

  const refreshIssues = (): void => {
    const check = validateDraft(draft);
    issuesEl.empty();
    if (!check.ok) {
      for (const issue of check.issues) {
        issuesEl.createEl("div", { text: issue });
      }
    }
  };

  const renderList = (): void => {
    listEl.empty();
    if (!draft.sites.length) {
      listEl.createEl("p", { cls: "wiki-sync-muted", text: "尚无站点。请添加站点后再配置映射。" });
    }
    for (const site of draft.sites) {
      const siteCard = listEl.createDiv({ cls: "wiki-sync-mapping-site" });
      siteCard.createEl("h4", { text: `${site.name} (${site.siteId})` });

      new Setting(siteCard)
        .setName("站点名称")
        .addText((text) =>
          text.setValue(site.name).onChange((value) => {
            draft = updateSite(draft, site.siteId, { name: value });
            dirty = true;
            refreshIssues();
          }),
        );

      new Setting(siteCard)
        .setName("Base URL")
        .addText((text) =>
          text.setValue(site.baseUrl).onChange((value) => {
            draft = updateSite(draft, site.siteId, { baseUrl: value });
            dirty = true;
            refreshIssues();
          }),
        );

      new Setting(siteCard)
        .setName("默认 Locale")
        .addText((text) =>
          text.setValue(site.locale ?? "").onChange((value) => {
            draft = updateSite(draft, site.siteId, { locale: value });
            dirty = true;
            refreshIssues();
          }),
        );

      for (const mapping of site.mappings) {
        const mapCard = siteCard.createDiv({ cls: "wiki-sync-mapping-row" });
        mapCard.createEl("div", {
          cls: "wiki-sync-muted",
          text: `映射 ${mapping.mappingId}${mapping.enabled ? "" : "（已禁用）"}`,
        });

        new Setting(mapCard)
          .setName("mappingId")
          .addText((text) =>
            text.setValue(mapping.mappingId).onChange((value) => {
              draft = updateMapping(draft, site.siteId, mapping.mappingId, { mappingId: value });
              dirty = true;
              refreshIssues();
              renderList();
            }),
          );

        new Setting(mapCard)
          .setName("本地根目录")
          .addText((text) =>
            text.setValue(mapping.localRoot).onChange((value) => {
              draft = updateMapping(draft, site.siteId, mapping.mappingId, { localRoot: value });
              dirty = true;
              refreshIssues();
            }),
          );

        new Setting(mapCard)
          .setName("远端根路径")
          .addText((text) =>
            text.setValue(mapping.remoteRoot).onChange((value) => {
              draft = updateMapping(draft, site.siteId, mapping.mappingId, { remoteRoot: value });
              dirty = true;
              refreshIssues();
            }),
          );

        new Setting(mapCard)
          .setName("Locale 覆盖")
          .addText((text) =>
            text.setValue(mapping.locale ?? "").onChange((value) => {
              draft = updateMapping(draft, site.siteId, mapping.mappingId, { locale: value });
              dirty = true;
              refreshIssues();
            }),
          );

        new Setting(mapCard)
          .setName("启用")
          .addToggle((toggle) =>
            toggle.setValue(mapping.enabled).onChange((value) => {
              draft = setMappingEnabled(draft, site.siteId, mapping.mappingId, value);
              dirty = true;
              refreshIssues();
              renderList();
            }),
          );

        new Setting(mapCard).addButton((btn) =>
          btn.setButtonText("删除映射").setWarning().onClick(() => {
            draft = removeMapping(draft, site.siteId, mapping.mappingId);
            dirty = true;
            refreshIssues();
            renderList();
          }),
        );
      }

      new Setting(siteCard)
        .setName("添加映射")
        .addButton((btn) =>
          btn.setButtonText("新增映射").onClick(() => {
            const id = `map-${site.mappings.length + 1}`;
            draft = addMapping(draft, site.siteId, {
              mappingId: id,
              localRoot: "notes",
              remoteRoot: "/notes",
              locale: site.locale,
              enabled: true,
            });
            dirty = true;
            refreshIssues();
            renderList();
          }),
        );

      new Setting(siteCard).addButton((btn) =>
        btn.setButtonText("删除站点").setWarning().onClick(() => {
          draft = removeSite(draft, site.siteId);
          dirty = true;
          refreshIssues();
          renderList();
        }),
      );
    }
  };

  const load = async (): Promise<void> => {
    try {
      let text = "";
      let found = false;
      for (const path of MAPPING_CONFIG_PATHS) {
        const file = host.app.vault.getAbstractFileByPath(path);
        if (file instanceof TFile) {
          text = await host.app.vault.read(file);
          configPath = path;
          found = true;
          break;
        }
      }
      if (!found || !text.trim()) {
        draft = emptyMappingConfigV2();
        if (host.settings.siteId || host.settings.baseUrl) {
          draft = addSite(draft, {
            siteId: host.settings.siteId || "default-site",
            name: host.settings.siteId || "default-site",
            baseUrl: host.settings.baseUrl || "https://example.invalid",
            locale: host.settings.locale || undefined,
            mappings: [],
          });
        }
        statusEl.setText(found ? `已打开空配置：${configPath}` : `未找到配置，将保存到 ${configPath}`);
      } else {
        const loaded = loadMappingEditorFromYaml(text, {
          siteName: host.settings.siteId || undefined,
          baseUrl: host.settings.baseUrl || undefined,
          defaultSiteId: host.settings.siteId || undefined,
        });
        if (!loaded.ok || !loaded.config) {
          statusEl.setText(`加载失败：${loaded.message ?? "unknown"}（未覆盖草稿）`);
          draft = emptyMappingConfigV2();
        } else {
          draft = loaded.config;
          statusEl.setText(
            loaded.alreadyV2
              ? `已加载 v2：${configPath}`
              : `已从 v1 迁移预览（未写盘）：${configPath}`,
          );
        }
      }
      dirty = false;
      refreshIssues();
      renderList();
    } catch (error) {
      statusEl.setText(error instanceof Error ? error.message : String(error));
    }
  };

  new Setting(root)
    .setName("站点")
    .setDesc("新增站点后可为该站点添加多条本地→远端映射。")
    .addButton((btn) =>
      btn.setButtonText("添加站点").onClick(() => {
        const id = `site-${draft.sites.length + 1}`;
        draft = addSite(draft, {
          siteId: id,
          name: id,
          baseUrl: host.settings.baseUrl || "https://example.invalid",
          locale: host.settings.locale || undefined,
          mappings: [],
        });
        dirty = true;
        refreshIssues();
        renderList();
      }),
    );

  new Setting(root)
    .setName("保存映射配置")
    .setDesc("仅在校验通过时写入 .wiki-sync/config.yaml（schemaVersion: 2）。")
    .addButton((btn) =>
      btn
        .setButtonText("保存")
        .setCta()
        .onClick(async () => {
          const serialized = serializeDraft(draft);
          if (!serialized.ok) {
            new Notice(`无法保存：${serialized.issues.join("; ")}`);
            refreshIssues();
            return;
          }
          try {
            const store = new MappingConfigStore(
              {
                exists: async (path) => Boolean(host.app.vault.getAbstractFileByPath(path)),
                read: async (path) => {
                  const f = host.app.vault.getAbstractFileByPath(path);
                  if (!(f instanceof TFile)) throw new Error(`missing ${path}`);
                  return host.app.vault.read(f);
                },
                write: async (path, text) => {
                  const f = host.app.vault.getAbstractFileByPath(path);
                  if (f instanceof TFile) {
                    await host.app.vault.modify(f, text);
                    return;
                  }
                  const folder = path.split("/").slice(0, -1).join("/");
                  if (folder && !host.app.vault.getAbstractFileByPath(folder)) {
                    await host.app.vault.createFolder(folder);
                  }
                  await host.app.vault.create(path, text);
                },
              },
              {
                siteName: host.settings.siteId,
                baseUrl: host.settings.baseUrl,
                defaultSiteId: host.settings.siteId,
              },
            );
            await store.load();
            const saved = await store.save(draft);
            if (!saved.ok) {
              new Notice(`无法保存：${saved.error}`);
              refreshIssues();
              return;
            }
            dirty = false;
            statusEl.setText(`已保存：${configPath}`);
            new Notice(`映射配置已保存到 ${configPath}`);
          } catch (error) {
            new Notice(error instanceof Error ? error.message : String(error));
          }
        }),
    )
    .addButton((btn) =>
      btn.setButtonText("重新加载").onClick(() => {
        if (dirty && !confirm("有未保存更改，确定重新加载？")) return;
        void load();
      }),
    );

  void load();
}

export { validateDraft, serializeDraft, loadMappingEditorFromYaml };
