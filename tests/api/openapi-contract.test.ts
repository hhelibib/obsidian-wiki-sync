import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  PLUGIN_API_ROUTES,
  UNIMPLEMENTED_API_ROUTES,
  isUnimplementedPluginCall,
  matchPluginRoute,
} from "../../src/api/contract";

const fixturePath = new URL("../fixtures/wikijs-3-openapi.fragment.json", import.meta.url);
const fixture = JSON.parse(readFileSync(fixturePath, "utf8")) as {
  openapi: string;
  paths: Record<string, Record<string, {
    "x-not-implemented"?: boolean;
    "x-conditional-update"?: boolean;
    parameters?: Array<{ name: string; in: string }>;
    responses?: Record<string, unknown>;
  }>>;
};

const srcRoot = join(dirname(fileURLToPath(import.meta.url)), "../../src/api");

function apiLiteralsInSource(): string[] {
  const found: string[] = [];
  for (const name of readdirSync(srcRoot)) {
    if (!name.endsWith(".ts") || name === "contract.ts") continue;
    const text = readFileSync(join(srcRoot, name), "utf8");
    const re = /`(\/_api\/[^`]+)`/g;
    let match: RegExpExecArray | null;
    while ((match = re.exec(text))) found.push(match[1].split("?")[0]);
  }
  return found;
}

describe("Wiki.js 3 OpenAPI contract fixture", () => {
  it("is an OpenAPI 3 document covering every plugin route", () => {
    expect(fixture.openapi.startsWith("3.")).toBe(true);
    for (const route of PLUGIN_API_ROUTES) {
      const item = fixture.paths[route.path];
      expect(item, route.path).toBeTruthy();
      expect(item[route.method.toLowerCase()], `${route.method} ${route.path}`).toBeTruthy();
      expect(item[route.method.toLowerCase()]?.["x-not-implemented"]).not.toBe(true);
    }
  });

  it("documents GET /sites/{siteId}/pages as unimplemented so the plugin will not call it", () => {
    expect(fixture.paths["/sites/{siteId}/pages"].get?.["x-not-implemented"]).toBe(true);
    expect(UNIMPLEMENTED_API_ROUTES).toEqual([
      { method: "GET", path: "/sites/{siteId}/pages", notImplemented: true },
    ]);
    expect(isUnimplementedPluginCall("GET", "https://wiki.example.com/_api/sites/abc/pages")).toBe(true);
    expect(isUnimplementedPluginCall("POST", "https://wiki.example.com/_api/sites/abc/pages")).toBe(false);
  });

  it("requires withContent on GET page and records that PATCH has no If-Match", () => {
    const getPage = fixture.paths["/sites/{siteId}/pages/{pageId}"].get;
    const names = (getPage?.parameters ?? []).filter((item) => item.in === "query").map((item) => item.name);
    expect(names).toContain("withContent");
    expect(fixture.paths["/sites/{siteId}/pages/{pageId}"].patch?.["x-conditional-update"]).toBe(false);
    expect(fixture.paths["/sites/{siteId}/pages/{pageId}/render"].post).toBeTruthy();
  });

  it("accepts documented status codes used by the client", () => {
    expect(Object.keys(fixture.paths["/sites/{siteId}/pages/{pageId}/render"].post?.responses ?? [])).toEqual(
      expect.arrayContaining(["202", "200", "503", "429"]),
    );
    expect(Object.keys(fixture.paths["/sites/{siteId}/pages"].post?.responses ?? [])).toEqual(
      expect.arrayContaining(["200", "401", "403"]),
    );
  });

  it("matches every /_api literal in the API client against the official fragment", () => {
    const literals = apiLiteralsInSource();
    expect(literals.length).toBeGreaterThan(0);
    for (const literal of literals) {
      const url = `https://wiki.example.com${literal.replace(/\$\{[^}]+\}/g, "value")}`;
      const methodGuess = literal.includes("/assets") || literal.endsWith("/render") || /\/pages$/.test(literal)
        ? undefined
        : "GET";
      if (methodGuess === "GET") {
        expect(isUnimplementedPluginCall("GET", url), literal).toBe(false);
        expect(matchPluginRoute("GET", url) || matchPluginRoute("POST", url) || matchPluginRoute("PATCH", url), literal).toBeTruthy();
      } else {
        const matched =
          matchPluginRoute("GET", url) ||
          matchPluginRoute("POST", url) ||
          matchPluginRoute("PATCH", url);
        expect(matched, literal).toBeTruthy();
      }
    }
  });
});