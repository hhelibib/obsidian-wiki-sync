/**
 * Migrate legacy wiki.version into versionCode without writing remote pages.
 */
import { compareVersionCode, normalizeVersionCode, parseVersionCode } from "./version-code";

export type VersionMigrationStatus = "ok" | "normalized" | "conflict" | "needs-migration";

export interface VersionMigrationPreview {
  status: VersionMigrationStatus;
  versionCode?: string;
  legacyVersion?: string;
  message?: string;
}

export function previewVersionCodeMigration(input: {
  versionCode?: string | null;
  legacyVersion?: string | null;
}): VersionMigrationPreview {
  const codeRaw = input.versionCode?.trim() || "";
  const legacyRaw = input.legacyVersion?.trim() || "";
  const code = codeRaw ? normalizeVersionCode(codeRaw) : null;
  const legacy = legacyRaw ? normalizeVersionCode(legacyRaw) : null;

  if (code && legacy && code !== legacy) {
    try {
      if (compareVersionCode(code, legacy) !== 0) {
        return {
          status: "conflict",
          versionCode: code,
          legacyVersion: legacy,
          message: "versionCode 与旧 version 冲突",
        };
      }
    } catch {
      return { status: "conflict", message: "无法比较 versionCode 与旧 version" };
    }
  }
  if (codeRaw && code) {
    return {
      status: code === codeRaw ? "ok" : "normalized",
      versionCode: code,
      legacyVersion: legacyRaw || undefined,
    };
  }
  if (legacy) {
    return { status: "normalized", versionCode: legacy, legacyVersion: legacyRaw };
  }
  if (codeRaw || legacyRaw) {
    return {
      status: "needs-migration",
      legacyVersion: legacyRaw || codeRaw,
      message: "版本字段无法规范化",
    };
  }
  return { status: "needs-migration", message: "缺少版本字段" };
}

export function isVersionCodeReady(value: string | null | undefined): boolean {
  return Boolean(value && parseVersionCode(value));
}
