/**
 * Wiki.js personal access token persistence.
 *
 * The value is stored with Obsidian's SecretStorage (`app.secretStorage`),
 * which shipped in 1.11.4. Desktop 1.11.5 encrypts that store with the OS
 * keychain. `saveData()` only receives settings whose `apiToken` is empty.
 *
 * @see https://docs.obsidian.md/plugins/guides/secret-storage
 * @see https://docs.obsidian.md/Reference/TypeScript+API/SecretStorage/setSecret
 */
export const WIKI_TOKEN_SECRET_ID = "wiki-sync-api-token";

/** Subset of the public SecretStorage API this plugin calls. */
export interface TokenSecretStorage {
  getSecret(id: string): string | null;
  setSecret(id: string, secret: string): void;
}

export interface TokenAdoption {
  /** Token to keep in memory. This is not written to data.json. */
  token: string;
  /** True when saved data still contains a legacy token that must be cleared. */
  stripLegacy: boolean;
}

/**
 * Move a legacy data.json token into SecretStorage.
 * An existing non-empty secret is kept, so a newer Keychain value is not
 * replaced by an older copy of data.json. Either way the legacy value is
 * marked for removal from data.json.
 */
export function adoptLegacyToken(
  storage: TokenSecretStorage,
  legacyToken: string | null | undefined,
  secretId = WIKI_TOKEN_SECRET_ID,
): TokenAdoption {
  const legacy = (legacyToken ?? "").trim();
  const stored = (storage.getSecret(secretId) ?? "").trim();
  if (!legacy) return { token: stored, stripLegacy: false };
  if (!stored) storage.setSecret(secretId, legacy);
  return { token: stored || legacy, stripLegacy: true };
}

/** The published API has no delete method; an empty string replaces the value. */
export function storeToken(storage: TokenSecretStorage, token: string, secretId = WIKI_TOKEN_SECRET_ID): void {
  storage.setSecret(secretId, token.trim());
}

export function settingsWithoutToken<T extends { apiToken: string }>(settings: T): T {
  return { ...settings, apiToken: "" };
}

/** Drop the token from data.json only after SecretStorage holds it. */
export function settingsForSave<T extends { apiToken: string }>(settings: T, tokenIsSecret: boolean): T {
  return tokenIsSecret ? settingsWithoutToken(settings) : settings;
}
