import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  adoptLegacyToken,
  settingsForSave,
  settingsWithoutToken,
  storeToken,
  WIKI_TOKEN_SECRET_ID,
  type TokenSecretStorage,
} from "../../src/token-store";

const PLACEHOLDER = "test-token-placeholder";
const OTHER = "other-token-placeholder";

class MemorySecrets implements TokenSecretStorage {
  values = new Map<string, string>();
  getSecret(id: string): string | null {
    return this.values.has(id) ? this.values.get(id)! : null;
  }
  setSecret(id: string, secret: string): void {
    this.values.set(id, secret);
  }
}

describe("token store", () => {
  it("adopts a legacy placeholder without replacing a stored secret", () => {
    const empty = new MemorySecrets();
    const migrated = adoptLegacyToken(empty, PLACEHOLDER);
    expect(migrated).toEqual({ token: PLACEHOLDER, stripLegacy: true });
    expect(empty.getSecret(WIKI_TOKEN_SECRET_ID)).toBe(PLACEHOLDER);

    const already = new MemorySecrets();
    already.setSecret(WIKI_TOKEN_SECRET_ID, OTHER);
    expect(adoptLegacyToken(already, PLACEHOLDER)).toEqual({ token: OTHER, stripLegacy: true });
    expect(already.getSecret(WIKI_TOKEN_SECRET_ID)).toBe(OTHER);

    const fresh = new MemorySecrets();
    fresh.setSecret(WIKI_TOKEN_SECRET_ID, PLACEHOLDER);
    expect(adoptLegacyToken(fresh, "")).toEqual({ token: PLACEHOLDER, stripLegacy: false });
  });

  it("clears a secret with an empty string and strips it from saved settings", () => {
    const cleared = new MemorySecrets();
    cleared.setSecret(WIKI_TOKEN_SECRET_ID, PLACEHOLDER);
    storeToken(cleared, "  ");
    expect(cleared.getSecret(WIKI_TOKEN_SECRET_ID)).toBe("");

    const original = {
      baseUrl: "https://wiki.example.com",
      apiToken: PLACEHOLDER,
      siteId: "00000000-0000-4000-8000-000000000000",
    };
    const saved = settingsWithoutToken(original);
    expect(saved.apiToken).toBe("");
    expect(saved.baseUrl).toBe(original.baseUrl);
    expect(original.apiToken).toBe(PLACEHOLDER);
    expect(settingsForSave(original, false).apiToken).toBe(PLACEHOLDER);
    expect(settingsForSave(original, true).apiToken).toBe("");
  });

  it("keeps the example data file free of a token", () => {
    const exampleText = readFileSync(new URL("../../data.example.json", import.meta.url), "utf8");
    const example = JSON.parse(exampleText) as { schemaVersion?: number; settings?: { apiToken?: string } };
    expect(example.schemaVersion).toBe(1);
    expect(example.settings?.apiToken).toBe("");
    expect(exampleText.includes("eyJ")).toBe(false);
  });
});
