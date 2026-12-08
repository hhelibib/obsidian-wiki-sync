/** Machine metadata block schema (ISSUE-090-021). */

export const METADATA_BLOCK_ID = "obsidian-wiki-sync-metadata";
export const METADATA_COMMENT_START = "<!-- obsidian-wiki-sync:metadata:start -->";
export const METADATA_COMMENT_END = "<!-- obsidian-wiki-sync:metadata:end -->";

/** Supported machine payload schema versions. */
export const METADATA_SCHEMA_VERSION = 1;
export const SUPPORTED_METADATA_SCHEMA_VERSIONS = new Set([1]);

export function isSupportedMetadataSchema(version: unknown): version is number {
  return typeof version === "number" && Number.isInteger(version) && SUPPORTED_METADATA_SCHEMA_VERSIONS.has(version);
}
