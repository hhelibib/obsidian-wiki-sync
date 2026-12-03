import type { PullAction, PullPlanItem, PullRecord } from "../types/pull";
import type { PageRecord } from "../types/stored";

export interface DecidePullInput {
  siteId: string;
  remotePageId: string;
  remotePath: string;
  locale: string;
  remoteTitle?: string;
  remoteHash?: string;
  remoteReadable: boolean;
  localPath: string;
  localExists: boolean;
  localHash?: string;
  localReadable?: boolean;
  record?: PullRecord;
  /** Push mapping/record that already manages this local path. */
  pushRecord?: PageRecord;
  assetLinkCount?: number;
}

export function decidePull(input: DecidePullInput): PullPlanItem {
  const base = {
    siteId: input.siteId,
    remotePageId: input.remotePageId,
    remotePath: input.remotePath,
    locale: input.locale,
    remoteTitle: input.remoteTitle,
    remoteHash: input.remoteHash,
    localPath: input.localPath,
    assetLinkCount: input.assetLinkCount ?? 0,
  };

  if (input.pushRecord) {
    return finish(base, {
      action: "error",
      localStatus: input.localExists ? "no-baseline" : "missing",
      remoteStatus: input.remoteReadable ? "unchanged" : "unreadable",
      strategy: "needs-review",
      reason: "push-pull-overlap",
      selected: false,
    });
  }

  if (!input.remoteReadable || !input.remoteHash) {
    return finish(base, {
      action: "error",
      localStatus: input.localExists ? "no-baseline" : "missing",
      remoteStatus: "unreadable",
      strategy: "needs-review",
      reason: "remote-content-unreadable",
      selected: false,
    });
  }

  if (input.localExists && input.localReadable === false) {
    return finish(base, {
      action: "error",
      localStatus: "unreadable",
      remoteStatus: "changed",
      strategy: "needs-review",
      reason: "local-unreadable",
      selected: false,
    });
  }

  if (!input.localExists) {
    return finish(base, {
      action: "create-local",
      localStatus: "missing",
      remoteStatus: "new",
      strategy: "create-file",
      reason: "create-local",
      selected: true,
    });
  }

  const record = input.record;
  const samePage = record && record.siteId === input.siteId && record.remotePageId === input.remotePageId && record.locale === input.locale;
  if (!samePage) {
    return finish(base, {
      action: "adopt-conflict",
      localStatus: "no-baseline",
      remoteStatus: "new",
      strategy: "needs-review",
      reason: "adopt-conflict",
      selected: false,
    });
  }

  const localChanged = input.localHash !== record.lastPulledLocalHash;
  const remoteChanged = input.remoteHash !== record.lastPulledRemoteHash;

  if (!localChanged && !remoteChanged) {
    return finish(base, {
      action: "skip",
      localStatus: "unchanged",
      remoteStatus: "unchanged",
      strategy: "skip",
      reason: "unchanged",
      selected: false,
    });
  }
  if (!localChanged && remoteChanged) {
    return finish(base, {
      action: "update-local",
      localStatus: "unchanged",
      remoteStatus: "changed",
      strategy: "update-file",
      reason: "remote-changed",
      selected: true,
    });
  }
  if (localChanged && !remoteChanged) {
    return finish(base, {
      action: "keep-local",
      localStatus: "local-changed",
      remoteStatus: "unchanged",
      strategy: "keep-local",
      reason: "local-changed",
      selected: false,
    });
  }
  return finish(base, {
    action: "conflict",
    localStatus: "local-changed",
    remoteStatus: "changed",
    strategy: "needs-review",
    reason: "both-changed",
    selected: false,
  });
}

export function remoteMissingItem(input: {
  record: PullRecord;
  inScope: boolean;
  scanComplete: boolean;
}): PullPlanItem {
  if (!input.inScope) {
    return finish({
      siteId: input.record.siteId,
      remotePageId: input.record.remotePageId,
      remotePath: input.record.remotePath,
      locale: input.record.locale,
      localPath: input.record.localPath,
      remoteHash: input.record.lastPulledRemoteHash,
    }, {
      action: "skip",
      localStatus: "unchanged",
      remoteStatus: "unchanged",
      strategy: "skip",
      reason: "out-of-range",
      selected: false,
    });
  }
  if (!input.scanComplete) {
    return finish({
      siteId: input.record.siteId,
      remotePageId: input.record.remotePageId,
      remotePath: input.record.remotePath,
      locale: input.record.locale,
      localPath: input.record.localPath,
      remoteHash: input.record.lastPulledRemoteHash,
    }, {
      action: "unknown",
      localStatus: "unchanged",
      remoteStatus: "missing",
      strategy: "unknown",
      reason: "scan-incomplete",
      selected: false,
    });
  }
  return finish({
    siteId: input.record.siteId,
    remotePageId: input.record.remotePageId,
    remotePath: input.record.remotePath,
    locale: input.record.locale,
    localPath: input.record.localPath,
    remoteHash: input.record.lastPulledRemoteHash,
  }, {
    action: "remote-missing",
    localStatus: "unchanged",
    remoteStatus: "missing",
    strategy: "mark-missing",
    reason: "remote-missing",
    selected: false,
  });
}

function finish(
  base: Pick<PullPlanItem, "siteId" | "remotePageId" | "remotePath" | "locale" | "remoteTitle" | "remoteHash" | "localPath" | "assetLinkCount">,
  rest: Pick<PullPlanItem, "action" | "localStatus" | "remoteStatus" | "strategy" | "reason" | "selected">,
): PullPlanItem {
  return { ...base, ...rest };
}

export function isSafeDefaultSelection(action: PullAction): boolean {
  return action === "create-local" || action === "update-local";
}
