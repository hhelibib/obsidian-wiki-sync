#!/usr/bin/env node
/**
 * Local Obsidian compatibility and contract checks. No network, no secrets.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const errors = [];

const manifest = JSON.parse(readFileSync(join(root, "manifest.json"), "utf8"));
if (manifest.minAppVersion !== "1.11.5") {
  errors.push(`manifest.minAppVersion is ${manifest.minAppVersion}, expected 1.11.5 (SecretStorage encrypted persistence).`);
}
if (manifest.isDesktopOnly !== false) {
  errors.push("manifest.isDesktopOnly should be false; mobile limits are documented, not forced.");
}
if (manifest.version !== JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version) {
  errors.push("package.json version and manifest.json version differ.");
}

const source = readTree(join(root, "src"));
if (/graphql/i.test(source) && !/not.*GraphQL|不是.*GraphQL|no GraphQL/i.test(source)) {
  errors.push("src mentions GraphQL without a clear rejection; this plugin must use REST /_api only.");
}
if (!source.includes("secretStorage") && !source.includes("SecretStorage")) {
  errors.push("token storage should go through Obsidian SecretStorage.");
}

if (errors.length) {
  for (const error of errors) console.error(error);
  process.exit(1);
}
console.log("Obsidian compatibility checks passed: minAppVersion 1.11.5, REST /_api, SecretStorage, version alignment.");

function readTree(dir) {
  let out = "";
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    const stat = statSync(path);
    if (stat.isDirectory()) out += readTree(path);
    else if (name.endsWith(".ts") || name.endsWith(".md")) out += readFileSync(path, "utf8") + "\n";
  }
  return out;
}