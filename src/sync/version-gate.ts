/**
 * Unified VersionGate facade (ISSUE-090-041).
 * Wraps existing strict SemVer gates so Push/Pull/batch share one entry.
 * Does not forge default versions.
 */
import {
  evaluatePullVersionGate,
  evaluatePushVersionGate,
  parseVersionCode,
  type VersionGateDecision,
  type VersionGateScope,
} from "../documents/version-code";

export type SyncDirection = "push" | "pull";

export type UnifiedVersionGateCode =
  | "invalid-local"
  | "invalid-remote"
  | "missing-remote"
  | "missing-local"
  | "claim-required"
  | "downgrade-blocked"
  | "silent-upgrade-blocked"
  | "scope-mismatch"
  | "needs-version-initialization";

export type UnifiedVersionGateResult =
  | { ok: true; relation: Extract<VersionGateDecision, { ok: true }>["relation"]; direction: SyncDirection }
  | {
      ok: false;
      code: UnifiedVersionGateCode;
      message: string;
      direction: SyncDirection;
      needsVersionInitialization?: boolean;
    };

export interface UnifiedVersionGateInput {
  direction: SyncDirection;
  localVersion?: string | null;
  remoteVersion?: string | null;
  scope: VersionGateScope;
  remoteScope?: VersionGateScope;
  remoteExists?: boolean;
  localFileExists?: boolean;
}

export function evaluateSyncVersionGate(input: UnifiedVersionGateInput): UnifiedVersionGateResult {
  const localMissing = !input.localVersion?.trim();
  const remoteMissing = !input.remoteVersion?.trim();

  if (input.direction === "push" && localMissing) {
    return {
      ok: false,
      code: "needs-version-initialization",
      message: "local versionCode is missing; refusing to forge a default version",
      direction: "push",
      needsVersionInitialization: true,
    };
  }

  if (input.direction === "pull" && remoteMissing && (input.localFileExists || !localMissing)) {
    return {
      ok: false,
      code: "needs-version-initialization",
      message: "remote versionCode is missing; refusing to forge a default version",
      direction: "pull",
      needsVersionInitialization: true,
    };
  }

  const decision =
    input.direction === "push"
      ? evaluatePushVersionGate({
          localVersion: input.localVersion,
          remoteVersion: input.remoteVersion,
          scope: input.scope,
          remoteScope: input.remoteScope,
          remoteExists: input.remoteExists,
        })
      : evaluatePullVersionGate({
          localVersion: input.localVersion,
          remoteVersion: input.remoteVersion,
          scope: input.scope,
          remoteScope: input.remoteScope,
          localFileExists: input.localFileExists,
        });

  if (decision.ok) {
    return { ok: true, relation: decision.relation, direction: input.direction };
  }

  const needsInit =
    decision.code === "missing-remote" ||
    decision.code === "missing-local" ||
    decision.code === "claim-required";

  return {
    ok: false,
    code: decision.code,
    message: decision.message,
    direction: input.direction,
    ...(needsInit ? { needsVersionInitialization: true } : {}),
  };
}

export {
  evaluatePushVersionGate,
  evaluatePullVersionGate,
  parseVersionCode,
  type VersionGateDecision,
  type VersionGateScope,
};
