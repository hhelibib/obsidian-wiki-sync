import { ButtonComponent, ItemView, Notice, WorkspaceLeaf } from "obsidian";
import type { DocumentManifest, VersionStatus } from "../types/documents";
import type { VersionPublishOutcome } from "../documents/publish";
import type { LoadedDocumentManifest } from "../documents/vault";
import { FormModal } from "./form-modal";
import type WikiSyncPlugin from "../main";

export const VERSION_VIEW_TYPE = "wiki-sync-versions-view";

const STATUS_LABEL: Record<VersionStatus, string> = {
  draft: "草稿",
  active: "现行",
  maintenance: "维护",
  deprecated: "弃用",
  archived: "归档",
};

export class VersionView extends ItemView {
  constructor(
    leaf: WorkspaceLeaf,
    private readonly plugin: WikiSyncPlugin,
  ) {
    super(leaf);
  }

  getViewType(): string {
    return VERSION_VIEW_TYPE;
  }

  getDisplayText(): string {
    return "Wiki.js 版本管理";
  }

  getIcon(): string {
    return "layers";
  }

  async onOpen(): Promise<void> {
    await this.plugin.refreshDocuments();
    this.render();
  }

  render(): void {
    const root = this.contentEl;
    root.empty();
    root.addClass("wiki-sync-view");
    root.addClass("wiki-sync-version-view");
    root.createEl("h3", { text: "技术版本与多语言" });
    root.createEl("p", {
      cls: "wiki-sync-muted",
      text: "文档清单保存在库内 .wiki-sync/documents/，按版本和 Wiki.js 语言管理。归档不会删除历史内容；设为默认版本只会在发布成功后生效。推荐流程是：本地预览 → 个人令牌推送到 Wiki.js 草稿 → 审核 → 发布。Git / PR 只是可选扩展，不是发布的唯一路径。",
    });

    const actions = root.createDiv({ cls: "wiki-sync-actions" });
    this.button(actions, "刷新", () => this.plugin.refreshDocuments().then(() => this.render()));
    this.button(actions, "新建文档集", () => this.promptCreateDocument());
    this.button(actions, "新建版本", () => this.promptCreateVersion());
    this.button(actions, "复制版本", () => this.promptCopyVersion());

    const manifests = this.plugin.documentManifests;
    if (manifests.length === 0) {
      root.createEl("p", {
        cls: "wiki-sync-muted",
        text: "还没有文档清单。可以新建一个文档集，或在 .wiki-sync/documents/ 下添加 YAML。",
      });
      this.renderOutcome(root, this.plugin.lastVersionOutcome);
      return;
    }

    for (const loaded of manifests) {
      this.renderDocument(root, loaded);
    }
    this.renderOutcome(root, this.plugin.lastVersionOutcome);
  }

