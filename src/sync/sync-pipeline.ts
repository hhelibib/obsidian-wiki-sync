import { resolveDocumentIdentity, type ResolveIdentityInput } from "../identity/identity-resolver";
import type { IdentityResolution } from "../identity/document-identity";
import { evaluateSyncVersionGate, type UnifiedVersionGateInput, type UnifiedVersionGateResult } from "./version-gate";
import { analyzeConflict } from "./conflict-analyzer";
import type { ConflictAnalysis, ConflictAnalyzeInput } from "./conflict-model";

export interface SyncPipelineContext {
  identity: IdentityResolution;
  versionGate: UnifiedVersionGateResult;
  conflict?: ConflictAnalysis;
}

/**
 * Shared decision steps for Push/Pull/batch (ISSUE-090-044).
 * Pure planning — no I/O. Orchestrator runs writes via sync-transaction.
 */
export function planSyncPipeline(input: {
  identity: ResolveIdentityInput;
  version: UnifiedVersionGateInput;
  conflict?: ConflictAnalyzeInput;
}): SyncPipelineContext & { blocked: boolean; blockReason?: string } {
  const identity = resolveDocumentIdentity(input.identity);
  if (identity.status === "ambiguous" || identity.status === "conflict") {
    return {
      identity,
      versionGate: {
        ok: false,
        code: "claim-required",
        message: identity.message,
        direction: input.version.direction,
      },
      blocked: true,
      blockReason: identity.message,
    };
  }
  // Pull must not auto-claim path-only pages. Push may continue after minting documentId upstream.
  if (identity.status === "unclaimed" && input.version.direction === "pull") {
    return {
      identity,
      versionGate: {
        ok: false,
        code: "claim-required",
        message: identity.message,
        direction: input.version.direction,
      },
      blocked: true,
      blockReason: identity.message,
    };
  }

  // Prefer resolved identity versions when caller omitted them
  const versionInput: UnifiedVersionGateInput = {
    ...input.version,
    localVersion: input.version.localVersion ?? identity.identity?.versionCode,
    scope: {
      ...input.version.scope,
      documentId: identity.identity?.documentId || input.version.scope.documentId,
      pageKey: identity.identity?.pageKey || input.version.scope.pageKey,
      locale: identity.identity?.locale || input.version.scope.locale,
      siteId: identity.identity?.siteId || input.version.scope.siteId,
    },
  };

  if (identity.status === "needs-version-initialization") {
    const versionGate = evaluateSyncVersionGate({
      ...versionInput,
      localVersion: versionInput.localVersion,
      remoteVersion: versionInput.remoteVersion,
    });
    // Still run gate for downgrade protection when one side has a version
    if (!versionInput.localVersion?.trim() && !versionInput.remoteVersion?.trim()) {
      return {
        identity,
        versionGate: {
          ok: false,
          code: "needs-version-initialization",
          message: identity.message,
          direction: input.version.direction,
          needsVersionInitialization: true,
        },
        blocked: true,
        blockReason: identity.message,
      };
    }
    if (!versionGate.ok) {
      return { identity, versionGate, blocked: true, blockReason: versionGate.message };
    }
  }

  const versionGate = evaluateSyncVersionGate(versionInput);
  if (!versionGate.ok) {
    return { identity, versionGate, blocked: true, blockReason: versionGate.message };
  }

  let conflict: ConflictAnalysis | undefined;
  if (input.conflict) {
    conflict = analyzeConflict(input.conflict);
    const unsafeDirectionalOverwrite =
      (input.version.direction === "push" && (conflict.outcome === "remote-only" || conflict.outcome === "non-overlapping")) ||
      (input.version.direction === "pull" && (conflict.outcome === "local-only" || conflict.outcome === "non-overlapping"));
    if (!conflict.canAutoApply || unsafeDirectionalOverwrite) {
      return {
        identity,
        versionGate,
        conflict,
        blocked: true,
        blockReason: unsafeDirectionalOverwrite
          ? `conflict outcome=${conflict.outcome}; refusing directional overwrite until a reviewed merge is applied`
          : conflict.message,
      };
    }
  }

  return { identity, versionGate, conflict, blocked: false };
}
