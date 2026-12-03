import type { App, PluginManifest } from "obsidian";
import type { ConversionPreviewResult } from "../content/convert-preview";
import type { LoadedDocumentManifest, VersionPublishOutcome } from "../documents";
import type { ReviewBatch, SyncOperator } from "../collaboration";
import type { VaultMappingPreview } from "../mapping/preview";
import type { StoredData, SyncReport, WikiSyncSettings } from "../types";
import type { SyncPlan } from "../sync/sync-plan";

/**
 * Stable in-plugin host surface used by command modules.
 * WikiSyncPlugin implements this so feature modules do not import main.ts.
 */
export interface WikiSyncHost {
  app: App;
  manifest: PluginManifest;
  settings: WikiSyncSettings;
  records: StoredData["records"];
  assets: StoredData["assets"];
  syncHistory: StoredData["syncHistory"];
  lastReport: SyncReport | null;
  lastMappingPreview: VaultMappingPreview | null;
  lastConversionPreview: ConversionPreviewResult | null;
  lastSyncPlan: SyncPlan | null;
  documentManifests: LoadedDocumentManifest[];
  lastVersionOutcome: VersionPublishOutcome | null;
  reviewBatches: ReviewBatch[];
  lastOperator: SyncOperator | null;
  syncing: boolean;
  activateView(): Promise<void>;
  persist(): Promise<void>;
  refreshView(): void;
  refreshVersionView(): void;
  refreshDocuments(): Promise<LoadedDocumentManifest[]>;
  refreshReviews(): Promise<ReviewBatch[]>;
  assertConfigured(): void;
  testConnection(): Promise<string>;
  setApiToken(value: string): Promise<void>;
  exportDiagnostics(): Promise<string>;
}