  private renderDocument(root: HTMLElement, loaded: LoadedDocumentManifest): void {
    const manifest = loaded.manifest;
    const section = root.createDiv({ cls: "wiki-sync-document" });
    const heading = section.createDiv({ cls: "wiki-sync-conversion-heading" });
    heading.createEl("h4", { text: manifest.title ? `${manifest.title}（${manifest.documentId}）` : manifest.documentId });
    heading.createSpan({
      cls: "wiki-sync-muted",
      text: `默认版本 ${manifest.defaultVersion ?? "未设置"}${manifest.pendingDefaultVersion && manifest.pendingDefaultVersion !== manifest.defaultVersion ? ` · 待切换 ${manifest.pendingDefaultVersion}` : ""}`,
    });
    section.createEl("p", {
      cls: "wiki-sync-muted",
      text: `语言：${manifest.locales.join("、") || "未设置"} · 源语言：${manifest.sourceLocale ?? "未设置"} · ${loaded.path}`,
    });

    if (manifest.versions.length === 0) {
      section.createEl("p", { cls: "wiki-sync-muted", text: "还没有技术版本。" });
      return;
    }

    for (const version of manifest.versions) {
      const box = section.createDiv({ cls: "wiki-sync-version-card" });
      const title = box.createDiv({ cls: "wiki-sync-conversion-heading" });
      title.createEl("strong", {
        text: `版本 ${version.id} · ${STATUS_LABEL[version.status]}${manifest.defaultVersion === version.id ? " · 默认" : ""}`,
      });
      title.createSpan({
        cls: "wiki-sync-muted",
        text: version.copiedFrom ? `复制自 ${version.copiedFrom}` : `${version.pages.length} 个页面`,
      });

      const table = box.createEl("table", { cls: "wiki-sync-preview-table" });
      const head = table.createEl("thead").createEl("tr");
      for (const column of ["语言", "发布状态", "翻译", "页面"]) {
        head.createEl("th", { text: column });
      }
      const body = table.createEl("tbody");
      const locales = unique([...manifest.locales, ...Object.keys(version.locales)]);
      for (const locale of locales) {
        const state = version.locales[locale];
        const pageCount = version.pages.filter((page) => page.locales[locale]).length;
        const tr = body.createEl("tr");
        tr.createEl("td", { text: locale });
        tr.createEl("td", { text: publishLabel(state?.publishStatus) });
        tr.createEl("td", {
          cls: state?.stale ? "wiki-sync-error" : undefined,
          text: state?.stale ? `过期${state.sourceLocale ? `（源 ${state.sourceLocale}）` : ""}` : "最新",
        });
        tr.createEl("td", { text: String(pageCount) });
      }

      const latest = this.plugin.reviewBatches.find(
        (batch) => batch.documentId === manifest.documentId && batch.versionId === version.id,
      );
      if (latest) {
        const reviewedAt = latest.reviewedAt ? ` · 批准于 ${new Date(latest.reviewedAt).toLocaleString()}` : "";
        box.createEl("p", {
          cls: latest.stale ? "wiki-sync-error" : "wiki-sync-muted",
          text: `审核：${reviewLabel(latest.status)}${latest.stale ? " · 已过期，需重新提交" : ""} · 提交人 ${latest.requestedBy?.name ?? "未知"}${latest.reviewedBy ? ` · 审核人 ${latest.reviewedBy.name}` : ""}${reviewedAt}`,
        });
        if (latest.stale && latest.staleReason) {
          box.createEl("p", { cls: "wiki-sync-error", text: latest.staleReason });
        }
      }
      const row = box.createDiv({ cls: "wiki-sync-actions" });
      this.button(row, "提交审核", () => this.plugin.submitVersionReview(manifest.documentId, version.id));
      if (latest?.status === "pending-review") {
        this.button(row, "批准", () => this.plugin.decideVersionReview(latest.id, "approved"));
        this.button(row, "驳回", () => this.plugin.decideVersionReview(latest.id, "rejected"));
      }
      this.button(row, "发布此版本", () => this.promptPublish(manifest, version.id));
      this.button(row, "移除缺失页面", () => this.plugin.removeMissingDocumentPages(manifest.documentId, version.id));
      this.button(row, "更改状态", () => this.promptStatus(manifest.documentId, version.id, version.status));
    }
  }

  private renderOutcome(root: HTMLElement, outcome: VersionPublishOutcome | null): void {
    const section = root.createDiv({ cls: "wiki-sync-preview" });
    section.createEl("h4", { text: "版本发布结果" });
    if (!outcome) {
      section.createEl("p", {
        cls: "wiki-sync-muted",
        text: "还没有按版本发布。发布失败时不会提前切换默认版本。",
      });
      return;
    }
    const counts = outcome.counts;
    section.createEl("p", {
      text: `${outcome.documentId} / ${outcome.versionId}：${outcome.success ? "发布成功" : "发布未完全成功"}。默认版本 ${outcome.defaultVersion ?? "未设置"}${outcome.defaultVersionSwitched ? "（已切换）" : outcome.pendingDefaultVersion ? `（未切换，仍待 ${outcome.pendingDefaultVersion}）` : ""}`,
    });
    if (counts) {
      section.createEl("p", {
        cls: "wiki-sync-muted",
        text: `预期 ${counts.expected}，找到 ${counts.found}，尝试 ${counts.attempted}，成功 ${counts.succeeded}，失败 ${counts.failed}，缺失 ${counts.missing}，未尝试 ${counts.notAttempted}`,
      });
    }
    if (outcome.missingFiles?.length) {
      section.createEl("p", {
        cls: "wiki-sync-error",
        text: `缺失页面：${outcome.missingFiles.join("、")}`,
      });
    }
    const table = section.createEl("table", { cls: "wiki-sync-preview-table" });
    const head = table.createEl("thead").createEl("tr");
    for (const column of ["语言", "已发布", "冲突", "失败", "状态"]) {
      head.createEl("th", { text: column });
    }
    const body = table.createEl("tbody");
    for (const locale of outcome.locales) {
      const tr = body.createEl("tr", { cls: locale.publishStatus === "failed" ? "wiki-sync-preview-conflict" : undefined });
      tr.createEl("td", { text: locale.locale });
      tr.createEl("td", { text: String(locale.published) });
      tr.createEl("td", { text: String(locale.conflicts) });
      tr.createEl("td", { text: String(locale.failed) });
      tr.createEl("td", { text: `${publishLabel(locale.publishStatus)}${locale.stale ? " · 翻译过期" : ""}` });
    }
  }

