import type { OperatorSource, SyncHistoryEntry, SyncItemResult, SyncReport } from "../types/sync";
import type { SyncOperator } from "../types/collaboration";

const SECRET_KEY = /token|password|secret|authorization|apikey|api_key|credential/i;

/** Parse an operator from a Wiki.js whoami payload or a display string. Secrets are dropped. */
export function parseOperator(value: unknown): SyncOperator | null {
  if (typeof value === "string") {
    const name = value.trim();
    return name ? { name } : null;
  }
  if (!isRecord(value)) return null;
  const name =
    scalar(value.name) ||
    scalar(value.displayName) ||
    scalar(value.email) ||
    scalar(value.id) ||
    scalar(value.userId);
  if (!name) return null;
  const operator: SyncOperator = { name };
  const userId = scalar(value.id) || scalar(value.userId);
  const email = scalar(value.email);
  if (userId && userId !== name) operator.userId = userId;
  if (email && email !== name) operator.email = email;
  return operator;
}

export function sanitizeOperator(value: unknown): SyncOperator | undefined {
  const operator = parseOperator(stripSecrets(value));
  return operator ?? undefined;
}

export function operatorHasSecrets(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return Object.keys(value).some((key) => SECRET_KEY.test(key) && value[key] != null && value[key] !== "");
}

export interface OperatorResolution {
  operator?: SyncOperator;
  operatorVerified: boolean;
  operatorSource: OperatorSource;
}

/**
 * Resolve the operator for this run only. A previous whoami result must not be
 * supplied as a fallback; a failed call leaves the run unverified.
 */
export async function resolveVerifiedOperator(whoami: () => Promise<SyncOperator>): Promise<OperatorResolution> {
  try {
    const operator = await whoami();
    if (!operator?.name?.trim()) {
      return { operatorVerified: false, operatorSource: "none" };
    }
    return { operator, operatorVerified: true, operatorSource: "whoami" };
  } catch {
    return { operatorVerified: false, operatorSource: "none" };
  }
}

export function attachOperatorToReport(
  report: SyncReport,
  operatorOrResolution: SyncOperator | OperatorResolution | null | undefined,
): SyncReport {
  const resolution = asResolution(operatorOrResolution);
  const next: SyncReport = {
    ...report,
    operatorVerified: resolution.operatorVerified,
    operatorSource: resolution.operatorSource,
  };
  if (resolution.operatorVerified && resolution.operator) {
    next.operator = resolution.operator;
  } else {
    delete next.operator;
  }
  return next;
}

export function historyEntriesFromReport(report: SyncReport, operator?: SyncOperator | null): SyncHistoryEntry[] {
  const verified = report.operatorVerified !== false;
  const who = operator ?? (verified ? report.operator : undefined);
  return report.items.map((item) => historyEntryFromItem(item, report.finishedAt, who, {
    operatorVerified: verified && Boolean(who),
    operatorSource: who ? report.operatorSource ?? "whoami" : "none",
  }));
}

export function historyEntryFromItem(
  item: SyncItemResult,
  at: number,
  operator?: SyncOperator | null,
  meta?: { operatorVerified?: boolean; operatorSource?: OperatorSource },
): SyncHistoryEntry {
  const entry: SyncHistoryEntry = { at, localPath: item.localPath, action: item.action };
  if (item.message) entry.message = item.message;
  if (operator && meta?.operatorVerified !== false) entry.operator = operator;
  if (meta?.operatorVerified != null) entry.operatorVerified = meta.operatorVerified;
  if (meta?.operatorSource) entry.operatorSource = meta.operatorSource;
  return entry;
}

function isOperatorResolution(value: SyncOperator | OperatorResolution): value is OperatorResolution {
  return "operatorVerified" in value;
}

function asResolution(value: SyncOperator | OperatorResolution | null | undefined): OperatorResolution {
  if (!value) return { operatorVerified: false, operatorSource: "none" };
  if (isOperatorResolution(value)) {
    return {
      operator: value.operator,
      operatorVerified: Boolean(value.operatorVerified && value.operator),
      operatorSource: value.operatorSource ?? (value.operatorVerified ? "whoami" : "none"),
    };
  }
  return { operator: value, operatorVerified: true, operatorSource: "whoami" };
}

export function appendSyncHistory(
  existing: SyncHistoryEntry[] | undefined,
  entries: SyncHistoryEntry[],
  limit = 200,
): SyncHistoryEntry[] {
  return [...(existing ?? []), ...entries].slice(-limit);
}

function stripSecrets(value: unknown): unknown {
  if (!isRecord(value)) return value;
  const clean: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (SECRET_KEY.test(key)) continue;
    clean[key] = entry;
  }
  return clean;
}

function scalar(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
