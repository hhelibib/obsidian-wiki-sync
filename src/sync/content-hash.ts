import { sha256Text } from "../content/paths";

/** Must stay aligned with the live engine so claim baselines match later sync decisions. */
export const LOCAL_HASH_FORMAT_VERSION = 2;

export interface LocalSyncContent {
  wikiPath: string;
  title: string;
  description: string;
  locale: string;
  publishState: string;
  tags: string[] | null;
  body: string;
  assetHashes: Record<string, string>;
}

export async function hashLocalSyncContent(input: LocalSyncContent): Promise<string> {
  return sha256Text(
    JSON.stringify({
      version: LOCAL_HASH_FORMAT_VERSION,
      wikiPath: input.wikiPath,
      title: input.title,
      description: input.description,
      locale: input.locale,
      publishState: input.publishState,
      tags: input.tags,
      body: input.body,
      assetHashes: input.assetHashes,
    }),
  );
}
