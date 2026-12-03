import { describe, expect, it } from "vitest";
import {
  applyReviewStale,
  canPublishWithReview,
  createReviewBatch,
  decideReviewBatch,
  evaluateReviewFreshness,
  hashManifestRevision,
  hashReviewContent,
  parseReviewBatch,
  reviewHashInputFromMarkdown,
  stringifyReviewBatch,
} from "../../src/collaboration";
import { parseDocumentManifest } from "../../src/documents/manifest";

const baseMarkdown = `---
wiki:
  path: kotlin/2.3/intro
  title: Intro
  locale: zh-CN
  publishState: draft
  tags: [Guide]
---
Hello world
`;

function manifest() {
  return parseDocumentManifest(`documentId: kotlin
locales: [zh-CN, en]
versions:
  - id: "2.3"
    status: draft
    createdAt: 2
    pages:
      - pageKey: kotlin/2.3/intro
        locales:
          zh-CN:
            localPath: docs/kotlin/2.3/zh-CN/intro.md
            remotePath: kotlin/2.3/intro
            stale: false
          en:
            localPath: docs/kotlin/2.3/en/intro.md
            remotePath: kotlin/2.3/intro
            stale: false
`);
}

describe("review content hash lock", () => {
  it("changes the hash when body, publish metadata, or attachments change", async () => {
    const base = reviewHashInputFromMarkdown("docs/kotlin/2.3/zh-CN/intro.md", baseMarkdown, {
      assetHashes: { "attachments/one.png": "aaa" },
    });
    const original = await hashReviewContent(base);
    expect(original).toMatch(/^[a-f0-9]{64}$/);
    expect(await hashReviewContent({ ...base, body: "Hello world\r\n" })).toBe(original);

    const bodyChanged = await hashReviewContent({ ...base, body: "Hello world!" });
    const titleChanged = await hashReviewContent({ ...base, title: "Intro v2" });
    const stateChanged = await hashReviewContent({ ...base, publishState: "published" });
    const assetChanged = await hashReviewContent({ ...base, assetHashes: { "attachments/one.png": "bbb" } });
    expect(new Set([original, bodyChanged, titleChanged, stateChanged, assetChanged]).size).toBe(5);
  });

  it("locks submitted hashes on approve and blocks publish after any page changes", async () => {
    const zh = await hashReviewContent(reviewHashInputFromMarkdown("docs/kotlin/2.3/zh-CN/intro.md", baseMarkdown));
    const en = await hashReviewContent(
      reviewHashInputFromMarkdown("docs/kotlin/2.3/en/intro.md", baseMarkdown.replace("zh-CN", "en")),
    );
    const revision = await hashManifestRevision(manifest(), "2.3");
    const submitted = createReviewBatch({
      id: "kotlin-2.3-1",
      documentId: "kotlin",
      versionId: "2.3",
      items: [
        { localPath: "docs/kotlin/2.3/zh-CN/intro.md", pageKey: "kotlin/2.3/intro", locale: "zh-CN", submittedHash: zh },
        { localPath: "docs/kotlin/2.3/en/intro.md", pageKey: "kotlin/2.3/intro", locale: "en", submittedHash: en },
      ],
      requestedBy: { name: "Ada" },
      manifestRevision: revision,
      at: 10,
    });
    expect(submitted.submittedAt).toBe(10);
    const approved = decideReviewBatch(submitted, "approved", { name: "Bea" }, "lgtm", 11);
    expect(approved.items[0].approvedHash).toBe(zh);
    expect(canPublishWithReview({ requireReview: true, batch: approved }).allowed).toBe(true);

    const unchanged = evaluateReviewFreshness({
      batch: approved,
      currentHashes: {
        "docs/kotlin/2.3/zh-CN/intro.md": zh,
        "docs/kotlin/2.3/en/intro.md": en,
      },
      manifestRevision: revision,
    });
    expect(unchanged).toMatchObject({ fresh: true, reason: "hashes-match" });

    const changedZh = await hashReviewContent(
      reviewHashInputFromMarkdown("docs/kotlin/2.3/zh-CN/intro.md", baseMarkdown.replace("Hello world", "Changed")),
    );
    const freshness = evaluateReviewFreshness({
      batch: approved,
      currentHashes: {
        "docs/kotlin/2.3/zh-CN/intro.md": changedZh,
        "docs/kotlin/2.3/en/intro.md": en,
      },
      manifestRevision: revision,
    });
    expect(freshness.fresh).toBe(false);
    expect(freshness.staleItems).toEqual(["docs/kotlin/2.3/zh-CN/intro.md"]);
    const stale = applyReviewStale(approved, freshness);
    expect(stale.stale).toBe(true);
    expect(stale.items[0].stale).toBe(true);
    expect(stale.items[1].stale).not.toBe(true);
    expect(canPublishWithReview({ requireReview: true, batch: stale })).toEqual({
      allowed: false,
      reason: "batch-stale",
    });
  });

  it("treats a manifest path or page-key change as stale", async () => {
    const hash = await hashReviewContent(reviewHashInputFromMarkdown("docs/kotlin/2.3/zh-CN/intro.md", baseMarkdown));
    const original = await hashManifestRevision(manifest(), "2.3");
    const moved = parseDocumentManifest(`documentId: kotlin
locales: [zh-CN, en]
versions:
  - id: "2.3"
    status: draft
    createdAt: 2
    pages:
      - pageKey: kotlin/2.3/intro
        locales:
          zh-CN:
            localPath: docs/kotlin/2.3/zh-CN/intro.md
            remotePath: kotlin/2.3/moved
            stale: false
          en:
            localPath: docs/kotlin/2.3/en/intro.md
            remotePath: kotlin/2.3/intro
            stale: false
`);
    const batch = decideReviewBatch(
      createReviewBatch({
        id: "rev",
        items: [{ localPath: "docs/kotlin/2.3/zh-CN/intro.md", submittedHash: hash }],
        manifestRevision: original,
      }),
      "approved",
      { name: "Bea" },
    );
    const freshness = evaluateReviewFreshness({
      batch,
      currentHashes: { "docs/kotlin/2.3/zh-CN/intro.md": hash },
      manifestRevision: await hashManifestRevision(moved, "2.3"),
    });
    expect(freshness).toMatchObject({ fresh: false, reason: "manifest-changed" });
  });

  it("round-trips hash lock fields through review YAML", () => {
    const batch = decideReviewBatch(
      createReviewBatch({
        id: "roundtrip",
        documentId: "kotlin",
        versionId: "2.3",
        items: [{ localPath: "a.md", submittedHash: "abc" }],
        manifestRevision: "rev-1",
        at: 20,
      }),
      "approved",
      { name: "Bea" },
      "ok",
      21,
    );
    const parsed = parseReviewBatch(stringifyReviewBatch(batch));
    expect(parsed).toMatchObject({
      id: "roundtrip",
      submittedAt: 20,
      reviewedAt: 21,
      reviewedBy: { name: "Bea" },
      comment: "ok",
      manifestRevision: "rev-1",
      items: [{ localPath: "a.md", submittedHash: "abc", approvedHash: "abc" }],
    });
  });

  it("does not treat pages outside the batch as missing hashes", async () => {
    const enHash = await hashReviewContent(reviewHashInputFromMarkdown("docs/kotlin/2.3/en/intro.md", baseMarkdown));
    const batch = decideReviewBatch(
      createReviewBatch({
        id: "en-only",
        documentId: "kotlin",
        versionId: "2.3",
        locales: ["en"],
        items: [{ localPath: "docs/kotlin/2.3/en/intro.md", locale: "en", submittedHash: enHash }],
      }),
      "approved",
      { name: "Bea" },
    );
    const freshness = evaluateReviewFreshness({
      batch,
      currentHashes: { "docs/kotlin/2.3/en/intro.md": enHash },
    });
    expect(freshness).toMatchObject({ fresh: true, reason: "hashes-match" });
  });

  it("marks incomplete input when a batch item is missing from currentHashes", async () => {
    const enHash = await hashReviewContent(reviewHashInputFromMarkdown("docs/kotlin/2.3/en/intro.md", baseMarkdown));
    const batch = decideReviewBatch(
      createReviewBatch({
        id: "en-only",
        items: [
          { localPath: "docs/kotlin/2.3/en/intro.md", locale: "en", submittedHash: enHash },
          { localPath: "docs/kotlin/2.3/zh-CN/intro.md", locale: "zh-CN", submittedHash: "locked" },
        ],
        locales: ["en", "zh-CN"],
      }),
      "approved",
      { name: "Bea" },
    );
    const freshness = evaluateReviewFreshness({
      batch,
      currentHashes: { "docs/kotlin/2.3/en/intro.md": enHash },
    });
    expect(freshness.fresh).toBe(false);
    expect(freshness.reason).toBe("incomplete-input");
    expect(freshness.staleItems).toEqual(["docs/kotlin/2.3/zh-CN/intro.md"]);
  });
});
