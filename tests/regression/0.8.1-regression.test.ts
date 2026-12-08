import { describe, expect, it } from "vitest";
import { evaluatePushVersionGate, evaluatePullVersionGate } from "../../src/documents/version-code";
import { guardPullVersion, guardPushVersion } from "../../src/sync/core-bridge";
import { isDropRequested, readPluginPublishState } from "../../src/documents/publish-state";
import { MemoryBaselineStore } from "../../src/sync/baseline";

const scope = {
  siteId: "s",
  documentId: "d",
  pageKey: "k",
  locale: "zh-CN",
};

describe("0.8.1 regression guards", () => {
  it("legacy SemVer gates still block downgrades", () => {
    expect(
      evaluatePushVersionGate({
        localVersion: "1.0.0",
        remoteVersion: "2.0.0",
        remoteExists: true,
        scope,
      }).ok,
    ).toBe(false);
    expect(
      evaluatePullVersionGate({
        localVersion: "2.0.0",
        remoteVersion: "1.0.0",
        localFileExists: true,
        scope,
      }).ok,
    ).toBe(false);
  });

  it("legacy syncCoreMode uses legacy gate entry", () => {
    const gate = guardPushVersion({
      mode: "legacy",
      localVersion: "1.0.0",
      remoteVersion: "2.0.0",
      remoteExists: true,
      scope,
    });
    expect(gate.ok).toBe(false);
    const pull = guardPullVersion({
      mode: "legacy",
      localVersion: "2.0.0",
      remoteVersion: "1.0.0",
      localFileExists: true,
      scope,
    });
    expect(pull.ok).toBe(false);
  });

  it("published/drop semantics unchanged", () => {
    expect(isDropRequested("drop")).toBe(true);
    expect(isDropRequested("published")).toBe(false);
    expect(readPluginPublishState({ wiki: { publishState: "drop" } }).state).toBe("drop");
  });

  it("baseline store only grows on putSuccess", () => {
    const store = new MemoryBaselineStore();
    store.putSuccess({
      siteId: "s",
      documentId: "d",
      pageKey: "k",
      locale: "zh-CN",
      versionCode: "1.0.0",
      contentHash: "h1",
      content: "c",
    });
    expect(store.listForPage("s", "k", "zh-CN", "d", "1.0.0")).toHaveLength(1);
  });
});
