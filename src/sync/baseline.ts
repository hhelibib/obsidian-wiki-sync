/**
 * Internal Base snapshot store (design 05 §4.4).
 * Snapshots are plugin-private merge ancestors, not user-visible document copies.
 */

export interface BaselineSnapshotMeta {
  id: string;
  siteId: string;
  documentId: string;
  pageKey: string;
  locale: string;
  versionCode?: string;
  contentHash: string;
  createdAt: number;
  /** When true, freeze for an open conflict and do not rotate away. */
  frozen?: boolean;
}

export interface BaselineSnapshot extends BaselineSnapshotMeta {
  content: string;
}

export interface BaselineStoreOptions {
  /** Keep at most this many non-frozen snapshots per pageKey+locale (default 5). */
  retainPerPage?: number;
}

export class MemoryBaselineStore {
  private readonly snapshots = new Map<string, BaselineSnapshot>();
  private readonly retainPerPage: number;

  constructor(options?: BaselineStoreOptions) {
    this.retainPerPage = Math.max(1, options?.retainPerPage ?? 5);
  }

  get(id: string): BaselineSnapshot | undefined {
    return this.snapshots.get(id);
  }

  listForPage(
    siteId: string,
    pageKey: string,
    locale: string,
    documentId?: string,
    versionCode?: string,
  ): BaselineSnapshotMeta[] {
    return [...this.snapshots.values()]
      .filter((item) => sameBaselineIdentity(item, siteId, pageKey, locale, documentId, versionCode))
      .sort((a, b) => b.createdAt - a.createdAt)
      .map(metaOnly);
  }

  /**
   * Persist a successful sync baseline. Never call on failed/partial syncs.
   */
  putSuccess(input: {
    siteId: string;
    documentId: string;
    pageKey: string;
    locale: string;
    versionCode?: string;
    contentHash: string;
    content: string;
    at?: number;
  }): BaselineSnapshot {
    const id = `${input.siteId}::${input.documentId}::${input.versionCode ?? ""}::${input.pageKey}::${input.locale}::${input.contentHash}::${input.at ?? Date.now()}`;
    const snapshot: BaselineSnapshot = {
      id,
      siteId: input.siteId,
      documentId: input.documentId,
      pageKey: input.pageKey,
      locale: input.locale,
      versionCode: input.versionCode,
      contentHash: input.contentHash,
      createdAt: input.at ?? Date.now(),
      content: input.content,
      frozen: false,
    };
    this.snapshots.set(id, snapshot);
    this.prune(input.siteId, input.pageKey, input.locale, input.documentId, input.versionCode);
    return snapshot;
  }

  /** Freeze the active base while a conflict is open. */
  freeze(id: string): void {
    const item = this.snapshots.get(id);
    if (item) item.frozen = true;
  }

  unfreeze(id: string): void {
    const item = this.snapshots.get(id);
    if (item) item.frozen = false;
  }

  serialize(): Record<string, BaselineSnapshot> {
    const out: Record<string, BaselineSnapshot> = {};
    for (const [id, snap] of this.snapshots) out[id] = snap;
    return out;
  }

  load(raw: Record<string, BaselineSnapshot> | undefined): void {
    this.snapshots.clear();
    if (!raw) return;
    for (const [id, snap] of Object.entries(raw)) {
      if (snap && typeof snap.content === "string" && typeof snap.contentHash === "string") {
        this.snapshots.set(id, snap);
      }
    }
  }

  private prune(
    siteId: string,
    pageKey: string,
    locale: string,
    documentId?: string,
    versionCode?: string,
  ): void {
    const items = [...this.snapshots.values()]
      .filter((item) => sameBaselineIdentity(item, siteId, pageKey, locale, documentId, versionCode))
      .sort((a, b) => b.createdAt - a.createdAt);
    let kept = 0;
    for (const item of items) {
      if (item.frozen) continue;
      kept += 1;
      if (kept > this.retainPerPage) this.snapshots.delete(item.id);
    }
  }
}

function sameBaselineIdentity(
  item: BaselineSnapshotMeta,
  siteId: string,
  pageKey: string,
  locale: string,
  documentId?: string,
  versionCode?: string,
): boolean {
  if (item.siteId !== siteId || item.pageKey !== pageKey || item.locale !== locale) return false;
  if (documentId != null && documentId !== "" && item.documentId !== documentId) return false;
  if (versionCode != null && versionCode !== "" && (item.versionCode ?? "") !== versionCode) return false;
  return true;
}

function metaOnly(snap: BaselineSnapshot): BaselineSnapshotMeta {
  const { content: _content, ...meta } = snap;
  return meta;
}
