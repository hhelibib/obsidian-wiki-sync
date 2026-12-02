import { describe, expect, it } from "vitest";
import { applyVersionCopy } from "../../src/documents/vault";
import { parseDocumentManifest, stringifyDocumentManifest } from "../../src/documents/manifest";
import { archiveVersion, canTransitionVersionStatus, transitionVersionStatus } from "../../src/documents/status";
import {
  assertCopyDoesNotMutateSource,
  createDocumentVersion,
  planVersionCopy,
} from "../../src/documents/versions";
import { MemoryVault } from "../helpers/memory-vault";

const ZH_22 = `---
wiki:
  documentId: kotlin
  version: "2.2"
  locale: zh-CN
  path: kotlin/2.2/intro
  pageKey: kotlin/2.2/intro
  title: Kotlin 入门
---

2.2 中文正文。
`;

const EN_22 = `---
wiki:
  documentId: kotlin
  version: "2.2"
  locale: en
  path: kotlin/2.2/intro
  pageKey: kotlin/2.2/intro
  title: Kotlin Intro
---

2.2 English body.
`;

function kotlinManifest() {
  return parseDocumentManifest(`documentId: kotlin
title: Kotlin
defaultVersion: "2.2"
sourceLocale: zh-CN
locales: [zh-CN, en]
versions:
  - id: "2.2"
    status: active
    createdAt: 1
    localRoot: docs/kotlin/2.2
    remoteRoot: kotlin/2.2
    locales:
      zh-CN:
        localRoot: docs/kotlin/2.2/zh-CN
        publishStatus: published
        stale: false
      en:
        localRoot: docs/kotlin/2.2/en
        publishStatus: published
        stale: false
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
`);
}

describe("technical versions", () => {
  it("creates a new version without changing existing versions or defaultVersion", () => {
    const created = createDocumentVersion(kotlinManifest(), {
      versionId: "2.3",
      localRoot: "docs/kotlin/2.3",
      remoteRoot: "kotlin/2.3",
      locales: ["zh-CN", "en"],
      at: 9,
    });
    expect(created.defaultVersion).toBe("2.2");
    expect(created.versions.map((version) => version.id)).toEqual(["2.2", "2.3"]);
    const original = created.versions.find((version) => version.id === "2.2")!;
    expect(original.pages).toHaveLength(1);
    expect(original.pages[0].locales["zh-CN"].remotePath).toBe("kotlin/2.2/intro");
    const next = created.versions.find((version) => version.id === "2.3")!;
    expect(next.status).toBe("draft");
    expect(next.pages).toEqual([]);
  });

  it("copies Kotlin 2.2 into 2.3 without mutating 2.2 pages or files", async () => {
    const manifest = kotlinManifest();
    const plan = planVersionCopy(manifest, {
      sourceVersion: "2.2",
      targetVersion: "2.3",
      files: [
        { localPath: "docs/kotlin/2.2/zh-CN/intro.md", markdown: ZH_22 },
        { localPath: "docs/kotlin/2.2/en/intro.md", markdown: EN_22 },
      ],
      at: 20,
    });
    assertCopyDoesNotMutateSource(plan);
    expect(plan.files).toHaveLength(2);
    for (const file of plan.files) {
      expect(file.toPath).toContain("/2.3/");
      expect(file.toPath).not.toContain("/2.2/");
      expect(file.nextRemotePath).toBe("kotlin/2.3/intro");
      expect(file.nextPageKey).toBe("kotlin/2.3/intro");
      expect(file.previousPageKey).toBe("kotlin/2.2/intro");
      expect(file.nextMarkdown).toContain("version: \"2.3\"");
      expect(file.nextMarkdown).not.toContain("version: \"2.2\"");
    }

    const vault = new MemoryVault({
      "docs/kotlin/2.2/zh-CN/intro.md": ZH_22,
      "docs/kotlin/2.2/en/intro.md": EN_22,
      ".wiki-sync/documents/kotlin.yaml": stringifyDocumentManifest(manifest),
    });
    const snapshot = new Map(vault.files);
    await applyVersionCopy(vault, plan);

    expect(vault.files.get("docs/kotlin/2.2/zh-CN/intro.md")).toBe(ZH_22);
    expect(vault.files.get("docs/kotlin/2.2/en/intro.md")).toBe(EN_22);
    expect(vault.files.get("docs/kotlin/2.3/zh-CN/intro.md")).toContain("2.2 中文正文");
    expect(vault.files.get("docs/kotlin/2.3/zh-CN/intro.md")).toContain("kotlin/2.3/intro");
    expect(vault.files.get("docs/kotlin/2.3/en/intro.md")).toContain("2.2 English body");
    expect(vault.files.get("docs/kotlin/2.3/en/intro.md")).toContain('locale: en');

    const saved = parseDocumentManifest(vault.files.get(".wiki-sync/documents/kotlin.yaml")!);
    expect(saved.defaultVersion).toBe("2.2");
    const v22 = saved.versions.find((version) => version.id === "2.2")!;
    const v23 = saved.versions.find((version) => version.id === "2.3")!;
    expect(v22.pages[0].locales["zh-CN"].remotePath).toBe("kotlin/2.2/intro");
    expect(v23.pages[0].pageKey).toBe("kotlin/2.3/intro");
    expect(v23.pages[0].locales["zh-CN"].remotePath).toBe("kotlin/2.3/intro");
    expect(v23.copiedFrom).toBe("2.2");
    expect(v22.pages[0].pageKey).not.toBe(v23.pages[0].pageKey);

    for (const [path, content] of snapshot) {
      if (path.startsWith("docs/kotlin/2.2/")) expect(vault.files.get(path)).toBe(content);
    }
  });

  it("follows the status workflow and keeps archived content", () => {
    expect(canTransitionVersionStatus("active", "archived")).toBe(true);
    expect(canTransitionVersionStatus("archived", "active")).toBe(false);
    const archived = archiveVersion(kotlinManifest(), "2.2");
    const version = archived.versions[0];
    expect(version.status).toBe("archived");
    expect(version.pages).toHaveLength(1);
    expect(version.pages[0].locales["zh-CN"].localPath).toBe("docs/kotlin/2.2/zh-CN/intro.md");
    expect(archived.defaultVersion).toBe("2.2");
    expect(() => transitionVersionStatus(archived, "2.2", "draft")).toThrow(/不能从 archived 转到 draft/);
  });
});
