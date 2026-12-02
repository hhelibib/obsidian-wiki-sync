import type { SyncHistoryEntry, SyncItemResult, SyncReport } from "../types/sync";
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

export function attachOperatorToReport(report: SyncReport, operator: SyncOperator | null | undefined): SyncReport {
  if (!operator) return report;
  return { ...report, operator };
}

export function historyEntriesFromReport(report: SyncReport, operator?: SyncOperator | null): SyncHistoryEntry[] {
  const who = operator ?? report.operator;
  return report.items.map((item) => historyEntryFromItem(item, report.finishedAt, who));
}

export function historyEntryFromItem(item: SyncItemResult, at: number, operator?: SyncOperator | null): SyncHistoryEntry {
  const entry: SyncHistoryEntry = { at, localPath: item.localPath, action: item.action };
  if (item.message) entry.message = item.message;
  if (operator) entry.operator = operator;
  return entry;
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
