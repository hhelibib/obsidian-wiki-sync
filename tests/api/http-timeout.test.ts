import { describe, expect, it } from "vitest";
import { WikiHttpClient, WikiRequestTimeoutError } from "../../src/api/http-client";

const TOKEN = "test-token-placeholder";

describe("WikiHttpClient timeout and cancel", () => {
  it("times out a hanging transport without a status code", async () => {
    const http = new WikiHttpClient("https://wiki.example.com", TOKEN, () => new Promise(() => undefined), 30);
    await expect(http.request("GET", "/_api/users/whoami")).rejects.toBeInstanceOf(WikiRequestTimeoutError);
  });

  it("does not send further work after the caller aborts", async () => {
    const controller = new AbortController();
    let started = 0;
    const http = new WikiHttpClient(
      "https://wiki.example.com",
      TOKEN,
      () => {
        started += 1;
        return new Promise(() => undefined);
      },
      30_000,
    );
    const pending = http.request("GET", "/_api/users/whoami", undefined, undefined, { signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(started).toBe(1);
  });
});