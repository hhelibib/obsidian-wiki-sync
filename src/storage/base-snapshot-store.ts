import { MemoryBaselineStore, type BaselineSnapshot } from "../sync/baseline";
import {
  syncBaseSnapshotKey,
  type SyncBaseSnapshot,
} from "../sync/base-snapshot";

export interface BaseSnapshotStore {
  get(id: string): SyncBaseSnapshot | undefined;
  getLatest(input: {
    siteId: string;
    documentId: string;
    pageKey: string;
    locale: string;
    versionCode?: string;
  }): SyncBaseSnapshot | undefined;
  /**
   * Persist only after a successful sync commit.
   * Callers must not invoke this on failed/partial writes.
   */
  commitSuccess(snapshot: Omit<SyncBaseSnapshot, "id"> & { id?: string }): SyncBaseSnapshot;
  /** Read failure should surface to sync result — this returns nullish, never throws by default. */
  tryGetLatest(
    input: {
      siteId: string;
      documentId: string;
      pageKey: string;
      locale: string;
      versionCode?: string;
    },
  ): { ok: true; snapshot?: SyncBaseSnapshot } | { ok: false; error: string };
}

/**
 * In-memory Base store adapting the 0.8.1 MemoryBaselineStore.
 * Legacy BaselineSnapshot bodies are readable as normalizedContent.
 */
export class MemoryBaseSnapshotStore implements BaseSnapshotStore {
  private readonly legacy: MemoryBaselineStore;
  private readonly rich = new Map<string, SyncBaseSnapshot>();

  constructor(legacy?: MemoryBaselineStore) {
    this.legacy = legacy ?? new MemoryBaselineStore();
  }

  serialize(): Record<string, SyncBaseSnapshot> {
    return Object.fromEntries(this.rich.entries());
  }

  load(raw: Record<string, SyncBaseSnapshot> | undefined): void {
    this.rich.clear();
    if (!raw) return;
    for (const [id, snapshot] of Object.entries(raw)) {
      if (
        snapshot && typeof snapshot.siteId === "string" &&
        typeof snapshot.documentId === "string" && typeof snapshot.pageKey === "string" &&
        typeof snapshot.locale === "string" && typeof snapshot.contentHash === "string" &&
        typeof snapshot.normalizedContent === "string" && typeof snapshot.capturedAt === "number"
      ) this.rich.set(id, { ...snapshot, id });
    }
  }

  get(id: string): SyncBaseSnapshot | undefined {
    return this.rich.get(id) ?? fromLegacy(this.legacy.get(id));
  }

  getLatest(input: {
    siteId: string;
    documentId: string;
    pageKey: string;
    locale: string;
    versionCode?: string;
  }): SyncBaseSnapshot | undefined {
    const richMatches = [...this.rich.values()]
      .filter(
        (item) =>
          item.siteId === input.siteId &&
          item.documentId === input.documentId &&
          item.pageKey === input.pageKey &&
          item.locale === input.locale &&
          (input.versionCode == null ||
            input.versionCode === "" ||
            (item.versionCode ?? "") === input.versionCode),
      )
      .sort((a, b) => b.capturedAt - a.capturedAt);
    if (richMatches[0]) return richMatches[0];

    const legacy = this.legacy.listForPage(
      input.siteId,
      input.pageKey,
      input.locale,
      input.documentId,
      input.versionCode,
    )[0];
    return legacy ? fromLegacy(this.legacy.get(legacy.id)) : undefined;
  }

  tryGetLatest(
    input: {
      siteId: string;
      documentId: string;
      pageKey: string;
      locale: string;
      versionCode?: string;
    },
  ): { ok: true; snapshot?: SyncBaseSnapshot } | { ok: false; error: string } {
    try {
      return { ok: true, snapshot: this.getLatest(input) };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  }

  commitSuccess(snapshot: Omit<SyncBaseSnapshot, "id"> & { id?: string }): SyncBaseSnapshot {
    const capturedAt = snapshot.capturedAt || Date.now();
    const legacy = this.legacy.putSuccess({
      siteId: snapshot.siteId,
      documentId: snapshot.documentId,
      pageKey: snapshot.pageKey,
      locale: snapshot.locale,
      versionCode: snapshot.versionCode,
      contentHash: snapshot.contentHash,
      content: snapshot.normalizedContent,
      at: capturedAt,
    });
    const full: SyncBaseSnapshot = {
      ...snapshot,
      id: snapshot.id || legacy.id,
      capturedAt,
    };
    this.rich.set(full.id!, full);
    return full;
  }

  /** Test helper: expose whether a key exists without committing. */
  hasRich(snapshot: Pick<SyncBaseSnapshot, "siteId" | "documentId" | "pageKey" | "locale" | "versionCode">): boolean {
    const key = syncBaseSnapshotKey(snapshot);
    return [...this.rich.values()].some((item) => syncBaseSnapshotKey(item) === key);
  }
}

function fromLegacy(snap: BaselineSnapshot | undefined): SyncBaseSnapshot | undefined {
  if (!snap) return undefined;
  return {
    id: snap.id,
    siteId: snap.siteId,
    documentId: snap.documentId,
    pageKey: snap.pageKey,
    locale: snap.locale,
    versionCode: snap.versionCode,
    contentHash: snap.contentHash,
    normalizedContent: snap.content,
    pluginProperties: {},
    obsidianProperties: {},
    wikiPageFields: {
      title: "",
      path: "",
      locale: snap.locale,
    },
    capturedAt: snap.createdAt,
    propertyBaselineKnown: false,
  };
}
