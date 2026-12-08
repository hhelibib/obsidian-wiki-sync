import { describe, expect, it } from "vitest";
import { ConfigPathMapper, isMappingError } from "../../src/mapping/path-mapper";
import type { MappingDefinition } from "../../src/types/mapping-v2";

const mappings: MappingDefinition[] = [
  {
    mappingId: "docs",
    siteId: "wiki-main",
    localRoot: "技术文档",
    remoteRoot: "/docs",
    locale: "zh-CN",
    enabled: true,
  },
  {
    mappingId: "docs-adv",
    siteId: "wiki-main",
    localRoot: "技术文档/advanced",
    remoteRoot: "/docs/advanced",
    locale: "zh-CN",
    enabled: true,
  },
  {
    mappingId: "other-site",
    siteId: "wiki-other",
    localRoot: "技术文档",
    remoteRoot: "/docs",
    locale: "en",
    enabled: true,
  },
];

describe("ConfigPathMapper", () => {
  const mapper = new ConfigPathMapper(mappings);

  it("resolves local → remote with longest prefix", () => {
    const resolved = mapper.resolveLocal("技术文档/advanced/deployment.md", "wiki-main");
    expect(isMappingError(resolved)).toBe(false);
    if (isMappingError(resolved)) return;
    expect(resolved.mappingId).toBe("docs-adv");
    expect(resolved.remotePath).toBe("/docs/advanced/deployment");
    expect(resolved.siteId).toBe("wiki-main");
    expect(resolved.locale).toBe("zh-CN");
    expect(resolved.relativePath).toBe("deployment.md");
  });

  it("resolves shallow local path to shorter root", () => {
    const resolved = mapper.resolveLocal("技术文档/intro.md", "wiki-main");
    expect(isMappingError(resolved)).toBe(false);
    if (isMappingError(resolved)) return;
    expect(resolved.mappingId).toBe("docs");
    expect(resolved.remotePath).toBe("/docs/intro");
  });

  it("resolves remote → local", () => {
    const resolved = mapper.resolveRemote("/docs/advanced/deployment", "wiki-main");
    expect(isMappingError(resolved)).toBe(false);
    if (isMappingError(resolved)) return;
    expect(resolved.localPath).toBe("技术文档/advanced/deployment.md");
    expect(resolved.mappingId).toBe("docs-adv");
  });

  it("isolates sites with same remote path", () => {
    const a = mapper.resolveRemote("/docs/intro", "wiki-main");
    const b = mapper.resolveRemote("/docs/intro", "wiki-other");
    expect(isMappingError(a)).toBe(false);
    expect(isMappingError(b)).toBe(false);
    if (isMappingError(a) || isMappingError(b)) return;
    expect(a.siteId).toBe("wiki-main");
    expect(b.siteId).toBe("wiki-other");
    expect(a.pageKey).not.toBe(b.pageKey);
  });

  it("returns ambiguous when multiple sites share a local root without siteId", () => {
    const resolved = mapper.resolveLocal("技术文档/intro.md");
    expect(resolved).toMatchObject({ ok: false, code: "ambiguous" });
  });

  it("returns no-match and rejects path escape", () => {
    expect(mapper.resolveLocal("other/file.md", "wiki-main")).toMatchObject({ ok: false, code: "no-match" });
    expect(mapper.resolveLocal("../x.md")).toMatchObject({ ok: false, code: "path-escape" });
  });

  it("reports ambiguity for identical local roots", () => {
    const ambiguous: MappingDefinition[] = [
      { mappingId: "a", siteId: "s", localRoot: "docs", remoteRoot: "/a", enabled: true },
      { mappingId: "b", siteId: "s", localRoot: "docs", remoteRoot: "/b", enabled: true },
    ];
    const result = new ConfigPathMapper(ambiguous).resolveLocal("docs/page.md");
    expect(result).toMatchObject({ ok: false, code: "ambiguous" });
  });

  it("allows nested roots in validation (longest-prefix strategy)", () => {
    const nested = mappings.filter((m) => m.siteId === "wiki-main");
    const result = mapper.validateMappings(nested);
    expect(result.ok).toBe(true);
  });

  it("flags identical remote roots on same site", () => {
    const clash: MappingDefinition[] = [
      { mappingId: "a", siteId: "s", localRoot: "a", remoteRoot: "/same", enabled: true },
      { mappingId: "b", siteId: "s", localRoot: "b", remoteRoot: "/same", enabled: true },
    ];
    const result = mapper.validateMappings(clash);
    expect(result.ok).toBe(false);
    expect(result.issues.some((i) => i.code === "remote-collision")).toBe(true);
  });
});
