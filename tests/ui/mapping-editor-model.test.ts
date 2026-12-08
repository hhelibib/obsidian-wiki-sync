import { describe, expect, it } from "vitest";
import {
  addMapping,
  addSite,
  emptyMappingConfigV2,
  removeMapping,
  serializeDraft,
  setMappingEnabled,
  updateMapping,
  validateDraft,
} from "../../src/ui/mapping-settings/mapping-editor-model";

describe("mapping-editor-model", () => {
  it("validates and serializes a clean multi-site draft", () => {
    let config = emptyMappingConfigV2();
    config = addSite(config, {
      siteId: "site-a",
      name: "Site A",
      baseUrl: "https://wiki.example",
      locale: "zh-CN",
    });
    config = addMapping(config, "site-a", {
      mappingId: "docs",
      localRoot: "技术文档",
      remoteRoot: "/docs",
      enabled: true,
    });
    config = addMapping(config, "site-a", {
      mappingId: "blog",
      localRoot: "博客",
      remoteRoot: "/blog",
      enabled: true,
    });
    const check = validateDraft(config);
    expect(check.ok).toBe(true);
    const serialized = serializeDraft(config);
    expect(serialized.ok).toBe(true);
    if (!serialized.ok) return;
    expect(serialized.yaml).toContain("schemaVersion: 2");
    expect(serialized.yaml).toContain("mappingId: docs");
  });

  it("rejects overlapping local roots on save", () => {
    let config = emptyMappingConfigV2();
    config = addSite(config, {
      siteId: "site-a",
      name: "Site A",
      baseUrl: "https://wiki.example",
    });
    config = addMapping(config, "site-a", {
      mappingId: "a",
      localRoot: "notes",
      remoteRoot: "/a",
      enabled: true,
    });
    config = addMapping(config, "site-a", {
      mappingId: "b",
      localRoot: "notes",
      remoteRoot: "/b",
      enabled: true,
    });
    const serialized = serializeDraft(config);
    expect(serialized.ok).toBe(false);
    if (serialized.ok) return;
    expect(serialized.issues.join(" ")).toMatch(/overlap|identical localRoot/i);
  });

  it("supports disable and remove", () => {
    let config = emptyMappingConfigV2();
    config = addSite(config, {
      siteId: "site-a",
      name: "Site A",
      baseUrl: "https://wiki.example",
    });
    config = addMapping(config, "site-a", {
      mappingId: "docs",
      localRoot: "docs",
      remoteRoot: "/docs",
      enabled: true,
    });
    config = setMappingEnabled(config, "site-a", "docs", false);
    expect(config.sites[0].mappings[0].enabled).toBe(false);
    config = updateMapping(config, "site-a", "docs", { remoteRoot: "/documentation" });
    expect(config.sites[0].mappings[0].remoteRoot).toBe("/documentation");
    config = removeMapping(config, "site-a", "docs");
    expect(config.sites[0].mappings).toHaveLength(0);
  });
});
