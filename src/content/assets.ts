import type { AssetRecord } from "../types";

const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "avif"]);

export function fileExtension(name: string): string {
  return name.split(".").pop()?.toLowerCase() ?? "";
}

export function isImageFile(name: string): boolean {
  return IMAGE_EXTENSIONS.has(fileExtension(name));
}

export function isPdfFile(name: string): boolean {
  return fileExtension(name) === "pdf";
}

export function assetMedia(name: string): "image" | "pdf" | "file" {
  if (isImageFile(name)) return "image";
  if (isPdfFile(name)) return "pdf";
  return "file";
}

export function assetHashKey(siteId: string, hash: string): string {
  return `hash:${siteId}:${hash}`;
}

export function lookupCachedAsset(
  assets: Record<string, AssetRecord>,
  siteId: string,
  localPath: string,
  hash: string,
): AssetRecord | undefined {
  const byPath = assets[localPath];
  if (byPath?.siteId === siteId && byPath.hash === hash) return byPath;
  const byHash = assets[assetHashKey(siteId, hash)];
  if (byHash?.siteId === siteId && byHash.hash === hash) return byHash;
  return undefined;
}

export function storeCachedAsset(assets: Record<string, AssetRecord>, record: AssetRecord): void {
  assets[record.localPath] = record;
  if (record.siteId && record.hash) {
    assets[assetHashKey(record.siteId, record.hash)] = { ...record };
  }
}

export async function retryOnTransientError<T>(run: () => Promise<T>, attempts = 3): Promise<T> {
  let last: unknown;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await run();
    } catch (error) {
      last = error;
      if (!isTransientError(error) || attempt === attempts) throw error;
    }
  }
  throw last;
}

function isTransientError(error: unknown): boolean {
  const status = (error as { status?: number } | undefined)?.status;
  if (typeof status === "number") {
    return status === 429 || status >= 500;
  }
  return true;
}
