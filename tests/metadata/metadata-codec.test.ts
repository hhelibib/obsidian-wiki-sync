import { describe, expect, it } from "vitest";
import {
  MetadataCodecError,
  YamlMetadataCodec,
  decodeMetadataBlock,
  encodeMetadataBlock,
  replaceMetadataBlock,
} from "../../src/metadata/metadata-codec";
import { METADATA_BLOCK_ID } from "../../src/metadata/metadata-schema";

const codec = new YamlMetadataCodec();

describe("MetadataCodec", () => {
  it("round-trips nested properties and special characters", () => {
    const properties = {
      aliases: ["插件开发", "Obsidian API"],
      tags: ["Obsidian", "TypeScript"],
      custom: { reviewed: true, score: 2 },
      note: "line with `ticks` and # hash",
    };
    const block = codec.encode(properties);
    expect(block).toContain(METADATA_BLOCK_ID);
    expect(block).toContain("obsidian-wiki-sync:metadata:start");

    const md = `# Title\n\n${block}\n\nHello\n`;
    const decoded = codec.decode(md);
    expect(decoded.status).toBe("ok");
    expect(decoded.schemaVersion).toBe(1);
    expect(decoded.properties).toEqual(properties);
  });

  it("reports missing, duplicated, invalid, and unsupported schema", () => {
    expect(decodeMetadataBlock("no block")).toMatchObject({ status: "missing" });

    const one = encodeMetadataBlock({ a: 1 });
    const dup = `${one}\n\ntext\n\n${one}`;
    expect(decodeMetadataBlock(dup).status).toBe("duplicated");

    const broken = `<!-- obsidian-wiki-sync:metadata:start -->
\`\`\`yaml
obsidian-wiki-sync-metadata: {]
\`\`\`
<!-- obsidian-wiki-sync:metadata:end -->
`;
    expect(decodeMetadataBlock(broken).status).toBe("invalid");

    const unsupported = `<!-- obsidian-wiki-sync:metadata:start -->
\`\`\`yaml
obsidian-wiki-sync-metadata:
  schemaVersion: 99
  properties:
    x: 1
\`\`\`
<!-- obsidian-wiki-sync:metadata:end -->
`;
    expect(decodeMetadataBlock(unsupported).status).toBe("unsupported");
  });

  it("replace updates only the machine block and preserves body", () => {
    const original = `---
title: T
---
${encodeMetadataBlock({ a: 1 })}

Body stays
`;
    const next = replaceMetadataBlock(original, { a: 2, b: true });
    expect(next).toContain("Body stays");
    expect(next).toContain("title: T");
    const decoded = decodeMetadataBlock(next);
    expect(decoded.status).toBe("ok");
    expect(decoded.properties).toEqual({ a: 2, b: true });
  });

  it("inserts a block after frontmatter when missing", () => {
    const md = `---
title: T
---
Hello
`;
    const next = replaceMetadataBlock(md, { tags: ["x"] });
    expect(decodeMetadataBlock(next).properties).toEqual({ tags: ["x"] });
    expect(next).toContain("Hello");
  });

  it("refuses replace when duplicated/invalid/unsupported", () => {
    const one = encodeMetadataBlock({ a: 1 });
    expect(() => replaceMetadataBlock(`${one}\n${one}`, { a: 2 })).toThrow(MetadataCodecError);

    const unsupported = `\`\`\`yaml
obsidian-wiki-sync-metadata:
  schemaVersion: 99
  properties: {}
\`\`\`
`;
    expect(() => replaceMetadataBlock(unsupported, {})).toThrow(MetadataCodecError);
  });

  it("uses a longer fence when content contains backticks", () => {
    const block = encodeMetadataBlock({ sample: "```code```" });
    expect(block).toMatch(/`{4,}yaml/);
    const decoded = decodeMetadataBlock(block);
    expect(decoded.status).toBe("ok");
    expect(decoded.properties).toEqual({ sample: "```code```" });
  });

  it("ignores similar yaml code fences without the machine id", () => {
    const md = `\`\`\`yaml
other:
  schemaVersion: 1
\`\`\`
`;
    expect(decodeMetadataBlock(md).status).toBe("missing");
  });
});
