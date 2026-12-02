import { WikiHttpError, explainWikiError, isSystemApiKey } from "../api/http-client";

export const REQUIRED_WIKI_SCOPES = ["pages:write", "assets:write"] as const;

/**
 * Aligns plugin sync with Wiki.js personal Access Tokens and the documented
 * page/asset write scopes. Does not invent admin APIs.
 */
export function personalTokenPermissionHint(): string {
  return "请使用账号自己的个人访问令牌，并勾选 pages:write 和 assets:write。不要把令牌写进项目配置或文档清单。";
}

export function assertPersonalAccessToken(token: string): void {
  if (!token.trim()) throw new Error("请先填写个人访问令牌");
  if (isSystemApiKey(token)) throw new Error(explainWikiError("use a personal access token"));
}

export function permissionHintFromError(error: unknown): string | undefined {
  if (error instanceof WikiHttpError && (error.status === 401 || error.status === 403)) {
    const explained = explainWikiError(error.message);
    return `${explained} ${personalTokenPermissionHint()}`.trim();
  }
  return undefined;
}
