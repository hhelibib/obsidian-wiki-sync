/**
 * Mapping config vault store with lastGood + migration snapshot rollback (ISSUE-090-013).
 * Shared config lives in `.wiki-sync/config.yaml` (not data.json).
 */
import {
  ensureMappingConfigV2FromYaml,
  mappingConfigV2ToYaml,
  rollbackMappingMigration,
  type MappingMigrationSnapshot,
} from "../mapping/mapping-migration";
import { parseMappingConfig } from "../mapping/config";
import { parseMappingConfigV2, serializeMappingConfigV2 } from "../mapping/mapping-config-v2";
import type { MappingConfigV2 } from "../types/mapping-v2";
import { MAPPING_CONFIG_PATHS } from "../mapping/vault";

export const MAPPING_SNAPSHOT_PATH = ".wiki-sync/mapping-migration-snapshot.json";

export interface MappingConfigStoreAdapter {
  exists(path: string): Promise<boolean>;
  read(path: string): Promise<string>;
  write(path: string, text: string): Promise<void>;
}

export interface MappingConfigStoreState {
  config: MappingConfigV2 | null;
  path: string;
  lastGoodYaml: string | null;
  lastError?: string;
  snapshot?: MappingMigrationSnapshot;
}

export class MappingConfigStore {
  private lastGoodYaml: string | null = null;
  private lastGoodConfig: MappingConfigV2 | null = null;
  private path: string = MAPPING_CONFIG_PATHS[0];
  private snapshot: MappingMigrationSnapshot | undefined;

  constructor(
    private readonly adapter: MappingConfigStoreAdapter,
    private readonly defaults?: { siteName?: string; baseUrl?: string; defaultSiteId?: string },
  ) {}

  getLastGood(): MappingConfigV2 | null {
    return this.lastGoodConfig;
  }

  getSnapshot(): MappingMigrationSnapshot | undefined {
    return this.snapshot;
  }

  async load(): Promise<MappingConfigStoreState> {
    let text = "";
    let foundPath = this.path;
    for (const candidate of MAPPING_CONFIG_PATHS) {
      if (await this.adapter.exists(candidate)) {
        text = await this.adapter.read(candidate);
        foundPath = candidate;
        break;
      }
    }
    this.path = foundPath;

    if (await this.adapter.exists(MAPPING_SNAPSHOT_PATH)) {
      try {
        const raw = JSON.parse(await this.adapter.read(MAPPING_SNAPSHOT_PATH)) as MappingMigrationSnapshot;
        if (raw && typeof raw.rawYaml === "string") this.snapshot = raw;
      } catch {
        /* ignore corrupt snapshot */
      }
    }

    if (!text.trim()) {
      return { config: null, path: this.path, lastGoodYaml: this.lastGoodYaml, snapshot: this.snapshot };
    }

    const ensured = ensureMappingConfigV2FromYaml(text, {
      ...this.defaults,
      parseV1: parseMappingConfig,
    });
    if (!ensured.ok || !ensured.config) {
      return {
        config: this.lastGoodConfig,
        path: this.path,
        lastGoodYaml: this.lastGoodYaml,
        lastError: ensured.message,
        snapshot: this.snapshot,
      };
    }

    this.lastGoodYaml = text;
    this.lastGoodConfig = ensured.config;
    if (!ensured.alreadyV2 && ensured.snapshot) {
      this.snapshot = ensured.snapshot;
      await this.persistSnapshot(ensured.snapshot);
    }
    return {
      config: ensured.config,
      path: this.path,
      lastGoodYaml: this.lastGoodYaml,
      snapshot: this.snapshot,
    };
  }

  /**
   * Validate then write. Illegal config does not overwrite lastGood on disk.
   */
  async save(config: MappingConfigV2): Promise<{ ok: true; yaml: string } | { ok: false; error: string }> {
    try {
      const yaml = serializeMappingConfigV2(config);
      // parse again to be sure
      parseMappingConfigV2(yaml);
      await this.adapter.write(this.path, yaml);
      this.lastGoodYaml = yaml;
      this.lastGoodConfig = config;
      return { ok: true, yaml };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  }

  async saveMigratedFromYaml(yamlText: string): Promise<{ ok: true; config: MappingConfigV2 } | { ok: false; error: string }> {
    const ensured = ensureMappingConfigV2FromYaml(yamlText, {
      ...this.defaults,
      parseV1: parseMappingConfig,
    });
    if (!ensured.ok || !ensured.config) {
      return { ok: false, error: ensured.message || "migration failed" };
    }
    if (ensured.snapshot) {
      this.snapshot = ensured.snapshot;
      await this.persistSnapshot(ensured.snapshot);
    }
    const saved = await this.save(ensured.config);
    if (!saved.ok) return { ok: false, error: saved.error };
    return { ok: true, config: ensured.config };
  }

  async rollback(): Promise<{ ok: true; yaml: string } | { ok: false; error: string }> {
    if (!this.snapshot) return { ok: false, error: "no migration snapshot to rollback" };
    const yaml = rollbackMappingMigration(this.snapshot);
    await this.adapter.write(this.path, yaml);
    this.lastGoodYaml = yaml;
    const ensured = ensureMappingConfigV2FromYaml(yaml, {
      ...this.defaults,
      parseV1: parseMappingConfig,
    });
    this.lastGoodConfig = ensured.ok && ensured.config ? ensured.config : null;
    return { ok: true, yaml };
  }

  private async persistSnapshot(snapshot: MappingMigrationSnapshot): Promise<void> {
    await this.adapter.write(MAPPING_SNAPSHOT_PATH, JSON.stringify(snapshot, null, 2) + "\n");
  }
}

export function mappingConfigV2Yaml(config: MappingConfigV2): string {
  return mappingConfigV2ToYaml(config);
}
