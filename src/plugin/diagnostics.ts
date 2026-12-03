/**
 * Build a shareable diagnostic snapshot with tokens, JWTs, emails and other
 * secrets removed. Safe to write into the vault or attach to a bug report.
 */
const SECRET_KEY = /token|password|secret|authorization|apikey|api[_-]?key|bearer|jwt|cookie/i;
const JWT_LIKE = /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g;
const EMAIL_LIKE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

export interface DiagnosticInput {
  generatedAt?: number;
  pluginVersion: string;
  minAppVersion: string;
  appVersion?: string;
  settings: {
    baseUrl?: string;
    apiToken?: string;
    siteId?: string;
    locale?: string;
    publishState?: string;
    assetFolder?: string;
    queueServerRender?: boolean;
    requireReviewBeforeVersionPublish?: boolean;
    [key: string]: unknown;
  };
  recordCount: number;
  assetCount: number;
  historyCount: number;
  lastReport?: {
    created: number;
    updated: number;
    skipped: number;
    failed: number;
    conflicts: number;
    remoteChanged: number;
    adopted: number;
    ignored: number;
    operatorVerified?: boolean;
    operatorSource?: string;
  } | null;
  lastOperator?: { name?: string; userId?: string; email?: string } | null;
  mapping?: { hasConfig: boolean; error?: string };
  documents?: { documentId: string; versions: number; defaultVersion?: string }[];
  reviewBatchCount?: number;
}

export interface DiagnosticExport {
  generatedAt: number;
  pluginVersion: string;
  minAppVersion: string;
  appVersion?: string;
  settings: {
    baseUrlConfigured: boolean;
    baseUrlProtocol?: string;
    tokenConfigured: boolean;
    siteConfigured: boolean;
    locale: string;
    publishState: string;
    assetFolder: string;
    queueServerRender: boolean;
    requireReviewBeforeVersionPublish: boolean;
  };
  counts: {
    records: number;
    assets: number;
    history: number;
    reviewBatches: number;
    documents: number;
  };
  lastReport?: DiagnosticInput["lastReport"];
  lastOperator?: { name?: string; identified: boolean };
  mapping?: DiagnosticInput["mapping"];
  documents?: DiagnosticInput["documents"];
}

export function redactSecrets<T>(value: T): T {
  return redactValue(value) as T;
}

export function buildDiagnosticExport(input: DiagnosticInput): DiagnosticExport {
  const safe = redactSecrets(input);
  let protocol: string | undefined;
  try {
    if (input.settings.baseUrl) protocol = new URL(String(input.settings.baseUrl)).protocol.replace(":", "");
  } catch {
    protocol = input.settings.baseUrl ? "invalid" : undefined;
  }
  return {
    generatedAt: safe.generatedAt ?? Date.now(),
    pluginVersion: safe.pluginVersion,
    minAppVersion: safe.minAppVersion,
    appVersion: safe.appVersion,
    settings: {
      baseUrlConfigured: Boolean(input.settings.baseUrl && String(input.settings.baseUrl).trim()),
      baseUrlProtocol: protocol,
      tokenConfigured: Boolean(input.settings.apiToken && String(input.settings.apiToken).trim()),
      siteConfigured: Boolean(input.settings.siteId && String(input.settings.siteId).trim()),
      locale: String(safe.settings.locale ?? ""),
      publishState: String(safe.settings.publishState ?? ""),
      assetFolder: String(safe.settings.assetFolder ?? ""),
      queueServerRender: Boolean(safe.settings.queueServerRender),
      requireReviewBeforeVersionPublish: Boolean(safe.settings.requireReviewBeforeVersionPublish),
    },
    counts: {
      records: safe.recordCount,
      assets: safe.assetCount,
      history: safe.historyCount,
      reviewBatches: safe.reviewBatchCount ?? 0,
      documents: safe.documents?.length ?? 0,
    },
    lastReport: safe.lastReport ?? undefined,
    lastOperator: safe.lastOperator
      ? { name: safe.lastOperator.name, identified: Boolean(safe.lastOperator.name) }
      : undefined,
    mapping: safe.mapping,
    documents: safe.documents,
  };
}

