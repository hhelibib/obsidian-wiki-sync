import { describe, expect, it } from "vitest";
import { parseMappingConfig } from "../../src/mapping/config";
import {
  ensureMappingConfigV2FromYaml,
  migrateMappingConfigToV2,
  rollbackMappingMigration,
} from "../../src/mapping/mapping-migration";
import { parseMappingConfigV2 } from "../../src/mapping/mapping-config-v2";
import type { WikiMappingConfig } from "../../src/types/mapping";

const v1Documents: WikiMappingConfig = {
  schemaVersion: 1,
  strategy: "separate",
  siteId: "example-site",
  defaultLocale: "zh-CN",
  documents: [
    { localRoot: "docs/kotlin", remoteRoot: "kotlin", strategy: "separate", locale: "zh-CN" },
    { localRoot: "journal", remoteRoot: "diary", strategy: "separate", locale: "zh-CN" },
  ],
  rules: [],
};

describe("mapping migration v1 → v2", () => {
  it("migrates document collections", () => {
    const result = migrateMappingConfigToV2(v1Documents, {
      siteName: "Example",
      baseUrl: "https://wiki.example.com",
      originalYaml: "schemaVersion: 1\n",
    });
    expect(result.ok).toBe(true);
    expect(result.config?.schemaVersion).toBe(2);
    expect(result.config?.sites[0].mappings).toHaveLength(2);
    expect(result.config?.sites[0].mappings[0]).toMatchObject({
      mappingId: "docs-1",
      localRoot: "docs/kotlin",
      remoteRoot: "/kotlin",
    });
    expect(result.snapshot?.rawYaml).toContain("schemaVersion: 1");
  });

  it("rollbacks to original yaml", () => {
    const result = migrateMappingConfigToV2(v1Documents, { originalYaml: "strategy: hybrid\n" });
    expect(result.snapshot).toBeTruthy();
    if (!result.snapshot) return;
    expect(rollbackMappingMigration(result.snapshot)).toBe("strategy: hybrid\n");
  });

  it("is idempotent for already-v2 yaml", () => {
    const migrated = migrateMappingConfigToV2(v1Documents, {
      baseUrl: "https://wiki.example.com",
      siteName: "Example",
    });
    expect(migrated.config).toBeTruthy();
    const yaml = `schemaVersion: 2
sites:
  - siteId: example-site
    name: Example
    baseUrl: https://wiki.example.com
    locale: zh-CN
    mappings:
      - mappingId: docs-1
        siteId: example-site
        localRoot: docs/kotlin
        remoteRoot: /kotlin
        locale: zh-CN
        enabled: true
`;
    const again = ensureMappingConfigV2FromYaml(yaml, { parseV1: parseMappingConfig });
    expect(again.ok).toBe(true);
    expect(again.alreadyV2).toBe(true);
    const third = ensureMappingConfigV2FromYaml(yaml, { parseV1: parseMappingConfig });
    expect(third.config).toEqual(again.config);
  });

  it("migrates fixture-like v1 yaml via ensure", () => {
    const yaml = `schemaVersion: 1
strategy: hybrid
siteId: example-site
defaultLocale: zh-CN
documents:
  - localRoot: docs/kotlin
    remoteRoot: kotlin
    strategy: separate
    locale: zh-CN
`;
    const result = ensureMappingConfigV2FromYaml(yaml, {
      parseV1: parseMappingConfig,
      baseUrl: "https://wiki.example.com",
      siteName: "Example",
    });
    expect(result.ok).toBe(true);
    expect(result.config?.sites[0].mappings[0].remoteRoot).toBe("/kotlin");
    // failed migration path: corrupt v2 detection shouldn't apply; broken v1
    const failed = ensureMappingConfigV2FromYaml("strategy: sideways\n", {
      parseV1: parseMappingConfig,
    });
    expect(failed.ok).toBe(false);
  });

  it("failed migrate keeps snapshot for rollback and no config", () => {
    const bad: WikiMappingConfig = {
      schemaVersion: 1,
      strategy: "same",
      documents: [{ localRoot: "../escape", remoteRoot: "/x" }],
      rules: [],
    };
    const result = migrateMappingConfigToV2(bad, { originalYaml: "old: true\n" });
    expect(result.ok).toBe(false);
    expect(result.config).toBeUndefined();
    expect(result.snapshot?.rawYaml).toBe("old: true\n");
  });

  it("parseMappingConfigV2 accepts migrated output", () => {
    const result = migrateMappingConfigToV2(v1Documents, { baseUrl: "https://wiki.example.com" });
    expect(result.config).toBeTruthy();
    if (!result.config) return;
    expect(parseMappingConfigV2(result.config).sites[0].siteId).toBe("example-site");
  });
});
