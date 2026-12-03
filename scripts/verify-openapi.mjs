#!/usr/bin/env node
/**
 * Compare the committed Wiki.js 3 OpenAPI fragment with a live `/_api/json`
 * document when WIKI_OPENAPI_URL (or WIKI_BASE_URL) is set.
 * Never prints tokens, Authorization headers, or response bodies.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const fixture = JSON.parse(
  readFileSync(join(root, "tests/fixtures/wikijs-3-openapi.fragment.json"), "utf8"),
);

const fixturePaths = Object.keys(fixture.paths || {});
if (fixturePaths.length === 0) {
  console.error("OpenAPI fixture has no paths.");
  process.exit(1);
}

const raw = process.env.WIKI_OPENAPI_URL || process.env.WIKI_BASE_URL || "";
if (!raw.trim()) {
  console.log(`OpenAPI fixture OK: ${fixturePaths.length} paths. Set WIKI_OPENAPI_URL to a Wiki.js 3.6 origin (or a /_api/json URL) to compare with a live contract. No secrets are read or printed.`);
  process.exit(0);
}

const origin = raw.replace(/\/+$/, "");
const url = origin.endsWith("/json") || origin.includes("/_api/json") ? origin : `${origin}/_api/json`;
const token = process.env.WIKI_OPENAPI_TOKEN || "";
const headers = { Accept: "application/json" };
if (token) headers.Authorization = `Bearer ${token}`;

let payload;
try {
  const response = await fetch(url, { headers });
  if (!response.ok) {
    console.error(`Live OpenAPI request failed with HTTP ${response.status}. Check the URL; do not paste tokens into the log.`);
    process.exit(1);
  }
  payload = await response.json();
} catch (error) {
  const message = error instanceof Error ? error.message.replace(/https?:\/\/\S+/g, "<url>") : "request failed";
  console.error(`Could not download live OpenAPI: ${message}`);
  process.exit(1);
}

const livePaths = new Set(Object.keys(payload.paths || payload.Paths || {}));
if (livePaths.size === 0) {
  console.error("Live document had no paths. The URL may not be /_api/json.");
  process.exit(1);
}

const missing = fixturePaths.filter((path) => !livePaths.has(path) && !livePaths.has(`/_api${path}`) && !livePaths.has(path.replace(/^\//, "")));
if (missing.length) {
  console.error(`Live contract is missing fixture paths: ${missing.join(", ")}`);
  process.exit(1);
}
console.log(`Live contract contains all ${fixturePaths.length} fixture paths.`);