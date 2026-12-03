import type { AssetRecord } from "../types";
export { retryOnTransientError, isTransientError } from "../api/retry";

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

export interface AssetCacheDestination {
  folderPath: string;
  fileName: string;
  locale?: string;
}

/**
 * Content-hash cache key. The public Wiki URL depends on site, locale, folder and
 * file name, so the same bytes uploaded to a different destination must not hit.
 * Legacy keys of the form `hash:{siteId}:{hash}` are still read when the stored
 * record matches the intended destination.
 */
export function assetHashKey(siteId: string, hash: string, destination?: AssetCacheDestination): string {
  if (!destination) return `hash:${siteId}:${hash}`;
  const locale = (destination.locale ?? "").trim();
  const folder = destination.folderPath.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
  const fileName = destination.fileName.trim();
  return `hash:${siteId}:${locale}:${folder}:${fileName}:${hash}`;
}

export function lookupCachedAsset(
  assets: Record<string, AssetRecord>,
  siteId: string,
  localPath: string,
  hash: string,
  destination?: AssetCacheDestination,
): AssetRecord | undefined {
  const byPath = assets[localPath];
  if (recordMatches(byPath, siteId, hash, destination)) return byPath;
  if (destination) {
    const byDest = assets[assetHashKey(siteId, hash, destination)];
    if (recordMatches(byDest, siteId, hash, destination)) return byDest;
  }
  const legacy = assets[assetHashKey(siteId, hash)];
  if (recordMatches(legacy, siteId, hash, destination)) return legacy;
  return undefined;
}

export function storeCachedAsset(assets: Record<string, AssetRecord>, record: AssetRecord): void {
  assets[record.localPath] = record;
  if (record.siteId && record.hash) {
    const key = assetHashKey(record.siteId, record.hash, {
      folderPath: record.folderPath,
      fileName: record.fileName,
      locale: record.locale,
    });
    assets[key] = { ...record };
  }
}

function recordMatches(
  record: AssetRecord | undefined,
  siteId: string,
  hash: string,
  destination?: AssetCacheDestination,
): record is AssetRecord {
  if (!record || record.siteId !== siteId || record.hash !== hash) return false;
  if (!destination) return true;
  if (record.folderPath !== destination.folderPath || record.fileName !== destination.fileName) return false;
  if (destination.locale && record.locale && record.locale !== destination.locale) return false;
  return true;
}