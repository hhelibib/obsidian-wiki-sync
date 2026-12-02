import { describe, expect, it } from "vitest";
import type { WikiPage } from "../../src/api/api-types";
import { evaluatePreWriteRemote, preWriteBlockMessage, revalidateRemoteForWrite } from "../../src/sync/write-guard";
import { withPageWriteLock } from "../../src/sync/write-lock";

const page = (id: string, content: string): WikiPage => ({ id, path: "guides/example", content });

describe("pre-write remote revalidation", () => {
  it("allows an update only when the latest hash still matches the planned hash", () => {
    expect(
      evaluatePreWriteRemote({
        action: "update",
        plannedRemoteHash: "hash-a",
        latestRemoteHash: "hash-a",
        remoteExists: true,
      }),
    ).toEqual({ allow: true, reason: "unchanged" });
  });

  it("aborts when the remote changes after planning and before the write", async () => {
    const planned = "hash-a";
    let current = "hash-a";
    const check = await revalidateRemoteForWrite({
      action: "update",
      plannedRemoteHash: planned,
      loadRemote: async () => {
        current = "hash-b";
        return page("page-1", "changed by someone else");
      },
      hashRemote: async () => current,
    });
    expect(check.allow).toBe(false);
    expect(check.reason).toBe("remote-changed");
    expect(preWriteBlockMessage(check.reason)).toMatch(/规划之后远端页面已被他人修改/);
  });

  it("aborts a create if the path appears after planning", () => {
    expect(
      evaluatePreWriteRemote({
        action: "create",
        plannedRemoteHash: null,
        latestRemoteHash: "new",
        remoteExists: true,
      }),
    ).toEqual({ allow: false, reason: "appeared" });
  });

  it("aborts when the second GET cannot compute a remote hash", () => {
    expect(
      evaluatePreWriteRemote({
        action: "update",
        plannedRemoteHash: "hash-a",
        latestRemoteHash: null,
        remoteExists: true,
      }),
    ).toEqual({ allow: false, reason: "remote-hash-unknown" });
  });
});

describe("in-process page write lock", () => {
  it("runs two writers for the same site and page one after another", async () => {
    const order: number[] = [];
    const first = withPageWriteLock("site", "page-1", async () => {
      order.push(1);
      await new Promise((resolve) => setTimeout(resolve, 30));
      order.push(2);
      return "a";
    });
    const second = withPageWriteLock("site", "page-1", async () => {
      order.push(3);
      return "b";
    });
    await expect(Promise.all([first, second])).resolves.toEqual(["a", "b"]);
    expect(order).toEqual([1, 2, 3]);
  });
});