  private promptCreateDocument(): void {
    new FormModal(this.app, "新建文档集", [
      { key: "documentId", label: "文档 ID", placeholder: "kotlin" },
      { key: "title", label: "标题", placeholder: "Kotlin" },
      { key: "sourceLocale", label: "源语言", value: "zh-CN" },
      { key: "locales", label: "语言（逗号分隔）", value: "zh-CN, en" },
    ], async (values) => {
      await this.plugin.createDocumentCollection({
        documentId: String(values.documentId ?? ""),
        title: String(values.title ?? ""),
        sourceLocale: String(values.sourceLocale ?? ""),
        locales: String(values.locales ?? "").split(/[,，]/),
      });
      this.render();
    }).open();
  }

  private promptCreateVersion(): void {
    const documentId = this.plugin.documentManifests[0]?.manifest.documentId ?? "";
    new FormModal(this.app, "新建版本", [
      { key: "documentId", label: "文档 ID", value: documentId },
      { key: "versionId", label: "新版本号", placeholder: "2.3" },
      { key: "localRoot", label: "本地根目录（可选）", placeholder: "docs/kotlin/2.3" },
      { key: "remoteRoot", label: "Wiki 根路径（可选）", placeholder: "kotlin/2.3" },
    ], async (values) => {
      await this.plugin.createDocumentVersion(String(values.documentId ?? ""), {
        versionId: String(values.versionId ?? ""),
        localRoot: String(values.localRoot ?? "") || undefined,
        remoteRoot: String(values.remoteRoot ?? "") || undefined,
      });
      this.render();
    }).open();
  }

  private promptCopyVersion(): void {
    const first = this.plugin.documentManifests[0]?.manifest;
    new FormModal(this.app, "复制版本", [
      { key: "documentId", label: "文档 ID", value: first?.documentId ?? "" },
      { key: "sourceVersion", label: "源版本", value: first?.defaultVersion ?? first?.versions[0]?.id ?? "" },
      { key: "targetVersion", label: "新版本号", placeholder: "2.3" },
    ], async (values) => {
      await this.plugin.copyDocumentVersion(
        String(values.documentId ?? ""),
        String(values.sourceVersion ?? ""),
        String(values.targetVersion ?? ""),
      );
      this.render();
    }).open();
  }

  private promptPublish(manifest: DocumentManifest, versionId: string): void {
    new FormModal(this.app, `发布 ${manifest.documentId} ${versionId}`, [
      { key: "locales", label: "语言（留空表示全部）", placeholder: manifest.locales.join(", ") },
      { key: "setAsDefault", label: "成功后设为默认版本", type: "toggle", value: "false" },
    ], async (values) => {
      const locales = String(values.locales ?? "")
        .split(/[,，]/)
        .map((item) => item.trim())
        .filter(Boolean);
      await this.plugin.publishDocumentVersion(manifest.documentId, versionId, {
        locales: locales.length > 0 ? locales : undefined,
        setAsDefault: Boolean(values.setAsDefault),
      });
      this.render();
    }).open();
  }

  private promptStatus(documentId: string, versionId: string, current: VersionStatus): void {
    new FormModal(this.app, `更改 ${versionId} 状态（当前 ${STATUS_LABEL[current]}）`, [
      { key: "status", label: "新状态", placeholder: "draft / active / maintenance / deprecated / archived" },
    ], async (values) => {
      await this.plugin.changeVersionStatus(documentId, versionId, String(values.status ?? ""));
      this.render();
    }).open();
  }

  private button(parent: HTMLElement, text: string, onClick: () => void): void {
    new ButtonComponent(parent).setButtonText(text).onClick(() => {
      void Promise.resolve(onClick()).catch((error) => {
        new Notice(error instanceof Error ? error.message : String(error));
      });
    });
  }
}

function publishLabel(status: string | undefined): string {
  switch (status) {
    case "published":
      return "已发布";
    case "draft":
      return "草稿";
    case "failed":
      return "失败";
    default:
      return "未发布";
  }
}

function unique(values: string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}

function reviewLabel(status: string): string {
  switch (status) {
    case "pending-review":
      return "待审核";
    case "approved":
      return "已批准";
    case "rejected":
      return "已驳回";
    case "published":
      return "已发布";
    default:
      return status;
  }
}
