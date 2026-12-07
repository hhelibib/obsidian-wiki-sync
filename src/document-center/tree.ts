import type { DocumentCenterRow } from "./model";

export type DocumentCenterTreeKind = "document" | "version" | "folder" | "file";

export interface DocumentCenterTreeNode {
  id: string;
  kind: DocumentCenterTreeKind;
  label: string;
  path?: string;
  documentId?: string;
  version?: string;
  row?: DocumentCenterRow;
  children: DocumentCenterTreeNode[];
  counts: { files: number; conflicts: number; errors: number };
}

function normalizePath(path: string): string {
  return path.replace(/\\/g, "/").replace(/^\.\//, "");
}

function folderOf(localPath: string): string {
  const normalized = normalizePath(localPath);
  const slash = normalized.lastIndexOf("/");
  return slash === -1 ? "" : normalized.slice(0, slash);
}

function emptyCounts() {
  return { files: 0, conflicts: 0, errors: 0 };
}

function bump(counts: { files: number; conflicts: number; errors: number }, row: DocumentCenterRow): void {
  counts.files += 1;
  if (row.pushStatus === "conflict" || row.pullStatus === "conflict") counts.conflicts += 1;
  if (row.pushStatus === "error") counts.errors += 1;
}

/**
 * Group rows into document set → technical version → folder → file.
 * Rows without documentId go under "(未归集)".
 */
export function buildDocumentCenterTree(rows: readonly DocumentCenterRow[]): DocumentCenterTreeNode[] {
  const byDoc = new Map<string, DocumentCenterRow[]>();
  for (const row of rows) {
    const docId = row.documentId?.trim() || "(未归集)";
    const list = byDoc.get(docId) ?? [];
    list.push(row);
    byDoc.set(docId, list);
  }

  const docs: DocumentCenterTreeNode[] = [];
  for (const [documentId, docRows] of [...byDoc.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const versionMap = new Map<string, DocumentCenterRow[]>();
    for (const row of docRows) {
      const version = row.version?.trim() || "(无版本)";
      const list = versionMap.get(version) ?? [];
      list.push(row);
      versionMap.set(version, list);
    }
    const versionNodes: DocumentCenterTreeNode[] = [];
    const docCounts = emptyCounts();
    for (const [version, versionRows] of [...versionMap.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      const folderMap = new Map<string, DocumentCenterRow[]>();
      for (const row of versionRows) {
        const folder = folderOf(row.localPath) || "(根目录)";
        const list = folderMap.get(folder) ?? [];
        list.push(row);
        folderMap.set(folder, list);
      }
      const folderNodes: DocumentCenterTreeNode[] = [];
      const versionCounts = emptyCounts();
      for (const [folder, folderRows] of [...folderMap.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
        const folderCounts = emptyCounts();
        const files = [...folderRows]
          .sort((a, b) => a.localPath.localeCompare(b.localPath))
          .map((row) => {
            bump(folderCounts, row);
            return {
              id: `file:${row.localPath}`,
              kind: "file" as const,
              label: row.title,
              path: row.localPath,
              documentId,
              version,
              row,
              children: [],
              counts: {
                files: 1,
                conflicts: row.pushStatus === "conflict" || row.pullStatus === "conflict" ? 1 : 0,
                errors: row.pushStatus === "error" ? 1 : 0,
              },
            };
          });
        versionCounts.files += folderCounts.files;
        versionCounts.conflicts += folderCounts.conflicts;
        versionCounts.errors += folderCounts.errors;
        folderNodes.push({
          id: `folder:${documentId}:${version}:${folder}`,
          kind: "folder",
          label: folder,
          path: folder === "(根目录)" ? undefined : folder,
          documentId,
          version,
          children: files,
          counts: folderCounts,
        });
      }
      docCounts.files += versionCounts.files;
      docCounts.conflicts += versionCounts.conflicts;
      docCounts.errors += versionCounts.errors;
      versionNodes.push({
        id: `version:${documentId}:${version}`,
        kind: "version",
        label: version,
        documentId,
        version,
        children: folderNodes,
        counts: versionCounts,
      });
    }
    docs.push({
      id: `document:${documentId}`,
      kind: "document",
      label: documentId,
      documentId,
      children: versionNodes,
      counts: docCounts,
    });
  }
  return docs;
}

export function flattenTreeFiles(nodes: readonly DocumentCenterTreeNode[]): DocumentCenterRow[] {
  const out: DocumentCenterRow[] = [];
  const walk = (list: readonly DocumentCenterTreeNode[]) => {
    for (const node of list) {
      if (node.kind === "file" && node.row) out.push(node.row);
      if (node.children.length) walk(node.children);
    }
  };
  walk(nodes);
  return out;
}
