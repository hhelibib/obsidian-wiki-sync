/**
 * Strict SemVer versionCode helpers (design 05 §6).
 * Comparison is only meaningful within the same siteId+documentId+pageKey+locale.
 */

export interface ParsedVersionCode {
  raw: string;
  major: number;
  minor: number;
  patch: number;
  prerelease: string[];
  build: string[];
}

const CORE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z.-]+))?(?:\+([0-9A-Za-z.-]+))?$/;

export function parseVersionCode(input: string | null | undefined): ParsedVersionCode | null {
  if (input == null) return null;
  const raw = String(input).trim();
  if (!raw) return null;
  const match = CORE.exec(raw);
  if (!match) return null;
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]);
  if (![major, minor, patch].every((n) => Number.isInteger(n) && n >= 0)) return null;
  const prerelease = match[4] ? match[4].split(".").filter(Boolean) : [];
  const build = match[5] ? match[5].split(".").filter(Boolean) : [];
  if (prerelease.some((part) => !isValidPrereleaseIdent(part))) return null;
  return { raw, major, minor, patch, prerelease, build };
}

/** Normalize legacy wiki.version values into SemVer when possible (e.g. "2" -> "2.0.0"). */
export function normalizeVersionCode(input: string | null | undefined): string | null {
  if (input == null) return null;
  const raw = String(input).trim();
  if (!raw) return null;
  const parsed = parseVersionCode(raw);
  if (parsed) return parsed.raw;
  if (/^(0|[1-9]\d*)$/.test(raw)) return `${raw}.0.0`;
  if (/^(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(raw)) return `${raw}.0`;
  return null;
}

export function isValidVersionCode(input: string | null | undefined): boolean {
  return parseVersionCode(input) != null;
}

/**
 * Compare two SemVer strings. Returns negative if a < b, 0 if equal, positive if a > b.
 * Invalid inputs throw — callers must gate first.
 */
export function compareVersionCode(a: string, b: string): number {
  const left = parseVersionCode(a);
  const right = parseVersionCode(b);
  if (!left || !right) {
    throw new Error(`无效 versionCode，无法比较：${JSON.stringify(a)} vs ${JSON.stringify(b)}`);
  }
  if (left.major !== right.major) return left.major - right.major;
  if (left.minor !== right.minor) return left.minor - right.minor;
  if (left.patch !== right.patch) return left.patch - right.patch;
  return comparePrerelease(left.prerelease, right.prerelease);
}

function comparePrerelease(a: string[], b: string[]): number {
  if (a.length === 0 && b.length === 0) return 0;
  if (a.length === 0) return 1;
  if (b.length === 0) return -1;
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) {
    if (i >= a.length) return -1;
    if (i >= b.length) return 1;
    const left = a[i];
    const right = b[i];
    const leftNum = /^\d+$/.test(left);
    const rightNum = /^\d+$/.test(right);
    if (leftNum && rightNum) {
      // Avoid Number precision loss: no-leading-zero digits compare by length then ASCII.
      if (left.length !== right.length) return left.length - right.length;
      if (left < right) return -1;
      if (left > right) return 1;
      continue;
    }
    if (leftNum && !rightNum) return -1;
    if (!leftNum && rightNum) return 1;
    // SemVer: ASCII order (code unit order matches for this charset).
    if (left < right) return -1;
    if (left > right) return 1;
  }
  return 0;
}

function isValidPrereleaseIdent(part: string): boolean {
  if (!part) return false;
  if (/^\d+$/.test(part)) return /^(?:0|[1-9]\d*)$/.test(part);
  return /^[0-9A-Za-z-]+$/.test(part);
}

export type VersionGateDecision =
  | { ok: true; relation: "equal" | "local-newer" | "remote-newer" | "local-only" | "remote-only" }
  | {
      ok: false;
      code:
        | "invalid-local"
        | "invalid-remote"
        | "missing-remote"
        | "missing-local"
        | "claim-required"
        | "downgrade-blocked"
        | "silent-upgrade-blocked"
        | "scope-mismatch";
      message: string;
    };

export interface VersionGateScope {
  siteId: string;
  documentId: string;
  pageKey: string;
  locale: string;
}

export function assertSameVersionScope(local: VersionGateScope, remote: VersionGateScope): string | null {
  if (local.siteId !== remote.siteId) return "siteId 不一致，拒绝跨站点比较版本";
  if (local.documentId !== remote.documentId) return "documentId 不一致，拒绝跨文档比较版本";
  if (local.pageKey !== remote.pageKey) return "pageKey 不一致，拒绝跨页面比较版本";
  if (local.locale !== remote.locale) return "locale 不一致，拒绝跨语言比较版本";
  return null;
}

