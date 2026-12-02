import { describe, expect, it } from "vitest";
import {
  appendSyncHistory,
  attachOperatorToReport,
  historyEntriesFromReport,
  operatorHasSecrets,
  parseOperator,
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
});
