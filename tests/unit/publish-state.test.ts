import { describe, expect, it } from "vitest";
import { isDropRequested, readPluginPublishState, toWikiPublishState } from "../../src/documents/publish-state";

describe("publish-state", () => {
  it("reads nested publishState and legacy wikiPublishState", () => {
    expect(readPluginPublishState({ wiki: { publishState: "drop" } })).toMatchObject({
      state: "drop",
      conflict: false,
    });
    expect(readPluginPublishState({ wikiPublishState: "published" })).toMatchObject({
      state: "published",
      conflict: false,
    });
  });

  it("flags conflicting nested vs legacy values", () => {
    const result = readPluginPublishState({
      wikiPublishState: "drop",
      wiki: { publishState: "published" },
    });
    expect(result.conflict).toBe(true);
    expect(result.state).toBeNull();
  });

  it("never sends drop as Wiki.js publishState", () => {
    expect(toWikiPublishState("drop")).toBe("draft");
    expect(isDropRequested("drop")).toBe(true);
  });
});