/** Push gate: local must not be lower than remote; missing/invalid remote blocks auto overwrite. */
export function evaluatePushVersionGate(input: {
  localVersion: string | null | undefined;
  remoteVersion: string | null | undefined;
  scope: VersionGateScope;
  remoteScope?: VersionGateScope;
  /** When false (create path), missing remote version is allowed. */
  remoteExists?: boolean;
}): VersionGateDecision {
  if (input.remoteScope) {
    const mismatch = assertSameVersionScope(input.scope, input.remoteScope);
    if (mismatch) return { ok: false, code: "scope-mismatch", message: mismatch };
  }
  const local = parseVersionCode(input.localVersion ?? undefined);
  if (!local) {
    return { ok: false, code: "invalid-local", message: "本地 versionCode 无效，已阻止自动同步" };
  }
  const remoteExists = input.remoteExists !== false;
  if (remoteExists && (input.remoteVersion == null || String(input.remoteVersion).trim() === "")) {
    return { ok: false, code: "missing-remote", message: "远端无版本信息，已阻止自动覆盖；请先认领或迁移" };
  }
  if (!remoteExists) {
    return { ok: true, relation: "local-only" };
  }
  const remote = parseVersionCode(input.remoteVersion);
  if (!remote) {
    return { ok: false, code: "invalid-remote", message: "远端 versionCode 无效，已阻止自动同步" };
  }
  const cmp = compareVersionCode(local.raw, remote.raw);
  if (cmp < 0) {
    return {
      ok: false,
      code: "downgrade-blocked",
      message: `禁止低版本覆盖高版本（本地 ${local.raw} < 远端 ${remote.raw}）`,
    };
  }
  if (cmp === 0) return { ok: true, relation: "equal" };
  return { ok: true, relation: "local-newer" };
}

/**
 * Pull gate: never silently overwrite local identity/content based on remote version alone.
 * Lower remote cannot overwrite higher local; higher remote requires explicit upgrade/claim.
 */
export function evaluatePullVersionGate(input: {
  localVersion: string | null | undefined;
  remoteVersion: string | null | undefined;
  scope: VersionGateScope;
  remoteScope?: VersionGateScope;
  /**
   * When true, the local target file already exists. Missing/invalid local version
   * must block automatic overwrite (P1-03). Create-local paths pass false/omit.
   */
  localFileExists?: boolean;
}): VersionGateDecision {
  if (input.remoteScope) {
    const mismatch = assertSameVersionScope(input.scope, input.remoteScope);
    if (mismatch) return { ok: false, code: "scope-mismatch", message: mismatch };
  }
  const localRaw = input.localVersion?.trim();
  const remoteRaw = input.remoteVersion?.trim();
  const localExists = input.localFileExists === true;

  if (!localRaw && !remoteRaw) {
    if (localExists) {
      return {
        ok: false,
        code: "missing-local",
        message: "本地文件缺少 versionCode 且远端也无版本，已阻止自动覆盖；请先认领或迁移",
      };
    }
    return { ok: true, relation: "equal" };
  }

  if (!localRaw && remoteRaw) {
    const remote = parseVersionCode(remoteRaw);
    if (!remote) return { ok: false, code: "invalid-remote", message: "远端 versionCode 无效，已阻止自动拉取" };
    if (localExists) {
      return {
        ok: false,
        code: "claim-required",
        message: "本地文件无版本而远端有版本，已阻止静默覆盖；请走认领/迁移流程",
      };
    }
    return { ok: true, relation: "remote-only" };
  }

  const local = parseVersionCode(localRaw);
  if (!local) return { ok: false, code: "invalid-local", message: "本地 versionCode 无效，已阻止自动拉取" };
  if (!remoteRaw) {
    return { ok: false, code: "missing-remote", message: "远端无版本信息，已阻止自动覆盖本地文件" };
  }
  const remote = parseVersionCode(remoteRaw);
  if (!remote) return { ok: false, code: "invalid-remote", message: "远端 versionCode 无效，已阻止自动拉取" };
  const cmp = compareVersionCode(local.raw, remote.raw);
  if (cmp > 0) {
    return {
      ok: false,
      code: "downgrade-blocked",
      message: `远端低版本不能覆盖本地高版本（远端 ${remote.raw} < 本地 ${local.raw}）`,
    };
  }
  if (cmp < 0) {
    return {
      ok: false,
      code: "silent-upgrade-blocked",
      message: `远端高版本不能静默覆盖本地（远端 ${remote.raw} > 本地 ${local.raw}）；请走升级/切换/认领流程`,
    };
  }
  return { ok: true, relation: "equal" };
}
