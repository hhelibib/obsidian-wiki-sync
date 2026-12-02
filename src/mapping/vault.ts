import { DEFAULT_MAPPING_CONFIG, type WikiMappingConfig } from "../types";
import { parseMappingConfig } from "./config";

export const MAPPING_CONFIG_PATHS = [".wiki-sync/config.yaml", ".wiki-sync/config.yml"] as const;

export interface VaultTextAdapter {
  exists(path: string): Promise<boolean>;
  read(path: string): Promise<string>;
}

export interface LoadedMappingConfig {
  config: WikiMappingConfig;
  path: string | null;
  found: boolean;
  error?: string;
}

/**
 * Load project mapping config from the vault. Uses the adapter so a hidden
 * `.wiki-sync` folder can still be read. This is not device-private sync state.
 */
export async function loadVaultMappingConfig(adapter: VaultTextAdapter): Promise<LoadedMappingConfig> {
  for (const path of MAPPING_CONFIG_PATHS) {
    try {
      if (!(await adapter.exists(path))) continue;
    } catch {
      continue;
    }
    try {
      const text = await adapter.read(path);
      return { config: parseMappingConfig(text), path, found: true };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { config: { ...DEFAULT_MAPPING_CONFIG }, path, found: true, error: message };
    }
  }
  return { config: { ...DEFAULT_MAPPING_CONFIG }, path: null, found: false };
}

/** Fill site, locale, and version from plugin settings when the project config omits them. */
export function applyMappingDefaults(
  config: WikiMappingConfig,
  defaults: { siteId?: string; locale?: string; version?: string },
): WikiMappingConfig {
  return {
    ...config,
    siteId: config.siteId || defaults.siteId?.trim() || undefined,
    defaultLocale: config.defaultLocale || defaults.locale?.trim() || undefined,
    defaultVersion: config.defaultVersion || defaults.version?.trim() || undefined,
  };
}
