export interface WikiSiteLocales {
  primary?: string;
  active?: string[];
  forcePrefix?: boolean;
}

export interface WikiSite {
  id: string;
  title?: string;
  hostname?: string;
  isEnabled?: boolean;
  locales?: WikiSiteLocales;
}

export interface WikiPage {
  id: string;
  path: string;
  title?: string;
  locale?: string;
  description?: string;
  content?: string;
  publishState?: string;
  tags?: string[];
  editor?: string;
}

export interface WikiAsset {
  id: string;
  fileName: string;
  folderPath: string;
}

export interface PageWrite {
  path: string;
  title: string;
  editor: "markdown";
  content: string;
  render: string;
  description?: string;
  locale: string;
  tags?: string[];
  publishState: "draft" | "published" | "scheduled";
}

export interface MutationResult {
  ok?: boolean;
  message?: string;
  page?: WikiPage;
  asset?: WikiAsset;
}

export interface TreeItem {
  id?: string;
  type?: string;
  folderPath?: string;
  fileName?: string;
}

export interface SearchResult {
  results?: Array<{ id?: string; path?: string; locale?: string }>;
}
