import { describe, expect, it } from "vitest";
import {
  compareVersionCode,
  evaluatePullVersionGate,
  evaluatePushVersionGate,
  normalizeVersionCode,
  parseVersionCode,
} from "../../src/documents/version-code";

const scope = { siteId: "s1", documentId: "doc", pageKey: "doc/p", locale: "zh-CN" };

describe("versionCode SemVer", () => {
  it("parses and compares SemVer including 2.10.0 > 2.9.0", () => {
    expect(parseVersionCode("2.10.0")?.minor).toBe(10);
    expect(compareVersionCode("2.10.0", "2.9.0")).toBeGreaterThan(0);
    expect(compareVersionCode("1.0.0-alpha.1", "1.0.0")).toBeLessThan(0);
    expect(compareVersionCode("1.0.0-alpha.1", "1.0.0-alpha.2")).toBeLessThan(0);
    expect(parseVersionCode("not-a-version")).toBeNull();
  });

  it("normalizes legacy short versions", () => {
    expect(normalizeVersionCode("2")).toBe("2.0.0");
    expect(normalizeVersionCode("2.3")).toBe("2.3.0");
    expect(normalizeVersionCode("2.3.0-rc.1")).toBe("2.3.0-rc.1");
    expect(normalizeVersionCode("abc")).toBeNull();
  });

  it("blocks push downgrades and missing remote version", () => {
    expect(
      evaluatePushVersionGate({ localVersion: "2.2.0", remoteVersion: "2.3.0", scope }).ok,
    ).toBe(false);
    expect(
      evaluatePushVersionGate({ localVersion: "2.3.0", remoteVersion: "2.2.0", scope }),
    ).toMatchObject({ ok: true, relation: "local-newer" });
    expect(
      evaluatePushVersionGate({ localVersion: "2.3.0", remoteVersion: "2.3.0", scope }),
    ).toMatchObject({ ok: true, relation: "equal" });
    expect(evaluatePushVersionGate({ localVersion: "2.3.0", remoteVersion: null, scope }).ok).toBe(false);
    expect(evaluatePushVersionGate({ localVersion: "bad", remoteVersion: "1.0.0", scope }).ok).toBe(false);
  });

  it("blocks silent pull upgrades and remote downgrades", () => {
    expect(
      evaluatePullVersionGate({ localVersion: "2.3.0", remoteVersion: "2.2.0", scope }).ok,
    ).toBe(false);
    expect(
      evaluatePullVersionGate({ localVersion: "2.2.0", remoteVersion: "2.3.0", scope }),
    ).toMatchObject({ ok: false, code: "silent-upgrade-blocked" });
    expect(
      evaluatePullVersionGate({ localVersion: "2.3.0", remoteVersion: "2.3.0", scope }),
    ).toMatchObject({ ok: true, relation: "equal" });
  });

  it("blocks missing local version on existing files (P1-03)", () => {
    expect(
      evaluatePullVersionGate({
        localVersion: null,
        remoteVersion: null,
        scope,
        localFileExists: true,
      }),
    ).toMatchObject({ ok: false, code: "missing-local" });
    expect(
      evaluatePullVersionGate({
        localVersion: null,
        remoteVersion: "2.3.0",
        scope,
        localFileExists: true,
      }),
    ).toMatchObject({ ok: false, code: "claim-required" });
    expect(
      evaluatePullVersionGate({
        localVersion: null,
        remoteVersion: "2.3.0",
        scope,
        localFileExists: false,
      }),
    ).toMatchObject({ ok: true, relation: "remote-only" });
    expect(
      evaluatePullVersionGate({
        localVersion: null,
        remoteVersion: null,
        scope,
        localFileExists: false,
      }),
    ).toMatchObject({ ok: true, relation: "equal" });
  });
});
