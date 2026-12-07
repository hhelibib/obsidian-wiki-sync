import { describe, expect, it } from "vitest";
import { WikiHttpError } from "../../src/api/http-client";
import { buildDeletionPlanItem, executeDeletion, extractRemoteVersionCode, embedVersionMetadata } from "../../src/deletion";
import type { DocumentSyncState } from "../../src/sync/state";

function state(partial: Partial<DocumentSyncState> = {}): DocumentSyncState {
  return {
    siteId: "site-1",
    documentId: "doc",
    versionCode: "2.3.0",
    locale: "zh-CN",
    pageKey: "doc/install",
    localPath: "notes/install.md",
    remotePath: "docs/install",
    remotePageId: "page-1",
    baseHash: "base",
    remoteHash: "remote-base",
    lastSyncedAt: 1,
    lastDirection: "push",
    conflictStatus: "none",
    publishState: "drop",
    ...partial,
  };
}

describe("deletion plan and execute", () => {
  it("blocks unclaimed and hash-mismatched deletes", () => {
    expect(buildDeletionPlanItem({ state: state({ remotePageId: undefined }), claimed: false }).status).toBe(
      "blocked-unclaimed",
    );
    expect(
      buildDeletionPlanItem({
        state: state(),
        claimed: true,
        observedRemoteHash: "changed",
      }).status,
    ).toBe("blocked-hash-mismatch");
  });

  it("blocks when baseline or observed hash is missing (P1-04)", () => {
    expect(
      buildDeletionPlanItem({
        state: state({ remoteHash: undefined, baseHash: "" }),
        claimed: true,
        observedRemoteHash: "remote-base",
      }).status,
    ).toBe("blocked-missing-hash");
    expect(
      buildDeletionPlanItem({
        state: state(),
        claimed: true,
        observedRemoteHash: null,
      }).status,
    ).toBe("blocked-missing-hash");
  });

  it("blocks deleting when remote version is higher", () => {
    const plan = buildDeletionPlanItem({
      state: state({ versionCode: "2.2.0" }),
      claimed: true,
      observedRemoteHash: "remote-base",
      remoteVersionCode: "2.3.0",
    });
    expect(plan.status).toBe("blocked-version");
  });

  it("creates a confirmable plan and executes idempotently on 404", async () => {
    const plan = buildDeletionPlanItem({
      state: state(),
      claimed: true,
      observedRemoteHash: "remote-base",
      remoteVersionCode: "2.3.0",
    });
    expect(plan.status).toBe("pending-confirm");
    expect(plan.selected).toBe(true);

    const deleted = await executeDeletion({
      plan,
      client: {
        async deletePage() {
          /* ok */
        },
      },
      operatorLabel: "tester",
      now: 100,
    });
    expect(deleted.plan.status).toBe("deleted");
    expect(deleted.tombstone?.localPath).toBe("notes/install.md");

    const absent = await executeDeletion({
      plan,
      client: {
        async deletePage() {
          throw new WikiHttpError(404, "gone");
        },
      },
      now: 200,
    });
    expect(absent.plan.status).toBe("already-absent");
  });

  it("revalidates identity and hash before DELETE (P1-04)", async () => {
    const plan = buildDeletionPlanItem({
      state: state(),
      claimed: true,
      observedRemoteHash: "remote-base",
      remoteVersionCode: "2.3.0",
    });
    let deleted = false;
    const blocked = await executeDeletion({
      plan,
      revalidate: {
        remotePageId: "page-1",
        remotePath: "docs/install",
        locale: "zh-CN",
        contentHash: "changed-after-preview",
      },
      client: {
        async deletePage() {
          deleted = true;
        },
      },
      now: 300,
    });
    expect(blocked.plan.status).toBe("blocked-hash-mismatch");
    expect(deleted).toBe(false);

    const pathChanged = await executeDeletion({
      plan,
      revalidate: {
        remotePageId: "page-1",
        remotePath: "docs/other",
        locale: "zh-CN",
        contentHash: "remote-base",
      },
      client: {
        async deletePage() {
          deleted = true;
        },
      },
      now: 301,
    });
    expect(pathChanged.plan.status).toBe("blocked-identity-changed");
    expect(deleted).toBe(false);
  });

  it("does not tombstone when DELETE 5xx and GET is non-404 (P1-05)", async () => {
    const plan = buildDeletionPlanItem({
      state: state(),
      claimed: true,
      observedRemoteHash: "remote-base",
      remoteVersionCode: "2.3.0",
    });

    const stillThere = await executeDeletion({
      plan,
      client: {
        async deletePage() {
          throw new WikiHttpError(503, "unavailable");
        },
        async getPage() {
          return { kind: "exists" as const, id: "page-1" };
        },
      },
      now: 400,
    });
    expect(stillThere.plan.status).toBe("failed");
    expect(stillThere.tombstone).toBeUndefined();

    const unknown = await executeDeletion({
      plan,
      client: {
        async deletePage() {
          throw new WikiHttpError(500, "boom");
        },
        async getPage() {
          return { kind: "error" as const, message: "forbidden", status: 403 };
        },
      },
      now: 401,
    });
    expect(unknown.plan.status).toBe("outcome-unknown");
    expect(unknown.tombstone).toBeUndefined();

    const gone = await executeDeletion({
      plan,
      client: {
        async deletePage() {
          throw new WikiHttpError(500, "boom");
        },
        async getPage() {
          return { kind: "not-found" as const };
        },
      },
      now: 402,
    });
    expect(gone.plan.status).toBe("already-absent");
    expect(gone.tombstone?.result).toBe("already-absent");
  });

  it("embeds and extracts remote version metadata", () => {
    const embedded = embedVersionMetadata("# Hello\n", {
      documentId: "doc",
      versionCode: "2.3.0",
      pageKey: "doc/install",
      locale: "zh-CN",
    });
    expect(embedded).toContain("versionCode: 2.3.0");
    expect(extractRemoteVersionCode(embedded)).toBe("2.3.0");
  });
});
