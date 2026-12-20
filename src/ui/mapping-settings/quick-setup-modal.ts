import { Modal, Notice, TFile, type App } from "obsidian";
import { WikiJsClient, type WikiSite } from "../../api/wiki-client";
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
    contentEl.createEl("h2", { text: "快速设置" });
    contentEl.createEl("p", { text: "连接 Wiki.js 后确认同步范围，就可以回到写作。" });

    const stepOne = contentEl.createDiv({ cls: "wiki-sync-setup-step" });
    stepOne.createEl("h3", { text: "1. 连接 Wiki.js" });
    const base = stepOne.createEl("input", { type: "url", attr: { "aria-label": "Wiki.js 地址" } });
    base.value = this.host.settings.baseUrl;
    base.placeholder = "https://wiki.example.com";
    base.addClass("wiki-sync-quick-input");
    const token = stepOne.createEl("input", { type: "password", attr: { "aria-label": "个人访问令牌" } });
    token.value = this.host.settings.apiToken;
    token.placeholder = "个人访问令牌";
    token.autocomplete = "off";
    token.addClass("wiki-sync-quick-input");
    const connect = stepOne.createEl("button", { text: "连接并继续" });
    const status = stepOne.createEl("p", { cls: "wiki-sync-muted" });

    const stepTwo = contentEl.createDiv({ cls: "wiki-sync-setup-step" });
    stepTwo.addClass("wiki-sync-hidden");
    stepTwo.createEl("h3", { text: "2. 确认同步范围" });
    const siteSummary = stepTwo.createEl("p", { cls: "wiki-sync-setup-summary" });
    const rangeSummary = stepTwo.createEl("p", { cls: "wiki-sync-setup-summary" });
    const examples = stepTwo.createEl("ul", { cls: "wiki-sync-setup-examples" });
    const advanced = stepTwo.createEl("details", { cls: "wiki-sync-setup-advanced" });
    advanced.createEl("summary", { text: "修改同步范围（可选）" });
    const siteSelect = advanced.createEl("select");
    siteSelect.addClass("wiki-sync-quick-input");
    const localRoot = advanced.createEl("input", { type: "text", attr: { "aria-label": "本地文件夹" } });
    localRoot.value = this.suggestLocalRoot();
    localRoot.placeholder = "本地文件夹，例如 Notes";
    localRoot.addClass("wiki-sync-quick-input");
    const remoteRoot = advanced.createEl("input", { type: "text", attr: { "aria-label": "Wiki 根路径" } });
    remoteRoot.value = suggestRemoteRoot(localRoot.value);
    remoteRoot.placeholder = "默认与本地根目录同名，例如 /Notes";
    remoteRoot.addClass("wiki-sync-quick-input");
    const save = stepTwo.createEl("button", { text: "开始使用" });
    save.addClass("mod-cta");

    let sites: WikiSite[] = [];
    let client: WikiJsClient | undefined;
    let followsLocalRoot = true;
    const updatePreview = (): void => {
      rangeSummary.setText(`${localRoot.value.trim() || "（未选择本地文件夹）"} → ${remoteRoot.value.trim() || "（未填写 Wiki 路径）"}`);
      examples.empty();
      for (const file of this.host.app.vault.getMarkdownFiles().slice(0, 4)) {
        const root = localRoot.value.trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
        const normalizedFile = file.path.replace(/\\/g, "/");
        const relative = root && normalizedFile.startsWith(`${root}/`)
          ? normalizedFile.slice(root.length + 1)
          : root && normalizedFile !== root ? "" : normalizedFile;
        if (!relative) {
          examples.createEl("li", { text: `${file.path} → 不在所选本地文件夹内` });
          continue;
        }
        const page = relative.replace(/\.md$/i, "");
        const targetRoot = remoteRoot.value.trim().replace(/\\/g, "/").replace(/\/+$/, "");
        examples.createEl("li", { text: `${file.path} → ${targetRoot ? `${targetRoot}/` : "/"}${page}` });
      }
      if (!examples.children.length) examples.createEl("li", { text: "Vault 中还没有 Markdown 笔记；保存后可继续写作。" });
    };
    localRoot.addEventListener("input", () => {
      if (followsLocalRoot) remoteRoot.value = suggestRemoteRoot(localRoot.value);
      updatePreview();
    });
    remoteRoot.addEventListener("input", () => {
      followsLocalRoot = remoteRoot.value === suggestRemoteRoot(localRoot.value);
      updatePreview();
    });

    connect.addEventListener("click", async () => {
      connect.disabled = true;
      status.setText("正在检查连接…");
      try {
        const url = base.value.trim().replace(/\/+$/, "");
        const personalToken = token.value.trim();
        if (!url || !personalToken) throw new Error("请填写 Wiki.js 地址和个人访问令牌");
        client = new WikiJsClient(url, personalToken);
        sites = await client.listSites();
        if (!sites.length) throw new Error("令牌没有可用站点权限");
        siteSelect.empty();
        for (const site of sites) siteSelect.createEl("option", { text: site.title || site.hostname || site.id, value: site.id });
        const selected = sites.find((site) => site.id === this.host.settings.siteId) || sites[0];
        siteSelect.value = selected.id;
        this.host.settings.baseUrl = url;
        await this.host.setApiToken(personalToken);
        siteSummary.setText(`${selected.title || selected.hostname || selected.id} · ${selected.locales?.primary || selected.locales?.active?.[0] || "站点默认语言"}`);
        stepTwo.removeClass("wiki-sync-hidden");
        updatePreview();
        status.setText("连接成功。请确认这些笔记将发布到 Wiki 的位置。");
      } catch (error) {
        status.setText(error instanceof Error ? error.message : String(error));
      } finally { connect.disabled = false; }
    });

    save.addEventListener("click", async () => {
      const site = sites.find((candidate) => candidate.id === siteSelect.value);
      if (!site || !client) return;
      const locale = site.locales?.primary || site.locales?.active?.[0] || "";
      const config: MappingConfigV2 = {
        schemaVersion: 2,
        sites: [{
          siteId: site.id,
          name: site.title || site.hostname || site.id,
          baseUrl: this.host.settings.baseUrl,
          ...(locale ? { locale } : {}),
          mappings: [{ mappingId: "default-notes", siteId: site.id, localRoot: localRoot.value.trim(), remoteRoot: remoteRoot.value.trim(), ...(locale ? { locale } : {}), enabled: true }],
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
      }, { siteName: site.title || site.hostname || site.id, baseUrl: this.host.settings.baseUrl, defaultSiteId: site.id });
      const loaded = await store.load();
      if (loaded.config) { status.setText("检测到已有映射配置，未做更改。请在高级映射设置中调整。"); return; }
      const saved = await store.save(config);
      if (!saved.ok) { status.setText(saved.error); return; }
      this.host.settings.siteId = site.id;
      this.host.settings.locale = locale;
      await this.host.persist();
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

/** By default, keep the selected Vault root name as the Wiki.js root path. */
export function suggestRemoteRoot(localRoot: string): string {
  const normalized = localRoot.trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
  return normalized ? `/${normalized}` : "/";
}

export function openQuickSetup(host: QuickSetupHost): void { new QuickSetupModal(host).open(); }
