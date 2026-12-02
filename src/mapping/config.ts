import { parse } from "yaml";
import { DEFAULT_MAPPING_CONFIG, type DocumentCollection, type MappingRule, type MappingStrategy, type WikiMappingConfig } from "../types";

const STRATEGIES = new Set<MappingStrategy>(["same", "separate", "hybrid"]);

/** Parse `.wiki-sync/config.yaml` text. Does not touch the filesystem. */
export function parseMappingConfig(text: string): WikiMappingConfig {
  let raw: unknown;
  try {
    raw = parse(text);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`wiki-sync config YAML 无法解析：${message}`);
  }
  if (raw == null) return { ...DEFAULT_MAPPING_CONFIG, strategy: "same" };
  if (!isRecord(raw)) throw new Error("wiki-sync config 必须是映射");

  const siteId = optionalString(raw.siteId) ?? optionalString(raw.site);
  const defaultLocale = optionalString(raw.defaultLocale) ?? optionalString(raw.locale);
  const defaultVersion = optionalScalar(raw.defaultVersion) ?? optionalScalar(raw.version);
  const remotePrefix = optionalString(raw.remotePrefix);

  return {
    schemaVersion: readSchemaVersion(raw.schemaVersion),
    strategy: readStrategy(raw.strategy, "same"),
    ...(siteId ? { siteId } : {}),
    ...(defaultLocale ? { defaultLocale } : {}),
    ...(defaultVersion ? { defaultVersion } : {}),
    ...(remotePrefix ? { remotePrefix } : {}),
    documents: readDocuments(raw.documents),
    rules: readRules(raw.rules),
  };
}

function readDocuments(value: unknown): DocumentCollection[] {
  if (value == null) return [];
  if (!Array.isArray(value)) throw new Error("wiki-sync config 的 documents 必须是列表");
  return value.map((item, index) => readDocument(item, index));
}

function readDocument(value: unknown, index: number): DocumentCollection {
  if (!isRecord(value)) throw new Error(`wiki-sync config 第 ${index + 1} 个 documents 项不是映射`);
  const localRoot = optionalString(value.localRoot);
  if (!localRoot) throw new Error(`wiki-sync config 第 ${index + 1} 个 documents 项缺少 localRoot`);
  const document: DocumentCollection = { localRoot };
  if (value.strategy != null && value.strategy !== "") {
    document.strategy = readStrategy(value.strategy);
  }
  const siteId = optionalString(value.siteId) ?? optionalString(value.site);
  const locale = optionalString(value.locale);
  const version = optionalScalar(value.version);
  const remoteRoot = optionalString(value.remoteRoot);
  if (siteId) document.siteId = siteId;
  if (locale) document.locale = locale;
  if (version) document.version = version;
  if (remoteRoot) document.remoteRoot = remoteRoot;
  return document;
}

function readRules(value: unknown): MappingRule[] {
  if (value == null) return [];
  if (!Array.isArray(value)) throw new Error("wiki-sync config 的 rules 必须是列表");
  return value.map((item, index) => readRule(item, index));
}

function readRule(value: unknown, index: number): MappingRule {
  if (!isRecord(value)) throw new Error(`wiki-sync config 第 ${index + 1} 条规则不是映射`);
  const match = optionalString(value.match);
  if (!match) throw new Error(`wiki-sync config 第 ${index + 1} 条规则缺少 match`);
  if (value.strategy == null) throw new Error(`wiki-sync config 第 ${index + 1} 条规则缺少 strategy`);
  const rule: MappingRule = { match, strategy: readStrategy(value.strategy) };
  const siteId = optionalString(value.siteId) ?? optionalString(value.site);
  const locale = optionalString(value.locale);
  const version = optionalScalar(value.version);
  const remotePrefix = optionalString(value.remotePrefix);
  if (siteId) rule.siteId = siteId;
  if (locale) rule.locale = locale;
  if (version) rule.version = version;
  if (remotePrefix) rule.remotePrefix = remotePrefix;
  return rule;
}

function readStrategy(value: unknown, fallback?: MappingStrategy): MappingStrategy {
  if ((value == null || value === "") && fallback) return fallback;
  const text = typeof value === "string" ? value.trim() : "";
  if (STRATEGIES.has(text as MappingStrategy)) return text as MappingStrategy;
  throw new Error(`wiki-sync config 的 strategy 只能是 same、separate 或 hybrid`);
}

function readSchemaVersion(value: unknown): number {
  if (value == null || value === "") return 1;
  if (typeof value === "number" && Number.isInteger(value) && value > 0) return value;
  if (typeof value === "string" && /^\d+$/.test(value.trim())) {
    const parsed = Number(value.trim());
    if (parsed > 0) return parsed;
  }
  throw new Error("wiki-sync config 的 schemaVersion 必须是正整数");
}

function optionalString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function optionalScalar(value: unknown): string | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return optionalString(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
