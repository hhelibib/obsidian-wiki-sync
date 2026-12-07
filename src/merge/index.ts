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
export { applyConfirmedMerge, type ApplyMergeContext } from "./apply-merge";
