export type {
  ObsidianNotePayload,
  TransformErr,
  TransformOk,
  TransformResult,
  TransformerDiagnostic,
  TransformerDiagnosticCode,
  UnifiedMarkdown,
  UnifiedSourceFormat,
  WikiJsPagePayload,
} from "../types/document";

export {
  createUnifiedMarkdown,
  derivePageTitle,
  emptyUnifiedFlags,
  stripLeadingNoise,
  cloneObsidianProperties,
} from "./unified-markdown";

export { obsidianToUnified } from "./obsidian-to-unified";
export type { ObsidianToUnifiedInput } from "./obsidian-to-unified";

export { unifiedToWikiJs } from "./unified-to-wikijs";

export { wikiJsToUnified } from "./wikijs-to-unified";
export type { WikiJsToUnifiedInput } from "./wikijs-to-unified";

export { unifiedToObsidian } from "./unified-to-obsidian";

export {
  passthroughObsidianSyntax,
  convertObsidianSyntaxForWikiJs,
  convertWikiJsSyntaxForObsidian,
} from "./obsidian-syntax";
export type { ObsidianSyntaxTransformResult, ObsidianSyntaxOptions } from "./obsidian-syntax";

export {
  parseWikiLinkBody,
  findWikiLinks,
  isAttachmentTarget,
  defaultRemoteHref,
  type WikiLinkParse,
} from "./markdown-links";
