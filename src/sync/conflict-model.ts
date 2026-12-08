import type { BlockMergeDecision } from "../merge/markdown-blocks";
import type { WikiPageFields, WikiPluginProperties } from "../types/metadata";

export type ConflictSideChange = "unchanged" | "modified" | "deleted" | "added";

export type ThreeWayOutcome =
  | "no-change"
  | "local-only"
  | "remote-only"
  | "both-same"
  | "non-overlapping"
  | "conflict"
  | "no-base";

export interface PropertyDiff {
  key: string;
  base?: unknown;
  local?: unknown;
  remote?: unknown;
  outcome: ThreeWayOutcome;
}

export interface ConflictAnalysis {
  outcome: ThreeWayOutcome;
  contentHash: {
    base?: string;
    local?: string;
    remote?: string;
  };
  /** Body block decisions when base exists; empty when no-base. */
  bodyBlocks: BlockMergeDecision[];
  propertyDiffs: PropertyDiff[];
  /** True when automatic apply is safe (no conflict / no-base requiring claim). */
  canAutoApply: boolean;
  message: string;
}

export interface ConflictAnalyzeInput {
  base?: {
    contentHash: string;
    normalizedContent: string;
    pluginProperties: WikiPluginProperties;
    obsidianProperties: Record<string, unknown>;
    wikiPageFields?: WikiPageFields;
  };
  local: {
    contentHash: string;
    normalizedContent: string;
    pluginProperties: WikiPluginProperties;
    obsidianProperties: Record<string, unknown>;
    wikiPageFields?: WikiPageFields;
  };
  remote: {
    contentHash: string;
    normalizedContent: string;
    pluginProperties: WikiPluginProperties;
    obsidianProperties: Record<string, unknown>;
    wikiPageFields?: WikiPageFields;
  };
}
