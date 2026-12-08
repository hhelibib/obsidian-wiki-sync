import { mergeMarkdownThreeWay, type BlockMergeDecision } from "../merge/markdown-blocks";
import type { ConflictAnalysis, ConflictAnalyzeInput, PropertyDiff, ThreeWayOutcome } from "./conflict-model";

/**
 * Pure three-way conflict analyzer (ISSUE-090-043).
 * No I/O side effects. Without Base, does not invent a baseline.
 */
export function analyzeConflict(input: ConflictAnalyzeInput): ConflictAnalysis {
  const { base, local, remote } = input;

  if (!base) {
    const same = local.contentHash === remote.contentHash;
    return {
      outcome: "no-base",
      contentHash: { local: local.contentHash, remote: remote.contentHash },
      bodyBlocks: [],
      propertyDiffs: diffProperties(undefined, local.obsidianProperties, remote.obsidianProperties),
      canAutoApply: same,
      message: same
        ? "no base snapshot; local and remote hashes match"
        : "no base snapshot; refusing to invent a three-way baseline",
    };
  }

  const localChanged = local.contentHash !== base.contentHash;
  const remoteChanged = remote.contentHash !== base.contentHash;

  const propertyDiffs = [
    ...diffProperties(base.obsidianProperties, local.obsidianProperties, remote.obsidianProperties),
    ...diffProperties(
      pluginToRecord(base.pluginProperties),
      pluginToRecord(local.pluginProperties),
      pluginToRecord(remote.pluginProperties),
      "wiki.",
    ),
  ];

  let bodyBlocks: BlockMergeDecision[] = [];
  if (localChanged || remoteChanged) {
    const merged = mergeMarkdownThreeWay({
      base: base.normalizedContent,
      local: local.normalizedContent,
      remote: remote.normalizedContent,
    });
    bodyBlocks = merged.blocks;
  }

  const propConflict = propertyDiffs.some((d) => d.outcome === "conflict");
  const bodyConflict = bodyBlocks.some((b) => b.status === "conflict");

  let outcome: ThreeWayOutcome;
  if (!localChanged && !remoteChanged && !propConflict) {
    outcome = "no-change";
  } else if (localChanged && !remoteChanged) {
    outcome = propConflict || bodyConflict ? "conflict" : "local-only";
  } else if (!localChanged && remoteChanged) {
    outcome = propConflict || bodyConflict ? "conflict" : "remote-only";
  } else if (local.contentHash === remote.contentHash) {
    outcome = "both-same";
  } else if (propConflict || bodyConflict) {
    outcome = "conflict";
  } else {
    outcome = "non-overlapping";
  }

  const canAutoApply =
    outcome === "no-change" ||
    outcome === "local-only" ||
    outcome === "remote-only" ||
    outcome === "both-same" ||
    outcome === "non-overlapping";

  return {
    outcome,
    contentHash: {
      base: base.contentHash,
      local: local.contentHash,
      remote: remote.contentHash,
    },
    bodyBlocks,
    propertyDiffs,
    canAutoApply,
    message: `three-way outcome=${outcome}`,
  };
}

function pluginToRecord(wiki: ConflictAnalyzeInput["local"]["pluginProperties"]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (wiki.documentId != null) out.documentId = wiki.documentId;
  if (wiki.versionCode != null) out.versionCode = wiki.versionCode;
  if (wiki.locale != null) out.locale = wiki.locale;
  if (wiki.publishState != null) out.publishState = wiki.publishState;
  return out;
}

function diffProperties(
  base: Record<string, unknown> | undefined,
  local: Record<string, unknown>,
  remote: Record<string, unknown>,
  prefix = "",
): PropertyDiff[] {
  const keys = new Set([...Object.keys(base ?? {}), ...Object.keys(local), ...Object.keys(remote)]);
  const diffs: PropertyDiff[] = [];
  for (const key of keys) {
    const b = base ? base[key] : undefined;
    const l = local[key];
    const r = remote[key];
    const localChanged = !stableEqual(b, l);
    const remoteChanged = !stableEqual(b, r);
    let outcome: ThreeWayOutcome;
    if (!base) {
      outcome = stableEqual(l, r) ? "both-same" : "no-base";
    } else if (!localChanged && !remoteChanged) {
      outcome = "no-change";
    } else if (localChanged && !remoteChanged) {
      outcome = "local-only";
    } else if (!localChanged && remoteChanged) {
      outcome = "remote-only";
    } else if (stableEqual(l, r)) {
      outcome = "both-same";
    } else {
      outcome = "conflict";
    }
    if (outcome === "no-change") continue;
    diffs.push({
      key: `${prefix}${key}`,
      base: b,
      local: l,
      remote: r,
      outcome,
    });
  }
  return diffs;
}

function stableEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (a == null || b == null) return a === b;
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}
