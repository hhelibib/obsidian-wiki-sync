import type { DocumentVersion } from "../types/documents";
import type { DocumentVault } from "./vault";

export interface DocumentVaultHost {
  exists(path: string): Promise<boolean>;
  read(path: string): Promise<string>;
  write(path: string, data: string): Promise<void>;
  mkdir?(path: string): Promise<void>;
  list?(path: string): Promise<{ files: string[]; folders: string[] } | string[]>;
}

export function documentVaultFrom(host: DocumentVaultHost, listFiles: () => string[] | Promise<string[]>): DocumentVault {
  return {
    exists: (path) => host.exists(path),
    read: (path) => host.read(path),
    write: (path, data) => host.write(path, data),
    mkdir: host.mkdir ? (path) => host.mkdir!(path) : undefined,
    list: host.list ? (path) => host.list!(path) : undefined,
    listFiles: async () => listFiles(),
  };
}

export function collectVersionFilePaths(version: DocumentVersion, allMarkdown: string[]): string[] {
  const roots = [
    version.localRoot,
    ...Object.values(version.locales).map((state) => state.localRoot),
  ].filter((root): root is string => Boolean(root));
  const files = new Set<string>();
  for (const path of allMarkdown) {
    const local = path.replace(/\\/g, "/").replace(/^\/+/, "");
    if (roots.some((root) => local === root || local.startsWith(`${root}/`))) files.add(local);
  }
  for (const page of version.pages) {
    for (const entry of Object.values(page.locales)) {
      files.add(entry.localPath.replace(/\\/g, "/").replace(/^\/+/, ""));
    }
  }
  return [...files];
}
