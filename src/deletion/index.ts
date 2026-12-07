export type {
  DeletionPlanItem,
  DeletionRecord,
  DeletionStatus,
  DeletionTombstone,
} from "./types";
export { buildDeletionPlanItem, type BuildDeletionPlanInput } from "./plan";
export { executeDeletion, tombstoneKey, type DeletePageClient } from "./execute";
export { extractRemoteVersionCode, embedVersionMetadata } from "./remote-meta";
