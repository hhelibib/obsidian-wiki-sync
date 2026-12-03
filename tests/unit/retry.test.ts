import { describe, expect, it } from "vitest";
import { WikiHttpError } from "../../src/api/http-client";
import {
  isTransientError,
  retryDelayMs,
  retryOnTransientError,
} from "../../src/api/retry";

describe("retryOnTransientError", () => {
  it("does not retry a generic error that has no HTTP status", async () => {
    let calls = 0;
    await expect(
      retryOnTransientError(async () => {
        calls += 1;
        throw new Error("boom");
      }, { attempts: 3, sleep: async () => undefined }),
    ).rejects.toThrow("boom");
    expect(calls).toBe(1);
  });

  it("does not retry a 4xx client error other than 429", async () => {
    let calls = 0;
    await expect(
      retryOnTransientError(async () => {
        calls += 1;
        throw new WikiHttpError(400, "bad");
      }, { sleep: async () => undefined }),
    ).rejects.toMatchObject({ status: 400 });
    expect(calls).toBe(1);
  });

  it("retries 503 and 429 with exponential backoff, then succeeds", async () => {
    let calls = 0;
    const delays: number[] = [];
    const value = await retryOnTransientError(
      async () => {
        calls += 1;
        if (calls === 1) throw new WikiHttpError(503, "busy");
        if (calls === 2) throw new WikiHttpError(429, "slow down");
        return "ok";
      },
      {
        attempts: 3,
        baseDelayMs: 200,
        sleep: async (ms) => {
          delays.push(ms);
        },
      },
    );
    expect(value).toBe("ok");
    expect(calls).toBe(3);
    expect(delays).toEqual([200, 400]);
    expect(retryDelayMs(1, { baseDelayMs: 200 })).toBe(200);
    expect(retryDelayMs(2, { baseDelayMs: 200 })).toBe(400);
    expect(retryDelayMs(8, { baseDelayMs: 200, maxDelayMs: 2000 })).toBe(2000);
  });

  it("retries known network codes but not a user abort", async () => {
    expect(isTransientError(Object.assign(new Error("reset"), { code: "ECONNRESET" }))).toBe(true);
    const aborted = Object.assign(new Error("aborted"), { name: "AbortError" });
    expect(isTransientError(aborted)).toBe(false);
    let calls = 0;
    await expect(
      retryOnTransientError(async () => {
        calls += 1;
        throw aborted;
      }, { sleep: async () => undefined }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(calls).toBe(1);
  });

  it("stops when the signal is aborted between attempts", async () => {
    const signal = AbortSignal.abort();
    let calls = 0;
    await expect(
      retryOnTransientError(async () => {
        calls += 1;
        return "no";
      }, { signal, sleep: async () => undefined }),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(calls).toBe(0);
  });

  it("uses Retry-After seconds instead of the exponential fallback", async () => {
    const delays: number[] = [];
    let calls = 0;
    const error = new WikiHttpError(429, "slow down", { "Retry-After": "3" });
    const value = await retryOnTransientError(
      async () => {
        calls += 1;
        if (calls === 1) throw error;
        return "ok";
      },
      {
        attempts: 2,
        baseDelayMs: 200,
        sleep: async (ms) => {
          delays.push(ms);
        },
      },
    );
    expect(value).toBe("ok");
    expect(delays).toEqual([3000]);
    expect(retryDelayMs(1, { baseDelayMs: 200 }, error)).toBe(3000);
  });
});
