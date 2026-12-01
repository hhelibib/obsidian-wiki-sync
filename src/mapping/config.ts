import { parse } from "yaml";
import type { MappingRule, MappingStrategy, WikiMappingConfig } from "../types";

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
  if (raw == null) return { strategy: "same", rules: [] };
  if (!isRecord(raw)) throw new Error("wiki-sync config 必须是映射");

  return {
    strategy: readStrategy(raw.strategy, "same"),
    ...(optionalString(raw.siteId) ? { siteId: optionalString(raw.siteId) } : {}),
    ...(optionalString(raw.defaultLocale) ? { defaultLocale: optionalString(raw.defaultLocale) } : {}),
    ...(optionalString(raw.remotePrefix) ? { remotePrefix: optionalString(raw.remotePrefix) } : {}),
    rules: readRules(raw.rules),
  };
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
  const siteId = optionalString(value.siteId);
  const locale = optionalString(value.locale);
  const remotePrefix = optionalString(value.remotePrefix);
  if (siteId) rule.siteId = siteId;
  if (locale) rule.locale = locale;
  if (remotePrefix) rule.remotePrefix = remotePrefix;
  return rule;
}

function readStrategy(value: unknown, fallback?: MappingStrategy): MappingStrategy {
  if ((value == null || value === "") && fallback) return fallback;
  const text = typeof value === "string" ? value.trim() : "";
  if (STRATEGIES.has(text as MappingStrategy)) return text as MappingStrategy;
  throw new Error(`wiki-sync config 的 strategy 只能是 same、separate 或 hybrid`);
}

function optionalString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
