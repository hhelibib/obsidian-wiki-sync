import type { MarkdownTransform } from "./markdown";

export interface ConversionPreviewItem extends MarkdownTransform {
  localPath: string;
}

export interface ConversionPreviewResult {
  items: ConversionPreviewItem[];
  scope: "active" | "vault";
}
