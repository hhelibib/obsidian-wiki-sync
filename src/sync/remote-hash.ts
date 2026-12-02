import type { PageWrite, WikiPage } from "../api/api-types";
import { sha256Text } from "../content/paths";

/** Fields used to fingerprint a Wiki.js page. Render HTML is excluded because the server may rewrite it. */
export interface RemotePageSnapshot {
  path: string;
  title: string;
  description: string;
  locale: string;
  publishState: string;
  tags: string[];
  content: string;
}

export function remoteSnapshotFromPage(page: WikiPage): RemotePageSnapshot | null {
  if (typeof page.content !== "string") return null;
  return {
    path: page.path,
    title: page.title ?? "",
    description: page.description ?? "",
    locale: page.locale ?? "",
    publishState: page.publishState ?? "",
    tags: normalizeTags(page.tags),
    content: page.content,
  };
}

export function remoteSnapshotFromWrite(page: PageWrite, path = page.path): RemotePageSnapshot {
  return {
    path,
    title: page.title,
    description: page.description ?? "",
    locale: page.locale,
    publishState: page.publishState,
    tags: normalizeTags(page.tags),
    content: page.content,
  };
}

export async function hashRemoteSnapshot(snapshot: RemotePageSnapshot): Promise<string> {
  return sha256Text(
    JSON.stringify({
      v: 1,
      path: snapshot.path,
      title: snapshot.title,
      description: snapshot.description,
      locale: snapshot.locale,
      publishState: snapshot.publishState,
      tags: snapshot.tags,
      content: snapshot.content,
    }),
  );
}

function normalizeTags(tags: string[] | undefined): string[] {
  return [...(tags ?? [])].map((tag) => tag.trim()).filter(Boolean).sort();
}
