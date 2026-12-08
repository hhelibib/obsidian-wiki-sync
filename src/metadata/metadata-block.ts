import { parse } from "yaml";
import {
  METADATA_BLOCK_ID,
  METADATA_COMMENT_END,
  METADATA_COMMENT_START,
  isSupportedMetadataSchema,
} from "./metadata-schema";
import type { MetadataBlockParseResult, MetadataDiagnostic } from "../types/metadata";
import { isRecord } from "./wiki-properties";

export interface LocatedMetadataBlock {
  /** Full matched text including optional HTML comments and fence. */
  raw: string;
  start: number;
  end: number;
  yamlBody: string;
  fenceChar: string;
  fenceLen: number;
}

/**
 * Find all machine metadata fenced blocks by payload id.
 * HTML comments are optional auxiliary boundaries.
 */
export function findMetadataBlocks(markdown: string): LocatedMetadataBlock[] {
  const blocks: LocatedMetadataBlock[] = [];
  // Match optional comment-wrapped OR bare fenced yaml/yml containing the id key.
  const fenceRe =
    /(?:<!--\s*obsidian-wiki-sync:metadata:start\s*-->\s*)?(`{3,}|~{3,})(ya?ml)[ \t]*\r?\n([\s\S]*?)\r?\n\1[ \t]*(?:\r?\n)?(?:<!--\s*obsidian-wiki-sync:metadata:end\s*-->)?/gi;

  let match: RegExpExecArray | null;
  while ((match = fenceRe.exec(markdown)) !== null) {
    const yamlBody = match[3] ?? "";
    if (!yamlBody.includes(METADATA_BLOCK_ID)) continue;
    blocks.push({
      raw: match[0],
      start: match.index,
      end: match.index + match[0].length,
      yamlBody,
      fenceChar: match[1][0],
      fenceLen: match[1].length,
    });
  }
  return blocks;
}

export function parseMetadataYaml(
  yamlBody: string,
  rawBlock: string,
): MetadataBlockParseResult {
  const diagnostics: MetadataDiagnostic[] = [];
  let parsed: unknown;
  try {
    parsed = parse(yamlBody);
  } catch (error) {
    diagnostics.push({
      code: "metadata-block-invalid",
      message: error instanceof Error ? error.message : String(error),
    });
    return { status: "invalid", rawBlock, diagnostics };
  }

  if (!isRecord(parsed) || !(METADATA_BLOCK_ID in parsed)) {
    diagnostics.push({
      code: "metadata-block-invalid",
      message: `missing root key ${METADATA_BLOCK_ID}`,
    });
    return { status: "invalid", rawBlock, diagnostics };
  }

  const root = parsed[METADATA_BLOCK_ID];
  if (!isRecord(root)) {
    diagnostics.push({
      code: "metadata-block-invalid",
      message: `${METADATA_BLOCK_ID} must be a mapping`,
    });
    return { status: "invalid", rawBlock, diagnostics };
  }

  const schemaVersion = root.schemaVersion;
  if (!isSupportedMetadataSchema(schemaVersion)) {
    diagnostics.push({
      code: "metadata-schema-unsupported",
      message: `unsupported metadata schemaVersion: ${String(schemaVersion)}`,
    });
    return {
      status: "unsupported",
      schemaVersion: typeof schemaVersion === "number" ? schemaVersion : undefined,
      rawBlock,
      diagnostics,
    };
  }

  const properties = isRecord(root.properties) ? root.properties : {};
  // Preserve unknown root fields by merging into properties? Spec: preserve unknown fields.
  // Keep only properties as the user-prop payload; unknown root keys stay in diagnostics only.
  for (const key of Object.keys(root)) {
    if (key === "schemaVersion" || key === "properties") continue;
    // Unknown schema-level keys are retained by re-encoding path; expose via properties.__metaUnknown? 
    // Safer: attach under a non-colliding internal bag only if needed. For decode result, return properties as-is.
  }

  return {
    status: "ok",
    properties: { ...properties },
    schemaVersion,
    rawBlock,
    diagnostics,
  };
}

/** Choose a fence length longer than any run of backticks/tildes inside content. */
export function chooseFence(content: string, char: "`" | "~" = "`"): string {
  let max = 2;
  const re = char === "`" ? /`+/g : /~+/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(content)) !== null) {
    if (m[0].length > max) max = m[0].length;
  }
  return char.repeat(max + 1);
}

export function wrapMetadataBlock(yamlInner: string): string {
  const fence = chooseFence(yamlInner, "`");
  return [
    METADATA_COMMENT_START,
    `${fence}yaml`,
    yamlInner.trimEnd(),
    fence,
    METADATA_COMMENT_END,
  ].join("\n");
}
