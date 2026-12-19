import type { SyncOperator } from "./collaboration";
import type { DocumentIdentity } from "./identity";
import type { SyncHistoryEntry } from "./sync";
import type { PullRecord } from "./pull";

export interface WikiSyncSettings {
  baseUrl: string;
  apiToken: string;
  siteId: string;
  locale: string;
  publishState: "published" | "draft";
  assetFolder: string;
  queueServerRender: boolean;
  requireReviewBeforeVersionPublish: boolean;
  /** 0.9.0 sync core */
  syncCoreMode: "v2" | "legacy";
}

export const DEFAULT_SETTINGS: WikiSyncSettings = {
  baseUrl: "https://book.selflove.top",
  apiToken: "",
  siteId: "",
  locale: "",
  publishState: "published",
  assetFolder: "attachments",
  queueServerRender: true,
  requireReviewBeforeVersionPublish: false,
  syncCoreMode: "v2",
};

export const SCHEMA_VERSION = 3;

export type PageSyncStatus = "synced" | "local-changed" | "remote-changed" | "conflict" | "adopt" | "error";

export interface PageRecord {
  identity: DocumentIdentity;
  siteId?: string;
  localPath: string;
  remotePath: string;
  remotePageId?: string;
  lastSyncedLocalHash: string;
  lastSyncedRemoteHash: string;
  /** Last seen remote hash while a conflict or remote change is unresolved. Not a successful baseline. */
  observedRemoteHash?: string;
  remoteRevisionId?: string;
  lastSyncedAt: number;
  status: PageSyncStatus;
  lastError?: string;
  lastOperator?: SyncOperator;
}

export interface AssetRecord {
  localPath: string;
  siteId?: string;
  assetId: string;
  folderPath: string;
  fileName: string;
  /** Wiki locale the asset was uploaded under. Used in the content-hash cache key. */
  locale?: string;
  hash: string;
  lastUploadTime: number;
}

/** Device-private plugin data (records, assets, history). Not the shared .wiki-sync YAML. */
export interface StoredData {
  schemaVersion: number;
  settings: WikiSyncSettings;
  records: Record<string, PageRecord>;
  assets: Record<string, AssetRecord>;
  syncHistory?: SyncHistoryEntry[];
  /** Secondary index: siteId+pageId or siteId+pageKey -> current localPath. */
  identityIndex?: Record<string, string>;
  /** Device-private pull baselines. Not written to shared .wiki-sync YAML. */
  pullRecords?: Record<string, PullRecord>;
  /** Unified sync states (design 05 §3.2). Optional during migration. */
  documentSyncStates?: Record<string, import("../sync/state").DocumentSyncState>;
  /** Internal Base snapshot bodies for three-way merge (design 05). */
  baselineSnapshots?: Record<string, import("../sync/baseline").BaselineSnapshot>;
  /** Complete v2 merge ancestors, including property and page field baselines. */
  v2BaseSnapshots?: Record<string, import("../sync/base-snapshot").SyncBaseSnapshot>;
  /** Soft-delete / drop execution history (design 05 §7). */
  deletionRecords?: Record<string, import("../deletion").DeletionRecord>;
  /** Tombstones for deleted remote pages (design 05 §7.4). */
  deletionTombstones?: Record<string, import("../deletion").DeletionTombstone>;
}