export function renderDiagnosticMarkdown(snapshot: DiagnosticExport): string {
  const lines = [
    "# Wiki Sync 脱敏诊断",
    "",
    `生成时间：${new Date(snapshot.generatedAt).toISOString()}`,
    `插件版本：${snapshot.pluginVersion}`,
    `manifest.minAppVersion：${snapshot.minAppVersion}`,
    snapshot.appVersion ? `Obsidian 版本：${snapshot.appVersion}` : "",
    "",
    "## 设置（不含密钥与站点地址）",
    `- Wiki.js 地址已配置：${snapshot.settings.baseUrlConfigured}（协议 ${snapshot.settings.baseUrlProtocol ?? "无"}）`,
    `- 个人访问令牌已配置：${snapshot.settings.tokenConfigured}`,
    `- 站点已选择：${snapshot.settings.siteConfigured}`,
    `- 默认语言：${snapshot.settings.locale || "（空，将使用站点主语言）"}`,
    `- 默认发布状态：${snapshot.settings.publishState}`,
    `- 附件目录：${snapshot.settings.assetFolder}`,
    `- 排队服务器渲染：${snapshot.settings.queueServerRender}`,
    `- 版本发布前需要审核：${snapshot.settings.requireReviewBeforeVersionPublish}`,
    "",
    "## 计数",
    `- 同步记录：${snapshot.counts.records}`,
    `- 附件缓存：${snapshot.counts.assets}`,
    `- 同步历史：${snapshot.counts.history}`,
    `- 审核批次：${snapshot.counts.reviewBatches}`,
    `- 文档集：${snapshot.counts.documents}`,
  ];
  if (snapshot.mapping) {
    lines.push("", "## 目录映射", snapshot.mapping.hasConfig ? "- 已加载 `.wiki-sync/config.yaml`" : "- 未找到映射配置", snapshot.mapping.error ? `- 配置错误：${snapshot.mapping.error}` : "");
  }
  if (snapshot.documents?.length) {
    lines.push("", "## 文档集");
    for (const doc of snapshot.documents) {
      lines.push(`- ${doc.documentId}：${doc.versions} 个版本${doc.defaultVersion ? `，默认 ${doc.defaultVersion}` : ""}`);
    }
  }
  if (snapshot.lastReport) {
    const r = snapshot.lastReport;
    lines.push("", "## 最近一次同步", `- 新建 ${r.created}，更新 ${r.updated}，跳过 ${r.skipped}，冲突 ${r.conflicts}，远端已改 ${r.remoteChanged}，未覆盖 ${r.adopted}，失败 ${r.failed}，未设路径 ${r.ignored}`, `- 操作者验证：${r.operatorVerified ? "是" : "否"}（${r.operatorSource ?? "none"}）`);
  }
  if (snapshot.lastOperator) {
    lines.push("", `上次识别用户（仅供展示）：${snapshot.lastOperator.name ?? "未知"}`);
  }
  lines.push("", "本文件已去除令牌、Authorization、JWT、邮箱和站点 URL。不要再把 data.json 或密钥备份粘贴进来。");
  return lines.filter((line, index, all) => line !== "" || all[index - 1] !== "").join("\n") + "\n";
}

function redactValue(value: unknown): unknown {
  if (typeof value === "string") return redactString(value);
  if (Array.isArray(value)) return value.map(redactValue);
  if (!value || typeof value !== "object") return value;
  const output: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (SECRET_KEY.test(key)) {
      output[key] = entry ? "<redacted>" : entry;
      continue;
    }
    if (/^email$/i.test(key) && typeof entry === "string") {
      output[key] = "<redacted>";
      continue;
    }
    output[key] = redactValue(entry);
  }
  return output;
}

function redactString(value: string): string {
  return value.replace(JWT_LIKE, "<redacted-jwt>").replace(EMAIL_LIKE, "<redacted-email>");
}