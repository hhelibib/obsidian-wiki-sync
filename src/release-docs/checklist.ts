import type { DocumentManifest, DocumentVersion } from "../types/documents";

export interface VersionDocChecklistItem {
  kind: "index" | "release-notes" | "breaking-changes" | "migration" | "feature" | "locale";
  label: string;
  localPath?: string;
  pageKey?: string;
  present: boolean;
  message?: string;
}

export interface VersionDocChecklist {
  documentId: string;
  versionId: string;
  items: VersionDocChecklistItem[];
  missingPages: VersionDocChecklistItem[];
  staleTranslations: VersionDocChecklistItem[];
}

export function suggestedVersionDocPaths(version: DocumentVersion): Record<string, string> {
  const root = (version.localRoot ?? "").replace(/\/$/, "");
  const prefix = root ? `${root}/` : "";
  return {
    index: `${prefix}index.md`,
    releaseNotes: `${prefix}release-notes.md`,
    breakingChanges: `${prefix}breaking-changes.md`,
    migration: `${prefix}migration.md`,
  };
}

export function buildVersionDocChecklist(manifest: DocumentManifest, versionId: string): VersionDocChecklist {
  const version = manifest.versions.find((item) => item.id === versionId);
  if (!version) {
    return {
      documentId: manifest.documentId,
      versionId,
      items: [{ kind: "index", label: "版本不存在", present: false, message: `清单中没有版本 ${versionId}` }],
      missingPages: [],
      staleTranslations: [],
    };
  }
  const suggested = suggestedVersionDocPaths(version);
  const localPaths = new Set<string>();
  const stale: VersionDocChecklistItem[] = [];
  for (const page of version.pages) {
    for (const locale of Object.values(page.locales)) {
      localPaths.add(locale.localPath.replace(/\\/g, "/"));
      if (locale.stale) {
        stale.push({
          kind: "locale",
          label: `${page.pageKey} / ${locale.locale}`,
          localPath: locale.localPath,
          pageKey: page.pageKey,
          present: true,
          message: "翻译过期",
        });
      }
    }
  }
  const items: VersionDocChecklistItem[] = [
    check("index", "index.md", version.releaseNotesPageKey ? undefined : suggested.index, localPaths, version.pages.some((page) => page.pageKey === `${manifest.documentId}/${version.id}/index`)),
    check("release-notes", "release-notes.md", suggested.releaseNotes, localPaths, Boolean(version.releaseNotesPageKey) || hasPageKey(version, "release-notes")),
    check("breaking-changes", "breaking-changes.md", suggested.breakingChanges, localPaths, Boolean(version.breakingChangesPageKey) || hasPageKey(version, "breaking")),
    check("migration", "migration.md", suggested.migration, localPaths, Boolean(version.migrationPageKey) || hasPageKey(version, "migration")),
  ];
  for (const page of version.pages) {
    items.push({
      kind: "feature",
      label: page.pageKey,
      pageKey: page.pageKey,
      present: Object.keys(page.locales).length > 0,
    });
  }
  const missingPages = items.filter((item) => item.kind !== "feature" && !item.present);
  return {
    documentId: manifest.documentId,
    versionId,
    items,
    missingPages,
    staleTranslations: stale,
  };
}

function hasPageKey(version: DocumentVersion, token: string): boolean {
  return version.pages.some((page) => page.pageKey.toLowerCase().includes(token));
}

function check(
  kind: VersionDocChecklistItem["kind"],
  label: string,
  localPath: string | undefined,
  localPaths: Set<string>,
  known: boolean,
): VersionDocChecklistItem {
  const present = known || Boolean(localPath && localPaths.has(localPath));
  return { kind, label, localPath, present, message: present ? undefined : "建议登记但当前清单中未见" };
}

export function versionPublishAllowsDefaultSwitch(input: {
  expectedCount: number;
  publishedCount: number;
  failedCount: number;
}): boolean {
  return input.expectedCount > 0 && input.failedCount === 0 && input.publishedCount === input.expectedCount;
}
