export type {
  ClassifiedFrontmatter,
  MetadataBlockParseResult,
  MetadataBlockStatus,
  MetadataCodec,
  MetadataDiagnostic,
  MetadataDiagnosticCode,
  PluginPropertyFillResult,
  WikiPageFields,
  WikiPluginProperties,
} from "../types/metadata";

export {
  classifyFrontmatter,
  splitFrontmatter,
  applyWikiPluginPatch,
} from "./frontmatter-parser";
export type { WikiPluginPatch } from "./frontmatter-parser";

export {
  LEGACY_FRONTMATTER_KEYS,
  PLUGIN_WIKI_KEYS,
  parseWikiPluginProperties,
  extractLegacyFields,
  applyLegacyReads,
  toWritableWikiObject,
  normalizePublishState,
} from "./wiki-properties";

export {
  METADATA_BLOCK_ID,
  METADATA_COMMENT_START,
  METADATA_COMMENT_END,
  METADATA_SCHEMA_VERSION,
  SUPPORTED_METADATA_SCHEMA_VERSIONS,
  isSupportedMetadataSchema,
} from "./metadata-schema";

export { findMetadataBlocks, parseMetadataYaml, wrapMetadataBlock, chooseFence } from "./metadata-block";

export {
  DISPLAY_COMMENT_START,
  DISPLAY_COMMENT_END,
  renderMetadataDisplay,
  findMetadataDisplayBlocks,
  stripMetadataDisplay,
  upsertMetadataDisplay,
} from "./metadata-display";
export type { MetadataDisplayMode, MetadataDisplayOptions, LocatedDisplayBlock } from "./metadata-display";

export {
  YamlMetadataCodec,
  MetadataCodecError,
  defaultMetadataCodec,
  encodeMetadataBlock,
  decodeMetadataBlock,
  replaceMetadataBlock,
} from "./metadata-codec";

export {
  planPluginPropertyFill,
  planPluginPropertyFillFromMarkdown,
  applyPluginPropertyFill,
  newDocumentNeedsLegacyPaths,
  isWikiObjectSafeToWrite,
} from "./metadata-migration";
export type { RemotePluginFillInput } from "./metadata-migration";
