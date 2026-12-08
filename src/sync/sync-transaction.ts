import { withPageWriteLock } from "./write-lock";
import type { BaseSnapshotStore } from "../storage/base-snapshot-store";
import type { SyncBaseSnapshot } from "./base-snapshot";

export type SyncCommitPhase =
  | "planned"
  | "writing"
  | "written"
  | "base-committed"
  | "failed"
  | "rolled-back";

export interface SyncTransactionResult<TWrite = unknown> {
  phase: SyncCommitPhase;
  writeResult?: TWrite;
  base?: SyncBaseSnapshot;
  error?: string;
  /** True only when write succeeded AND base advanced (or base intentionally skipped). */
  fullySucceeded: boolean;
  recoverable: boolean;
}

export interface SyncTransactionInput<TWrite> {
  siteId: string;
  /** documentId preferred for lock; falls back to remote path/page id. */
  lockKey: string;
  /** Perform the side-effecting write (vault or Wiki.js). Throw/reject on failure. */
  write: () => Promise<TWrite>;
  /** Build the base snapshot only after write succeeds. */
  buildBaseSnapshot: (writeResult: TWrite) => Omit<SyncBaseSnapshot, "id">;
  baseStore: BaseSnapshotStore;
  /** When true, skip base commit (e.g. dry-run). Default false. */
  skipBaseCommit?: boolean;
}

/**
 * Commit transaction: write first, advance Base only on success.
 * Uses in-process page write lock for the same document/page.
 */
export async function runSyncCommitTransaction<TWrite>(
  input: SyncTransactionInput<TWrite>,
): Promise<SyncTransactionResult<TWrite>> {
  return withPageWriteLock(input.siteId, input.lockKey, async () => {
    let phase: SyncCommitPhase = "planned";
    try {
      phase = "writing";
      const writeResult = await input.write();
      phase = "written";
      if (input.skipBaseCommit) {
        return {
          phase: "written",
          writeResult,
          fullySucceeded: true,
          recoverable: false,
        };
      }
      const base = input.baseStore.commitSuccess(input.buildBaseSnapshot(writeResult));
      phase = "base-committed";
      return {
        phase,
        writeResult,
        base,
        fullySucceeded: true,
        recoverable: false,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        phase: phase === "written" ? "failed" : "failed",
        error: message,
        fullySucceeded: false,
        // Write may have partially happened depending on adapter; surface recoverable.
        recoverable: phase === "writing" || phase === "written",
      };
    }
  });
}
