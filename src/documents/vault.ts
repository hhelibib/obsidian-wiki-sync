import type { DocumentManifest } from "../types/documents";
import { DOCUMENT_MANIFEST_DIR, manifestPathFor, parseDocumentManifest, stringifyDocumentManifest } from "./manifest";
import { assertCopyDoesNotMutateSource, type VersionCopyPlan } from "./versions";

export interface DocumentVault {
  exists(path: string): Promise<boolean>;
  read(path: string): Promise<string>;
  write(path: string, data: string): Promise<void>;
  mkdir?(path: string): Promise<void>;
  list?(path: string): Promise<{ files: string[]; folders: string[] } | string[]>;
  listFiles?(): Promise<string[]>;
}

export interface LoadedDocumentManifest {
  path: string;
  manifest: DocumentManifest;
}

/** Load every `.wiki-sync/documents/*.yaml` manifest. */
export async function loadDocumentManifests(vault: DocumentVault): Promise<LoadedDocumentManifest[]> {
  const paths = await listManifestPaths(vault);
  const loaded: LoadedDocumentManifest[] = [];
  for (const path of paths) {
    const text = await vault.read(path);
    const fallbackId = path.replace(/^.*\//, "").replace(/\.(ya?ml)$/i, "");
    loaded.push({ path, manifest: parseDocumentManifest(text, fallbackId) });
  }
  return loaded;
}

export async function loadDocumentManifest(vault: DocumentVault, documentId: string): Promise<LoadedDocumentManifest | null> {
  const path = manifestPathFor(documentId);
  if (!(await exists(vault, path))) return null;
  return { path, manifest: parseDocumentManifest(await vault.read(path), documentId) };
}

export async function saveDocumentManifest(vault: DocumentVault, manifest: DocumentManifest): Promise<string> {
  const path = manifestPathFor(manifest.documentId);
  if (vault.mkdir) {
    try {
      await vault.mkdir(DOCUMENT_MANIFEST_DIR);
    } catch {
      // Folder may already exist.
    }
  }
  await vault.write(path, stringifyDocumentManifest(manifest));
  return path;
}

/**
 * Write copied version files and the updated manifest. Source files are never
 * overwritten. Existing destination files are refused so a copy cannot clobber
 * another version.
 */
export async function applyVersionCopy(vault: DocumentVault, plan: VersionCopyPlan): Promise<DocumentManifest> {
  assertCopyDoesNotMutateSource(plan);
  for (const file of plan.files) {
    if (plan.sourcePaths.includes(file.toPath)) {
      throw new Error(`版本复制会覆盖源文件 ${file.toPath}`);
    }
    if (await exists(vault, file.toPath)) {
      throw new Error(`目标文件已存在，拒绝覆盖：${file.toPath}`);
    }
  }
  for (const file of plan.files) {
    const folder = parentDir(file.toPath);
    if (folder && vault.mkdir) {
      try {
        await vault.mkdir(folder);
      } catch {
        // Parent may already exist.
      }
    }
    await vault.write(file.toPath, file.nextMarkdown);
  }
  await saveDocumentManifest(vault, plan.nextManifest);
  return plan.nextManifest;
}

export async function listMarkdownUnder(vault: DocumentVault, roots: string[]): Promise<string[]> {
  const prefixes = roots.map(normalizeLocal).filter(Boolean);
  const files = await allFiles(vault);
  return files.filter((path) => {
    const local = normalizeLocal(path);
    if (!/\.(md|markdown)$/i.test(local)) return false;
    if (prefixes.length === 0) return false;
    return prefixes.some((root) => local === root || local.startsWith(`${root}/`));
  });
}

async function listManifestPaths(vault: DocumentVault): Promise<string[]> {
  if (vault.listFiles) {
    return (await vault.listFiles()).filter(isManifestPath);
  }
  if (vault.list) {
    try {
      const listing = await vault.list(DOCUMENT_MANIFEST_DIR);
      const files = Array.isArray(listing) ? listing : listing.files;
      return files
        .map((file) => (file.includes("/") ? file : `${DOCUMENT_MANIFEST_DIR}/${file}`))
        .filter(isManifestPath);
    } catch {
      return [];
    }
  }
  const known: string[] = [];
  // Adapter without list support cannot discover manifests.
  return known;
}

function isManifestPath(path: string): boolean {
  const local = normalizeLocal(path);
  return local.startsWith(`${DOCUMENT_MANIFEST_DIR}/`) && /\.(ya?ml)$/i.test(local);
}

async function exists(vault: DocumentVault, path: string): Promise<boolean> {
  try {
    return await vault.exists(path);
  } catch {
    return false;
  }
}

async function allFiles(vault: DocumentVault): Promise<string[]> {
  if (vault.listFiles) return vault.listFiles();
  return [];
}

function parentDir(path: string): string {
  const local = normalizeLocal(path);
  const slash = local.lastIndexOf("/");
  return slash === -1 ? "" : local.slice(0, slash);
}

function normalizeLocal(path: string): string {
  return path.replace(/\\/g, "/").replace(/^\/+/, "");
}
