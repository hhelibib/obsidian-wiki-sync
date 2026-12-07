export type {
  DeletionPlanItem,
  DeletionRecord,
  DeletionStatus,
  DeletionTombstone,
  DeletionPageProbe,
} from "./types";
export { buildDeletionPlanItem, type BuildDeletionPlanInput } from "./plan";
export { executeDeletion, tombstoneKey, type DeletePageClient, type DeletionRevalidateSnapshot } from "./execute";
export { extractRemoteVersionCode, embedVersionMetadata } from "./remote-meta";
