/**
 * Paths this plugin is allowed to call on Wiki.js 3.x REST `/_api`.
 * Kept in lockstep with tests/fixtures/wikijs-3-openapi.fragment.json.
 * Do not add an endpoint here unless it appears in the official contract.
 */
export const PLUGIN_API_PREFIX = "/_api";

export interface PluginApiRoute {
  method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  /** Path under `/_api`, using `{param}` placeholders. */
  path: string;
  /** When true, the official schema documents the route as unimplemented. */
  notImplemented?: boolean;
}

export const PLUGIN_API_ROUTES: readonly PluginApiRoute[] = [
  { method: "GET", path: "/users/whoami" },
  { method: "GET", path: "/sites" },
  { method: "GET", path: "/sites/{siteId}" },
  { method: "POST", path: "/sites/{siteId}/pages" },
  { method: "GET", path: "/sites/{siteId}/pages/search" },
  { method: "GET", path: "/sites/{siteId}/pages/{pageId}" },
  { method: "PATCH", path: "/sites/{siteId}/pages/{pageId}" },
  { method: "DELETE", path: "/sites/{siteId}/pages/{pageId}" },
  { method: "POST", path: "/sites/{siteId}/pages/{pageId}/render" },
  { method: "GET", path: "/sites/{siteId}/tree" },
  { method: "POST", path: "/sites/{siteId}/assets" },
];

/** Official list endpoint. Documented as always empty; the plugin must not call it. */
export const UNIMPLEMENTED_API_ROUTES: readonly PluginApiRoute[] = [
  { method: "GET", path: "/sites/{siteId}/pages", notImplemented: true },
];

const PATH_LITERAL = /\/_api(\/[^?#]*)/;

/** Extract the `/_api/...` pathname from a full URL, without the query string. */
export function apiPathFromUrl(url: string): string | undefined {
  try {
    const parsed = new URL(url);
    if (parsed.pathname.startsWith(PLUGIN_API_PREFIX)) return parsed.pathname;
  } catch {
    const match = url.match(PATH_LITERAL);
    if (match) return `${PLUGIN_API_PREFIX}${match[1]}`;
  }
  const trimmed = url.split("?")[0];
  return trimmed.startsWith(PLUGIN_API_PREFIX) ? trimmed : undefined;
}

export function routeTemplateToRegex(template: string): RegExp {
  const body = template
    .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    .replace(/\\\{[^}]+\\\}/g, "[^/]+");
  return new RegExp(`^${PLUGIN_API_PREFIX}${body}$`);
}

export function matchPluginRoute(method: string, url: string): PluginApiRoute | undefined {
  const pathname = apiPathFromUrl(url);
  if (!pathname) return undefined;
  const verb = method.toUpperCase();
  return PLUGIN_API_ROUTES.find((route) => route.method === verb && routeTemplateToRegex(route.path).test(pathname));
}

export function isUnimplementedPluginCall(method: string, url: string): boolean {
  const pathname = apiPathFromUrl(url);
  if (!pathname) return false;
  const verb = method.toUpperCase();
  return UNIMPLEMENTED_API_ROUTES.some((route) => route.method === verb && routeTemplateToRegex(route.path).test(pathname));
}