import { describe, expect, it } from "vitest";
import { evaluateSyncVersionGate } from "../../src/sync/version-gate";

const scope = {
  siteId: "wiki-main",
  documentId: "doc_1",
  pageKey: "wiki-main:/docs/a:zh-CN",
  locale: "zh-CN",
};

describe("evaluateSyncVersionGate", () => {
  it("blocks push downgrades", () => {
    const result = evaluateSyncVersionGate({
      direction: "push",
      localVersion: "1.0.0",
      remoteVersion: "2.0.0",
      remoteExists: true,
      scope,
    });
    expect(result).toMatchObject({ ok: false, code: "downgrade-blocked" });
  });

  it("blocks pull remote downgrade and silent upgrade", () => {
    expect(
      evaluateSyncVersionGate({
        direction: "pull",
        localVersion: "2.0.0",
        remoteVersion: "1.0.0",
        localFileExists: true,
        scope,
      }),
    ).toMatchObject({ ok: false, code: "downgrade-blocked" });

    expect(
      evaluateSyncVersionGate({
        direction: "pull",
        localVersion: "1.0.0",
        remoteVersion: "2.0.0",
        localFileExists: true,
        scope,
      }),
    ).toMatchObject({ ok: false, code: "silent-upgrade-blocked" });
  });

  it("does not forge missing versions", () => {
    const push = evaluateSyncVersionGate({
      direction: "push",
      localVersion: undefined,
      remoteVersion: "1.0.0",
      scope,
    });
    expect(push).toMatchObject({
      ok: false,
      code: "needs-version-initialization",
      needsVersionInitialization: true,
    });

    const pull = evaluateSyncVersionGate({
      direction: "pull",
      localVersion: "1.0.0",
      remoteVersion: undefined,
      localFileExists: true,
      scope,
    });
    expect(pull).toMatchObject({
      ok: false,
      code: "needs-version-initialization",
      needsVersionInitialization: true,
    });
  });

  it("allows equal versions", () => {
    expect(
      evaluateSyncVersionGate({
        direction: "push",
        localVersion: "1.2.0",
        remoteVersion: "1.2.0",
        remoteExists: true,
        scope,
      }),
    ).toMatchObject({ ok: true, relation: "equal" });
  });
});
