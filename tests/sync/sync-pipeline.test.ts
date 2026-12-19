import { describe, expect, it } from "vitest";
import { planSyncPipeline } from "../../src/sync/sync-pipeline";

function plan(direction: "push" | "pull", local: string, remote: string) {
  const body = (value: string) => `---\ntitle: Test\nwiki:\n  documentId: doc-1\n  versionCode: 1.0.0\n  locale: en\n---\n\n${value}\n`;
  const baseText = body("first\n\nsecond");
  const localText = body(local);
  const remoteText = body(remote);
  return planSyncPipeline({
    identity: {
      siteId: "site-1",
      locale: "en",
      documentId: "doc-1",
      versionCode: "1.0.0",
      pageKey: "doc-1/1.0.0/en",
      localPath: "docs/test.md",
      remotePath: "/docs/test",
    },
    version: {
      direction,
      localVersion: "1.0.0",
      remoteVersion: "1.0.0",
      remoteExists: true,
      localFileExists: true,
      scope: { siteId: "site-1", documentId: "doc-1", pageKey: "doc-1/1.0.0/en", locale: "en" },
    },
    conflict: {
      base: {
        contentHash: baseText,
        normalizedContent: baseText,
        pluginProperties: { documentId: "doc-1", versionCode: "1.0.0", locale: "en" },
        obsidianProperties: { title: "Test" },
      },
      local: {
        contentHash: localText,
        normalizedContent: localText,
        pluginProperties: { documentId: "doc-1", versionCode: "1.0.0", locale: "en" },
        obsidianProperties: { title: "Test" },
      },
      remote: {
        contentHash: remoteText,
        normalizedContent: remoteText,
        pluginProperties: { documentId: "doc-1", versionCode: "1.0.0", locale: "en" },
        obsidianProperties: { title: "Test" },
      },
    },
  });
}

describe("directional conflict safety", () => {
  it("blocks Push when only the remote side changed", () => {
    expect(plan("push", "first\n\nsecond", "first\n\nremote-second")).toMatchObject({ blocked: true, conflict: { outcome: "remote-only" } });
  });

  it("blocks Pull when only the local side changed", () => {
    expect(plan("pull", "local-first\n\nsecond", "first\n\nsecond")).toMatchObject({ blocked: true, conflict: { outcome: "local-only" } });
  });

  it("blocks non-overlapping changes until a merge result can be reviewed and applied", () => {
    expect(plan("push", "local-first\n\nsecond", "first\n\nremote-second")).toMatchObject({ blocked: true, conflict: { outcome: "non-overlapping" } });
    expect(plan("pull", "local-first\n\nsecond", "first\n\nremote-second")).toMatchObject({ blocked: true, conflict: { outcome: "non-overlapping" } });
  });
});
