import { describe, expect, it } from "vitest";
import {
  loadMappingConfigV2Safe,
  parseMappingConfigV2,
  serializeMappingConfigV2,
} from "../../src/mapping/mapping-config-v2";
import type { MappingConfigV2 } from "../../src/types/mapping-v2";

const valid: MappingConfigV2 = {
  schemaVersion: 2,
  sites: [
    {
      siteId: "wiki-main",
      name: "Main Wiki",
      baseUrl: "https://wiki.example.com",
      locale: "zh-CN",
      mappings: [
        {
          mappingId: "docs",
          siteId: "wiki-main",
          localRoot: "技术文档",
          remoteRoot: "/docs",
          locale: "zh-CN",
          enabled: true,
        },
      ],
    },
  ],
};

describe("MappingConfigV2", () => {
  it("round-trips serialize/parse", () => {
    const yaml = serializeMappingConfigV2(valid);
    expect(parseMappingConfigV2(yaml)).toEqual(valid);
  });

  it("rejects wrong schemaVersion and duplicate ids", () => {
    expect(() => parseMappingConfigV2({ schemaVersion: 1, sites: [] })).toThrow(/schemaVersion/);
    expect(() =>
      parseMappingConfigV2({
        schemaVersion: 2,
        sites: [
          {
            siteId: "a",
            name: "A",
            baseUrl: "https://a.example",
            mappings: [
              { mappingId: "x", siteId: "a", localRoot: "a", remoteRoot: "/a", enabled: true },
              { mappingId: "x", siteId: "a", localRoot: "b", remoteRoot: "/b", enabled: true },
            ],
          },
        ],
      }),
    ).toThrow(/duplicate mappingId/);
  });

  it("does not overwrite last good config on illegal input", () => {
    const result = loadMappingConfigV2Safe("schemaVersion: 2\nsites: nope\n", valid);
    expect(result.usedFallback).toBe(true);
    expect(result.config).toEqual(valid);
    expect(result.error).toMatch(/sites/);
  });

  it("ignores unknown fields at site level by not requiring them", () => {
    const parsed = parseMappingConfigV2({
      schemaVersion: 2,
      sites: [
        {
          siteId: "wiki-main",
          name: "Main Wiki",
          baseUrl: "https://wiki.example.com",
          futureField: true,
          mappings: [
            {
              mappingId: "docs",
              siteId: "wiki-main",
              localRoot: "技术文档",
              remoteRoot: "/docs",
              enabled: true,
              extra: 1,
            },
          ],
        },
      ],
    });
    expect(parsed.sites[0].mappings[0].mappingId).toBe("docs");
  });
});
