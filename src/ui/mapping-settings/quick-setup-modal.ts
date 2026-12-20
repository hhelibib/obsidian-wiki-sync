import { Modal, Notice, TFile, type App } from "obsidian";
import { WikiJsClient } from "../../api/wiki-client";
import { MappingConfigStore } from "../../storage/mapping-config-store";
import type { MappingConfigV2 } from "../../types/mapping-v2";
import type { WikiSyncSettings } from "../../types";

export interface QuickSetupHost {
  app: App;
  settings: WikiSyncSettings;
  persist(): Promise<void>;
  setApiToken(value: string): Promise<void>;
}

export class QuickSetupModal extends Modal {
  constructor(private readonly host: QuickSetupHost) { super(host.app); }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl("h2", { text: "快速连接 Wiki.js" });
    contentEl.createEl("p", { text: "连接一次并选择同步文件夹，后续写作可直接从当前笔记发布。" });
    const base = contentEl.createEl("input", { type: "url" });
    base.value = this.host.settings.baseUrl;
    base.placeholder = "https://wiki.example.com";
    base.addClass("wiki-sync-quick-input");
    const token = contentEl.createEl("input", { type: "password" });
    token.value = this.host.settings.apiToken;
    token.placeholder = "个人访问令牌";
    token.autocomplete = "off";
    token.addClass("wiki-sync-quick-input");
    const connect = contentEl.createEl("button", { text: "检测连接并载入站点" });
    const siteSelect = contentEl.createEl("select");
    siteSelect.addClass("wiki-sync-quick-input");
    const localRoot = contentEl.createEl("input", { type: "text" });
    localRoot.placeholder = "本地文件夹，例如 Notes";
    localRoot.value = this.suggestLocalRoot();
    localRoot.addClass("wiki-sync-quick-input");
    const remoteRoot = contentEl.createEl("input", { type: "text" });
    remoteRoot.placeholder = "Wiki 根路径，例如 /notes";
    remoteRoot.value = "/notes";
    remoteRoot.addClass("wiki-sync-quick-input");
    const save = contentEl.createEl("button", { text: "保存并完成" });
    save.disabled = true;
    const status = contentEl.createEl("p", { cls: "wiki-sync-muted" });
    connect.addEventListener("click", async () => {
      connect.disabled = true;
      try {
        const url = base.value.trim().replace(/\/+$/, "");
        const personalToken = token.value.trim();
        if (!url || !personalToken) throw new Error("请填写 Wiki.js 地址和个人访问令牌");
        const client = new WikiJsClient(url, personalToken);
        const sites = await client.listSites();
        if (!sites.length) throw new Error("令牌没有可用站点权限");
        siteSelect.empty();
        for (const site of sites) siteSelect.createEl("option", { text: site.title || site.hostname || site.id, value: site.id });
        const chosen = sites[0];
        siteSelect.value = chosen.id;
        const primary = chosen.locales?.primary || chosen.locales?.active?.[0] || "";
        this.host.settings.baseUrl = url;
        this.host.settings.siteId = chosen.id;
        this.host.settings.locale = primary;
        await this.host.setApiToken(personalToken);
        await this.host.persist();
        siteSelect.addEventListener("change", () => {
          const selected = sites.find((site) => site.id === siteSelect.value);
          if (!selected) return;
          this.host.settings.siteId = selected.id;
          this.host.settings.locale = selected.locales?.primary || selected.locales?.active?.[0] || "";
          void this.host.persist();
        });
        save.disabled = false;
        status.setText(`已连接 ${chosen.title || chosen.hostname || chosen.id}；默认语言 ${primary || "由站点决定"}。`);
      } catch (error) {
        status.setText(error instanceof Error ? error.message : String(error));
      } finally { connect.disabled = false; }
    });
    save.addEventListener("click", async () => {
      if (!this.host.settings.siteId) return;
      const config: MappingConfigV2 = {
        schemaVersion: 2,
        sites: [{
          siteId: this.host.settings.siteId,
          name: siteSelect.selectedOptions[0]?.textContent || this.host.settings.siteId,
          baseUrl: this.host.settings.baseUrl,
          ...(this.host.settings.locale ? { locale: this.host.settings.locale } : {}),
          mappings: [{
            mappingId: "default-notes",
            siteId: this.host.settings.siteId,
            localRoot: localRoot.value.trim(),
            remoteRoot: remoteRoot.value.trim(),
            ...(this.host.settings.locale ? { locale: this.host.settings.locale } : {}),
            enabled: true,
          }],
        }],
      };
      const store = new MappingConfigStore({
        exists: async (path) => Boolean(this.host.app.vault.getAbstractFileByPath(path)),
        read: async (path) => { const file = this.host.app.vault.getAbstractFileByPath(path); if (!(file instanceof TFile)) throw new Error(`missing ${path}`); return this.host.app.vault.read(file); },
        write: async (path, text) => {
          const file = this.host.app.vault.getAbstractFileByPath(path);
          if (file instanceof TFile) await this.host.app.vault.modify(file, text);
          else { if (!this.host.app.vault.getAbstractFileByPath(".wiki-sync")) await this.host.app.vault.createFolder(".wiki-sync"); await this.host.app.vault.create(path, text); }
        },
      }, { siteName: siteSelect.selectedOptions[0]?.textContent || this.host.settings.siteId, baseUrl: this.host.settings.baseUrl, defaultSiteId: this.host.settings.siteId });
      const loaded = await store.load();
      if (loaded.config) { status.setText("检测到已有映射配置。为避免覆盖，请在高级映射设置中调整。"); return; }
      const saved = await store.save(config);
      if (!saved.ok) { status.setText(saved.error); return; }
      new Notice("快速设置完成。现在可从当前笔记发布。");
      this.close();
    });
  }

  private suggestLocalRoot(): string {
    const paths = this.host.app.vault.getMarkdownFiles().map((file) => file.path.split("/").slice(0, -1)).filter((parts) => parts.length);
    if (!paths.length) return "Notes";
    const common: string[] = [];
    for (let i = 0; paths.every((parts) => parts[i] && parts[i] === paths[0][i]); i++) common.push(paths[0][i]);
    return common.join("/") || paths[0][0] || "Notes";
  }
}

export function openQuickSetup(host: QuickSetupHost): void { new QuickSetupModal(host).open(); }
