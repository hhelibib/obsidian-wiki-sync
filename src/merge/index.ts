export {
  applyMergeDecisions,
  mergeMarkdownThreeWay,
  splitMarkdownBlocks,
  type BlockMergeDecision,
  type MarkdownBlock,
  type MarkdownBlockKind,
  type ThreeWayMergeResult,
} from "./markdown-blocks";
export {
  buildMergeSession,
  buildMergedMarkdown,
  conflictBlockIndexes,
  revalidateMergeSession,
  type MergeSessionSnapshot,
} from "./session";
export {
  applyConfirmedMerge,
  type ApplyMergeContext,
  type ApplyMergeResult,
  type MergeApplyJournal,
  type MergeApplyPhase,
} from "./apply-merge";
