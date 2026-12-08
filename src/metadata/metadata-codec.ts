import { stringify } from "yaml";
import type { MetadataBlockParseResult, MetadataCodec, MetadataDiagnostic } from "../types/metadata";
import { findMetadataBlocks, parseMetadataYaml, wrapMetadataBlock } from "./metadata-block";
import { METADATA_BLOCK_ID, METADATA_SCHEMA_VERSION } from "./metadata-schema";
import { splitFrontmatter } from "./frontmatter-parser";

export class MetadataCodecError extends Error {
  readonly result: MetadataBlockParseResult;
  constructor(message: string, result: MetadataBlockParseResult) {
    super(message);
    this.name = "MetadataCodecError";
    this.result = result;
  }
}

export class YamlMetadataCodec implements MetadataCodec {
  encode(properties: Record<string, unknown>): string {
    const payload = {
      [METADATA_BLOCK_ID]: {
        schemaVersion: METADATA_SCHEMA_VERSION,
        properties: properties ?? {},
      },
    };
    const yamlInner = stringify(payload).trimEnd();
    return wrapMetadataBlock(yamlInner);
  }

  decode(markdown: string): MetadataBlockParseResult {
    const blocks = findMetadataBlocks(markdown);
    if (blocks.length === 0) {
      const diagnostics: MetadataDiagnostic[] = [
        { code: "metadata-block-missing", message: "metadata block not found" },
      ];
      return { status: "missing", diagnostics };
    }
    if (blocks.length > 1) {
      const diagnostics: MetadataDiagnostic[] = [
        {
          code: "metadata-block-duplicated",
          message: `found ${blocks.length} metadata blocks; refusing automatic write`,
        },
      ];
      return {
        status: "duplicated",
        rawBlock: blocks.map((b) => b.raw).join("\n\n"),
        diagnostics,
      };
    }

    return parseMetadataYaml(blocks[0].yamlBody, blocks[0].raw);
  }

  /**
   * Replace or insert the machine metadata block.
   * Throws MetadataCodecError when existing block is duplicated/invalid/unsupported
   * so callers cannot silently clear local attributes.
   */
  replace(markdown: string, properties: Record<string, unknown>): string {
    const decoded = this.decode(markdown);
    if (decoded.status === "duplicated" || decoded.status === "invalid" || decoded.status === "unsupported") {
      throw new MetadataCodecError(
        `refusing to replace metadata block in status=${decoded.status}`,
        decoded,
      );
    }

    const encoded = this.encode(properties);
    const blocks = findMetadataBlocks(markdown);
    if (blocks.length === 1) {
      return `${markdown.slice(0, blocks[0].start)}${encoded}${markdown.slice(blocks[0].end)}`;
    }

    // missing → insert after frontmatter (or at top)
    const split = splitFrontmatter(markdown);
    if (split.fenceMatched) {
      const fmEnd = markdown.length - split.body.length;
      const head = markdown.slice(0, fmEnd).replace(/\s*$/, "\n");
      const body = split.body.replace(/^\r?\n/, "");
      return `${head}\n${encoded}\n${body}`;
    }
    return `${encoded}\n${markdown}`;
  }
}

export const defaultMetadataCodec = new YamlMetadataCodec();

export function encodeMetadataBlock(properties: Record<string, unknown>): string {
  return defaultMetadataCodec.encode(properties);
}

export function decodeMetadataBlock(markdown: string): MetadataBlockParseResult {
  return defaultMetadataCodec.decode(markdown);
}

export function replaceMetadataBlock(markdown: string, properties: Record<string, unknown>): string {
  return defaultMetadataCodec.replace(markdown, properties);
}
