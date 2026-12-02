import { describe, expect, it } from "vitest";
import {
  createEmptyManifest,
  parseDocumentManifest,
  stringifyDocumentManifest,
} from "../../src/documents/manifest";

const SAMPLE = `schemaVersion: 1
documentId: kotlin
title: Kotlin
defaultVersion: "2.2"
sourceLocale: zh-CN
locales:
  - zh-CN
  - en
versions:
  - id: "2.2"
    status: active
    createdAt: 1000
    localRoot: docs/kotlin/2.2
    remoteRoot: kotlin/2.2
    locales:
      zh-CN:
        localRoot: docs/kotlin/2.2/zh-CN
        stale: false
        publishStatus: published
        publishedAt: 1500
      en:
        localRoot: docs/kotlin/2.2/en
        stale: true
        staleSince: 1800
        sourceLocale: zh-CN
        publishStatus: published
    pages:
      - pageKey: kotlin/2.2/intro
        locales:
          zh-CN:
            localPath: docs/kotlin/2.2/zh-CN/intro.md
            remotePath: kotlin/2.2/intro
            stale: false
          en:
            localPath: docs/kotlin/2.2/en/intro.md
            remotePath: kotlin/2.2/intro
            stale: true
            staleSince: 1800
            sourceLocale: zh-CN
`;

describe("document manifests", () => {
  it("parses a versioned document collection and round-trips", () => {
    const manifest = parseDocumentManifest(SAMPLE);
    expect(manifest.documentId).toBe("kotlin");
    expect(manifest.defaultVersion).toBe("2.2");
    expect(manifest.versions).toHaveLength(1);
    expect(manifest.versions[0].pages[0].pageKey).toBe("kotlin/2.2/intro");
    expect(manifest.versions[0].locales.en.stale).toBe(true);
    const again = parseDocumentManifest(stringifyDocumentManifest(manifest));
    expect(again).toEqual(manifest);
  });

  it("creates an empty collection without a default version", () => {
    const manifest = createEmptyManifest({
      documentId: "kotlin",
      title: "Kotlin",
      sourceLocale: "zh-CN",
      locales: ["zh-CN", "en"],
    });
    expect(manifest.versions).toEqual([]);
    expect(manifest.defaultVersion).toBeUndefined();
  });

  it("rejects a defaultVersion that is not in the list", () => {
    expect(() =>
      parseDocumentManifest(`documentId: kotlin
defaultVersion: "9.9"
versions:
  - id: "2.2"
    status: draft
`),
    ).toThrow(/defaultVersion/);
  });
});
