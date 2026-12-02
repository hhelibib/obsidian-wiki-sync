import { describe, expect, it } from "vitest";
import { parseDocumentManifest, stringifyDocumentManifest } from "../../src/documents/manifest";
import { markTranslationsStale, sharedPageKey, siblingLocalePaths } from "../../src/documents/translations";
import { MemoryVault } from "../helpers/memory-vault";

function manifest() {
  return parseDocumentManifest(`documentId: kotlin
sourceLocale: zh-CN
locales: [zh-CN, en, ja]
versions:
  - id: "2.2"
    status: active
    createdAt: 1
    locales:
      zh-CN: { stale: false, publishStatus: published }
      en: { stale: false, publishStatus: published }
      ja: { stale: false, publishStatus: published }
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
            stale: false
          ja:
            localPath: docs/kotlin/2.2/ja/intro.md
            remotePath: kotlin/2.2/intro
            stale: false
`);
}

const EN = `---
wiki:
  path: kotlin/2.2/intro
  locale: en
  pageKey: kotlin/2.2/intro
---

English stays.
`;

const JA = `---
wiki:
  path: kotlin/2.2/intro
  locale: ja
  pageKey: kotlin/2.2/intro
---

日本語のまま。
`;

describe("locale association and stale detection", () => {
  it("treats locales as the same pageKey and strips a legacy locale suffix", () => {
    expect(
      sharedPageKey({ documentId: "kotlin", version: "2.2", locale: "zh-CN", pageKey: "kotlin/2.2/intro" }),
    ).toBe("kotlin/2.2/intro");
    expect(
      sharedPageKey({ documentId: "kotlin", version: "2.2", locale: "en", pageKey: "kotlin/2.2/intro/en" }),
    ).toBe("kotlin/2.2/intro");
  });

  it("marks en and ja outdated when zh-CN is updated, without overwriting those files", () => {
    const vault = new MemoryVault({
      "docs/kotlin/2.2/en/intro.md": EN,
      "docs/kotlin/2.2/ja/intro.md": JA,
      ".wiki-sync/documents/kotlin.yaml": stringifyDocumentManifest(manifest()),
    });
    const updated = markTranslationsStale(manifest(), {
      versionId: "2.2",
      pageKey: "kotlin/2.2/intro",
      sourceLocale: "zh-CN",
      at: 42,
    });
    const page = updated.versions[0].pages[0];
    expect(page.locales["zh-CN"].stale).toBe(false);
    expect(page.locales.en.stale).toBe(true);
    expect(page.locales.ja.stale).toBe(true);
    expect(page.locales.en.sourceLocale).toBe("zh-CN");
    expect(page.locales.en.staleSince).toBe(42);
    expect(updated.versions[0].locales.en.stale).toBe(true);
    expect(updated.versions[0].locales["zh-CN"].stale).toBe(false);
    expect(page.locales.en.localPath).toBe("docs/kotlin/2.2/en/intro.md");
    expect(page.locales.en.remotePath).toBe("kotlin/2.2/intro");
    expect(siblingLocalePaths(page, "zh-CN")).toEqual([
      "docs/kotlin/2.2/en/intro.md",
      "docs/kotlin/2.2/ja/intro.md",
    ]);
    expect(vault.files.get("docs/kotlin/2.2/en/intro.md")).toBe(EN);
    expect(vault.files.get("docs/kotlin/2.2/ja/intro.md")).toBe(JA);
  });

  it("does not let a Chinese pageKey update point at a different English remote path", () => {
    const updated = markTranslationsStale(manifest(), {
      versionId: "2.2",
      pageKey: "kotlin/2.2/intro",
      sourceLocale: "zh-CN",
      at: 1,
    });
    expect(updated.versions[0].pages[0].locales.en.remotePath).toBe("kotlin/2.2/intro");
    expect(updated.versions[0].pages[0].locales["zh-CN"].remotePath).toBe("kotlin/2.2/intro");
    expect(updated.versions[0].pages[0].pageKey).toBe("kotlin/2.2/intro");
  });
});
