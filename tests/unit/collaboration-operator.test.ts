import { describe, expect, it } from "vitest";
import {
  appendSyncHistory,
  attachOperatorToReport,
  historyEntriesFromReport,
  operatorHasSecrets,
  parseOperator,
  resolveVerifiedOperator,
  sanitizeOperator,
} from "../../src/collaboration/operator";
import { buildSyncReport } from "../../src/types/sync";

describe("sync operators", () => {
  it("parses a whoami profile and drops token fields", () => {
    const operator = parseOperator({
      id: "user-1",
      name: "Ada",
      email: "ada@example.com",
      token: "should-not-be-kept",
      apiToken: "nope",
    });
    expect(operator).toEqual({ name: "Ada", userId: "user-1", email: "ada@example.com" });
    expect(operator && "token" in operator).toBe(false);
    expect(sanitizeOperator({ name: "Ada", password: "secret" })).toEqual({ name: "Ada" });
    expect(operatorHasSecrets({ name: "Ada", apiToken: "secret" })).toBe(true);
    expect(operatorHasSecrets({ name: "Ada" })).toBe(false);
  });

  it("records the operator on sync history without a token", () => {
    const report = attachOperatorToReport(
      buildSyncReport(1, 0, [{ localPath: "docs/a.md", wikiPath: "a", action: "updated", message: "仅本地有变化" }]),
      { name: "Ada", userId: "user-1" },
    );
    expect(report.operator).toEqual({ name: "Ada", userId: "user-1" });
    const entries = historyEntriesFromReport(report);
    expect(entries).toHaveLength(1);
    expect(entries[0]?.operator).toEqual({ name: "Ada", userId: "user-1" });
    expect(JSON.stringify(entries)).not.toMatch(/token|secret|password/i);
    const history = appendSyncHistory([{ at: 0, localPath: "old.md", action: "created" }], entries, 2);
    expect(history).toHaveLength(2);
    expect(history[1]?.localPath).toBe("docs/a.md");
  });
  it("does not attribute a later failed or switched whoami call to the previous user", async () => {
    const alice = { name: "Ada", userId: "user-a" };
    const first = await resolveVerifiedOperator(async () => alice);
    expect(first).toEqual({ operator: alice, operatorVerified: true, operatorSource: "whoami" });
    const withAlice = attachOperatorToReport(
      buildSyncReport(1, 0, [{ localPath: "a.md", action: "updated" }]),
      first,
    );
    expect(withAlice.operator).toEqual(alice);
    expect(withAlice.operatorVerified).toBe(true);

    const offline = await resolveVerifiedOperator(async () => {
      throw new Error("network down");
    });
    expect(offline).toEqual({ operatorVerified: false, operatorSource: "none" });
    const unverified = attachOperatorToReport(
      buildSyncReport(2, 0, [{ localPath: "b.md", action: "updated" }]),
      offline,
    );
    expect(unverified.operator).toBeUndefined();
    expect(unverified.operatorVerified).toBe(false);
    expect(historyEntriesFromReport(unverified).every((entry) => entry.operator === undefined)).toBe(true);

    const bob = await resolveVerifiedOperator(async () => ({ name: "Bea", userId: "user-b" }));
    const switched = attachOperatorToReport(
      buildSyncReport(3, 0, [{ localPath: "c.md", action: "updated" }]),
      bob,
    );
    expect(switched.operator).toEqual({ name: "Bea", userId: "user-b" });
    expect(switched.operator).not.toEqual(alice);
  });
});
