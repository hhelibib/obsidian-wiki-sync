import { readFileSync } from "node:fs";
import {
  adoptLegacyToken,
  settingsForSave,
  settingsWithoutToken,
  storeToken,
  WIKI_TOKEN_SECRET_ID,
  type TokenSecretStorage,
} from "../src/token-store.ts";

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

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

const empty = new MemorySecrets();
const migrated = adoptLegacyToken(empty, PLACEHOLDER);
assert(migrated.stripLegacy, "legacy token should be stripped");
assert(migrated.token === PLACEHOLDER, "legacy token should be adopted");
assert(empty.getSecret(WIKI_TOKEN_SECRET_ID) === PLACEHOLDER, "secret storage should receive the legacy token");

const already = new MemorySecrets();
already.setSecret(WIKI_TOKEN_SECRET_ID, OTHER);
const kept = adoptLegacyToken(already, PLACEHOLDER);
assert(kept.stripLegacy, "legacy copy should still be stripped when a secret exists");
assert(kept.token === OTHER, "existing secret should win over a legacy copy");
assert(already.getSecret(WIKI_TOKEN_SECRET_ID) === OTHER, "existing secret should not be overwritten");

const fresh = new MemorySecrets();
fresh.setSecret(WIKI_TOKEN_SECRET_ID, PLACEHOLDER);
const loaded = adoptLegacyToken(fresh, "");
assert(!loaded.stripLegacy, "empty legacy token should not force a rewrite");
assert(loaded.token === PLACEHOLDER, "stored token should load when data.json has none");

const cleared = new MemorySecrets();
cleared.setSecret(WIKI_TOKEN_SECRET_ID, PLACEHOLDER);
storeToken(cleared, "  ");
assert(cleared.getSecret(WIKI_TOKEN_SECRET_ID) === "", "clearing should overwrite the secret with an empty string");

const original = {
  baseUrl: "https://wiki.example.com",
  apiToken: PLACEHOLDER,
  siteId: "00000000-0000-4000-8000-000000000000",
};
const saved = settingsWithoutToken(original);
assert(saved.apiToken === "", "data.json settings should not contain the token");
assert(saved.baseUrl === original.baseUrl && saved.siteId === original.siteId, "other settings should be preserved");
assert(original.apiToken === PLACEHOLDER, "stripping should not mutate in-memory settings");
const keptOnDisk = settingsForSave(original, false);
assert(keptOnDisk.apiToken === PLACEHOLDER, "token stays in data.json until secret storage accepts it");
assert(settingsForSave(original, true).apiToken === "", "token leaves data.json after secret storage accepts it");

const example = JSON.parse(readFileSync(new URL("../data.example.json", import.meta.url), "utf8")) as {
  settings?: { apiToken?: string };
};
assert(example.settings?.apiToken === "", "example token must stay empty");
const exampleText = readFileSync(new URL("../data.example.json", import.meta.url), "utf8");
assert(!exampleText.includes("eyJ"), "example file must not contain a token-shaped value");

console.log("token store checks ok");
