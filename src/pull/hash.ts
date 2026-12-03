import { sha256Text } from "../content/paths";

export async function hashPullLocal(markdown: string): Promise<string> {
  return sha256Text(normalizeText(markdown));
}

export async function hashPullRemote(input: {
  path: string;
  locale: string;
  title?: string;
  content: string;
}): Promise<string> {
  return sha256Text(JSON.stringify({
    path: input.path,
    locale: input.locale,
    title: input.title ?? "",
    content: normalizeText(input.content),
  }));
}

export function normalizeText(text: string): string {
  return text.replace(/\r\n/g, "\n").replace(/\s+$/u, "");
}

export function countAssetLinks(markdown: string): number {
  const matches = markdown.match(/!\[[^\]]*\]\(\s*https?:\/\/[^)]+\)|\[[^\]]*\]\(\s*https?:\/\/[^)]+\.(?:png|jpe?g|gif|webp|svg|pdf|zip)(?:[?#][^)]*)?\)/gi);
  return matches?.length ?? 0;
}
