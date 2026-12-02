import { describe, expect, it } from "vitest";
import { ownershipFromFrontmatter, resolveOwnership } from "../../src/collaboration/owners";
import { defaultGitWorkflowHook, gitIsRequiredToPublish, runOptionalGitWorkflow } from "../../src/collaboration/git-hooks";
import { REQUIRED_WIKI_SCOPES, assertPersonalAccessToken } from "../../src/collaboration/permissions";
import {
  canPublishWithReview,
  completeReviewedPublish,
  createReviewBatch,
  decideReviewBatch,
} from "../../src/collaboration/review";
import { reservedGitWorkflow } from "../../src/types/collaboration";

describe("owners, review, and git reservations", () => {
  it("reads page owner and language owner from frontmatter", () => {
    const ownership = ownershipFromFrontmatter({
      wiki: {
        owner: "alice",
        languageOwner: "bob",
        localeOwners: { en: "carol", ja: "dora" },
      },
    });
    expect(ownership).toEqual({
      pageOwner: "alice",
      languageOwner: "bob",
      localeOwners: { en: "carol", ja: "dora" },
    });
    expect(resolveOwnership(ownership, "en")).toEqual({ pageOwner: "alice", languageOwner: "bob" });
    expect(resolveOwnership({ pageOwner: "alice", localeOwners: { en: "carol" } }, "en")).toEqual({
      pageOwner: "alice",
      languageOwner: "carol",
    });
  });

  it("allows ordinary publish without review or Git, and supports the review path", () => {
    expect(canPublishWithReview({ requireReview: false, gitHook: reservedGitWorkflow })).toEqual({
      allowed: true,
      reason: "review-not-required",
    });
    expect(gitIsRequiredToPublish(defaultGitWorkflowHook())).toBe(false);

    const requested = createReviewBatch({
      id: "kotlin-2.3-1",
      documentId: "kotlin",
      versionId: "2.3",
      locales: ["zh-CN", "en"],
      items: [
        { localPath: "docs/kotlin/2.3/zh-CN/intro.md", pageKey: "kotlin/2.3/intro", locale: "zh-CN", owner: "alice", languageOwner: "alice", submittedHash: "hash-zh" },
        { localPath: "docs/kotlin/2.3/en/intro.md", pageKey: "kotlin/2.3/intro", locale: "en", owner: "alice", languageOwner: "carol", submittedHash: "hash-en" },
      ],
      requestedBy: { name: "Ada" },
      at: 10,
    });
    expect(requested.status).toBe("pending-review");
    expect(canPublishWithReview({ requireReview: true, batch: requested }).allowed).toBe(false);

    const approved = decideReviewBatch(requested, "approved", { name: "Bea" }, "lgtm", 11);
    expect(approved.status).toBe("approved");
    expect(approved.reviewedBy).toEqual({ name: "Bea" });
    expect(approved.reviewedAt).toBe(11);
    expect(approved.comment).toBe("lgtm");
    expect(approved.submittedAt).toBe(10);
    expect(approved.items.every((item) => item.reviewStatus === "approved")).toBe(true);
    expect(approved.items.map((item) => item.approvedHash)).toEqual(["hash-zh", "hash-en"]);
    expect(canPublishWithReview({ requireReview: true, batch: approved, gitHook: reservedGitWorkflow })).toEqual({
      allowed: true,
      reason: "batch-approved",
    });

    const failed = completeReviewedPublish(approved, false);
    expect(failed.status).toBe("approved");
    const published = completeReviewedPublish(approved, true, 12);
    expect(published.status).toBe("published");
    expect(published.items.every((item) => item.reviewStatus === "published")).toBe(true);
  });

  it("does not make a Git PR the only publish path", async () => {
    const result = await runOptionalGitWorkflow(reservedGitWorkflow, { branch: "review/kotlin-2.3" });
    expect(result).toEqual({ ran: false, createdBranch: false, openedPullRequest: false });
    expect(gitIsRequiredToPublish({ enabled: true, requireForPublish: false })).toBe(false);
    expect(gitIsRequiredToPublish({ enabled: true, requireForPublish: true })).toBe(true);
    expect(canPublishWithReview({ requireReview: true, reviewStatus: "approved", gitHook: { enabled: true, requireForPublish: true } })).toEqual({
      allowed: false,
      reason: "git-required",
    });
  });

  it("documents personal-token scopes and rejects a system API key", () => {
    expect(REQUIRED_WIKI_SCOPES).toEqual(["pages:write", "assets:write"]);
    expect(() => assertPersonalAccessToken("")).toThrow(/个人访问令牌/);
  });
  it("rejects an approved batch that has no locked content hashes", () => {
    const approved = decideReviewBatch(
      createReviewBatch({
        id: "legacy",
        items: [{ localPath: "a.md" }],
        at: 1,
      }),
      "approved",
      { name: "Bea" },
    );
    expect(canPublishWithReview({ requireReview: true, batch: approved })).toEqual({
      allowed: false,
      reason: "batch-missing-hash",
    });
  });
});
