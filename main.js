"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
var __esm = (fn, res) => function __init() {
  return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var __publicField = (obj, key, value) => __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value);

// src/api/http-client.ts
function parseRetryAfterMs(headers) {
  if (!headers) return void 0;
  let raw;
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === "retry-after" && value.trim()) {
      raw = value.trim();
      break;
    }
  }
  if (!raw) return void 0;
  if (/^\d+$/.test(raw)) return Math.max(0, Number(raw) * 1e3);
  const date = Date.parse(raw);
  if (Number.isNaN(date)) return void 0;
  return Math.max(0, date - Date.now());
}
function isSystemApiKey(token) {
  const claims = decodeJwtPayload(token);
  return Array.isArray(claims?.grp) && typeof claims.sub !== "string";
}
function explainWikiError(message) {
  if (/API keys act for groups/i.test(message) || /use a personal access token/i.test(message)) {
    return "\u5F53\u524D Token \u662F\u7BA1\u7406\u540E\u53F0\u7684 API Key\uFF0C\u4E0D\u80FD\u4FDD\u5B58\u9875\u9762\u3002\u8BF7\u7528\u8D26\u53F7\u81EA\u5DF1\u7684\u4E2A\u4EBA\u8BBF\u95EE\u4EE4\u724C\uFF1A\u6253\u5F00 Wiki.js\uFF0C\u8FDB\u5165\u4E2A\u4EBA\u8D44\u6599\u91CC\u7684 Access Tokens\uFF0C\u65B0\u5EFA\u4EE4\u724C\u5E76\u52FE\u9009 pages:write \u548C assets:write\uFF0C\u518D\u7C98\u8D34\u5230\u63D2\u4EF6\u91CC\u3002";
  }
  return message;
}
function decodeJwtPayload(token) {
  const part = token.split(".")[1];
  if (!part) return null;
  try {
    const base64 = part.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(base64.length + (4 - base64.length % 4) % 4, "=");
    const json = atob(padded);
    const data = JSON.parse(json);
    return typeof data === "object" && data !== null ? data : null;
  } catch {
    return null;
  }
}
function readError(response) {
  const json = response.json;
  if (typeof json?.message === "string" && json.message.trim()) return json.message.trim();
  if (typeof json?.error === "string" && json.error.trim()) return json.error.trim();
  const text = response.text?.trim();
  if (text) return text.slice(0, 500);
  return `HTTP ${response.status}`;
}
function whenAborted(signal, wasTimeout) {
  return new Promise((_, reject) => {
    const fail = () => {
      reject(wasTimeout() ? new WikiRequestTimeoutError() : Object.assign(new Error("\u5DF2\u53D6\u6D88\u8BF7\u6C42"), { name: "AbortError" }));
    };
    if (signal.aborted) {
      fail();
      return;
    }
    signal.addEventListener("abort", fail, { once: true });
  });
}
var WikiHttpError, DEFAULT_REQUEST_TIMEOUT_MS, DEFAULT_UPLOAD_TIMEOUT_MS, WikiRequestTimeoutError, WikiHttpClient;
var init_http_client = __esm({
  "src/api/http-client.ts"() {
    "use strict";
    WikiHttpError = class extends Error {
      constructor(status, message, headers) {
        super(message);
        this.status = status;
        this.headers = headers;
        const parsed = parseRetryAfterMs(headers);
        if (parsed != null) this.retryAfterMs = parsed;
      }
    };
    DEFAULT_REQUEST_TIMEOUT_MS = 3e4;
    DEFAULT_UPLOAD_TIMEOUT_MS = 6e4;
    WikiRequestTimeoutError = class extends Error {
      constructor(message = "\u8BF7\u6C42\u8D85\u65F6") {
        super(message);
        this.code = "ETIMEDOUT";
        this.name = "WikiRequestTimeoutError";
      }
    };
    WikiHttpClient = class {
      constructor(baseUrl, apiToken, transport, defaultTimeoutMs = DEFAULT_REQUEST_TIMEOUT_MS) {
        this.baseUrl = baseUrl;
        this.apiToken = apiToken;
        this.transport = transport;
        this.defaultTimeoutMs = defaultTimeoutMs;
      }
      async request(method, path, body, headers, options2) {
        const base = this.baseUrl.replace(/\/+$/, "");
        const response = await this.send(method, `${base}${path}`, body, headers, options2);
        if (response.status >= 400) {
          throw new WikiHttpError(response.status, explainWikiError(readError(response)), response.headers);
        }
        return response.json ?? {};
      }
      async send(method, url, body, headers, options2) {
        const timeoutMs = options2?.timeoutMs ?? this.defaultTimeoutMs;
        const controller = new AbortController();
        const onParentAbort = () => controller.abort();
        options2?.signal?.addEventListener("abort", onParentAbort);
        let timer;
        let timedOut = false;
        if (timeoutMs > 0) {
          timer = setTimeout(() => {
            timedOut = true;
            controller.abort();
          }, timeoutMs);
        }
        try {
          const request = {
            url,
            method,
            headers: {
              Authorization: `Bearer ${this.apiToken}`,
              Accept: "application/json",
              ...headers
            },
            body,
            signal: controller.signal
          };
          return await Promise.race([this.transport(request), whenAborted(controller.signal, () => timedOut)]);
        } catch (error) {
          if (timedOut) throw new WikiRequestTimeoutError();
          if (options2?.signal?.aborted) {
            const cancelled = new Error("\u5DF2\u53D6\u6D88\u8BF7\u6C42");
            cancelled.name = "AbortError";
            throw cancelled;
          }
          throw error;
        } finally {
          if (timer) clearTimeout(timer);
          options2?.signal?.removeEventListener("abort", onParentAbort);
        }
      }
    };
  }
});

// src/api/assets-api.ts
var AssetsApi;
var init_assets_api = __esm({
  "src/api/assets-api.ts"() {
    "use strict";
    init_http_client();
    AssetsApi = class {
      constructor(http) {
        this.http = http;
      }
      async uploadAsset(siteId, fileName2, bytes, mime, folderPath, locale) {
        const query = new URLSearchParams({ fileName: fileName2, locale });
        if (folderPath) query.set("folderPath", folderPath);
        const data = await this.http.request(
          "POST",
          `/_api/sites/${siteId}/assets?${query.toString()}`,
          bytes,
          { "Content-Type": mime },
          { timeoutMs: DEFAULT_UPLOAD_TIMEOUT_MS }
        );
        if (!data.asset?.id || !data.asset.fileName) {
          throw new Error(data.message || "\u9644\u4EF6\u4E0A\u4F20\u6CA1\u6709\u8FD4\u56DE asset");
        }
        return data.asset;
      }
    };
  }
});

// src/api/obsidian-transport.ts
var import_obsidian, obsidianTransport;
var init_obsidian_transport = __esm({
  "src/api/obsidian-transport.ts"() {
    "use strict";
    import_obsidian = require("obsidian");
    obsidianTransport = async (request) => {
      try {
        if (request.signal?.aborted) {
          const cancelled = new Error("\u5DF2\u53D6\u6D88\u8BF7\u6C42");
          cancelled.name = "AbortError";
          throw cancelled;
        }
        const response = await (0, import_obsidian.requestUrl)({
          url: request.url,
          method: request.method,
          headers: request.headers,
          body: request.body,
          throw: false
        });
        return {
          status: response.status,
          json: response.json,
          text: response.text ?? "",
          headers: response.headers ?? {}
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        throw new Error(`\u65E0\u6CD5\u8FDE\u63A5 Wiki.js\uFF1A${message}`);
      }
    };
  }
});

// src/api/pages-api.ts
var PagesApi;
var init_pages_api = __esm({
  "src/api/pages-api.ts"() {
    "use strict";
    init_http_client();
    PagesApi = class {
      constructor(http) {
        this.http = http;
      }
      async getPage(siteId, pageId, options2) {
        const query = new URLSearchParams({ withContent: "true" });
        if (options2?.locale) query.set("locale", options2.locale);
        if (options2?.path) query.set("path", options2.path);
        const data = await this.http.request("GET", `/_api/sites/${siteId}/pages/${pageId}?${query.toString()}`);
        if (!data?.id) throw new Error("\u9875\u9762\u54CD\u5E94\u91CC\u6CA1\u6709 id");
        return data;
      }
      async createPage(siteId, page) {
        const data = await this.http.request("POST", `/_api/sites/${siteId}/pages`, JSON.stringify(page), {
          "Content-Type": "application/json"
        });
        if (!data.page?.id) throw new Error(data.message || "\u521B\u5EFA\u9875\u9762\u6CA1\u6709\u8FD4\u56DE page.id");
        return data.page;
      }
      async updatePage(siteId, pageId, page) {
        const data = await this.http.request(
          "PATCH",
          `/_api/sites/${siteId}/pages/${pageId}`,
          JSON.stringify(page),
          { "Content-Type": "application/json" }
        );
        if (!data.page?.id) throw new Error(data.message || "\u66F4\u65B0\u9875\u9762\u6CA1\u6709\u8FD4\u56DE page.id");
        return data.page;
      }
      async queueRender(siteId, pageId) {
        await this.http.request("POST", `/_api/sites/${siteId}/pages/${pageId}/render`);
      }
      /** Wiki.js 3.x: DELETE returns 204. Requires delete:pages. */
      async deletePage(siteId, pageId) {
        await this.http.request("DELETE", `/_api/sites/${siteId}/pages/${pageId}`);
      }
      async findPage(siteId, wikiPath, locale) {
        const fromTree = await this.findPageInTree(siteId, wikiPath, locale);
        if (fromTree) return fromTree;
        return this.findPageBySearch(siteId, wikiPath, locale);
      }
      async findPageInTree(siteId, wikiPath, locale) {
        const slash = wikiPath.lastIndexOf("/");
        const parent = slash === -1 ? "" : wikiPath.slice(0, slash);
        const query = new URLSearchParams({
          locale,
          types: "page",
          depth: "1",
          limit: "1000"
        });
        if (parent) query.set("parentPath", parent);
        let items;
        try {
          items = await this.http.request("GET", `/_api/sites/${siteId}/tree?${query.toString()}`);
        } catch (error) {
          if (error instanceof WikiHttpError && error.status === 404) return null;
          throw error;
        }
        if (!Array.isArray(items)) return null;
        const composedOf = (item) => [item.folderPath, item.fileName].filter(Boolean).join("/");
        const candidates = items.filter((item) => item.type === "page" && item.id);
        const match = candidates.find((item) => composedOf(item) === wikiPath) ?? candidates.find((item) => composedOf(item).toLowerCase() === wikiPath.toLowerCase());
        return match?.id ? { id: match.id, path: composedOf(match) || wikiPath } : null;
      }
      async findPageBySearch(siteId, wikiPath, locale) {
        const query = new URLSearchParams({
          path: wikiPath,
          locales: locale,
          limit: "20",
          orderBy: "path",
          orderByDirection: "asc"
        });
        const data = await this.http.request("GET", `/_api/sites/${siteId}/pages/search?${query.toString()}`);
        const sameLocale = (data.results ?? []).filter((item) => item.locale === locale && item.id && typeof item.path === "string");
        const hit = sameLocale.find((item) => item.path === wikiPath) ?? sameLocale.find((item) => (item.path ?? "").toLowerCase() === wikiPath.toLowerCase());
        return hit?.id ? { id: hit.id, path: hit.path ?? wikiPath } : null;
      }
    };
  }
});

// src/collaboration/operator.ts
function parseOperator(value) {
  if (typeof value === "string") {
    const name2 = value.trim();
    return name2 ? { name: name2 } : null;
  }
  if (!isRecord(value)) return null;
  const name = scalar(value.name) || scalar(value.displayName) || scalar(value.email) || scalar(value.id) || scalar(value.userId);
  if (!name) return null;
  const operator = { name };
  const userId = scalar(value.id) || scalar(value.userId);
  const email = scalar(value.email);
  if (userId && userId !== name) operator.userId = userId;
  if (email && email !== name) operator.email = email;
  return operator;
}
function sanitizeOperator(value) {
  const operator = parseOperator(stripSecrets(value));
  return operator ?? void 0;
}
async function resolveVerifiedOperator(whoami) {
  try {
    const operator = await whoami();
    if (!operator?.name?.trim()) {
      return { operatorVerified: false, operatorSource: "none" };
    }
    return { operator, operatorVerified: true, operatorSource: "whoami" };
  } catch {
    return { operatorVerified: false, operatorSource: "none" };
  }
}
function attachOperatorToReport(report, operatorOrResolution) {
  const resolution = asResolution(operatorOrResolution);
  const next = {
    ...report,
    operatorVerified: resolution.operatorVerified,
    operatorSource: resolution.operatorSource
  };
  if (resolution.operatorVerified && resolution.operator) {
    next.operator = resolution.operator;
  } else {
    delete next.operator;
  }
  return next;
}
function historyEntriesFromReport(report, operator) {
  const verified = report.operatorVerified !== false;
  const who = operator ?? (verified ? report.operator : void 0);
  return report.items.map((item) => historyEntryFromItem(item, report.finishedAt, who, {
    operatorVerified: verified && Boolean(who),
    operatorSource: who ? report.operatorSource ?? "whoami" : "none"
  }));
}
function historyEntryFromItem(item, at, operator, meta) {
  const entry = { at, localPath: item.localPath, action: item.action };
  if (item.message) entry.message = item.message;
  if (operator && meta?.operatorVerified !== false) entry.operator = operator;
  if (meta?.operatorVerified != null) entry.operatorVerified = meta.operatorVerified;
  if (meta?.operatorSource) entry.operatorSource = meta.operatorSource;
  return entry;
}
function isOperatorResolution(value) {
  return "operatorVerified" in value;
}
function asResolution(value) {
  if (!value) return { operatorVerified: false, operatorSource: "none" };
  if (isOperatorResolution(value)) {
    return {
      operator: value.operator,
      operatorVerified: Boolean(value.operatorVerified && value.operator),
      operatorSource: value.operatorSource ?? (value.operatorVerified ? "whoami" : "none")
    };
  }
  return { operator: value, operatorVerified: true, operatorSource: "whoami" };
}
function appendSyncHistory(existing, entries, limit = 200) {
  return [...existing ?? [], ...entries].slice(-limit);
}
function stripSecrets(value) {
  if (!isRecord(value)) return value;
  const clean = {};
  for (const [key, entry] of Object.entries(value)) {
    if (SECRET_KEY.test(key)) continue;
    clean[key] = entry;
  }
  return clean;
}
function scalar(value) {
  if (typeof value !== "string") return void 0;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : void 0;
}
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
var SECRET_KEY;
var init_operator = __esm({
  "src/collaboration/operator.ts"() {
    "use strict";
    SECRET_KEY = /token|password|secret|authorization|apikey|api_key|credential/i;
  }
});

// src/api/sites-api.ts
function isWikiSite(value) {
  return typeof value === "object" && value !== null && typeof value.id === "string" && value.id.trim() !== "";
}
function siteLabel(site) {
  const title = site.title?.trim();
  const hostname = site.hostname?.trim();
  const name = title && hostname && title !== hostname ? `${title}\uFF08${hostname}\uFF09` : title || hostname || site.id;
  return site.isEnabled === false ? `${name}\uFF08\u5DF2\u505C\u7528\uFF09` : name;
}
var SitesApi;
var init_sites_api = __esm({
  "src/api/sites-api.ts"() {
    "use strict";
    init_operator();
    SitesApi = class {
      constructor(http) {
        this.http = http;
      }
      async whoami() {
        return (await this.whoamiProfile()).name;
      }
      async whoamiProfile() {
        const data = await this.http.request("GET", "/_api/users/whoami");
        return parseOperator(data) ?? { name: "\u5DF2\u8BA4\u8BC1" };
      }
      async getSite(siteIdOrHostname) {
        const data = await this.http.request("GET", `/_api/sites/${encodeURIComponent(siteIdOrHostname)}`);
        if (!data?.id) throw new Error("\u7AD9\u70B9\u54CD\u5E94\u91CC\u6CA1\u6709 id");
        return data;
      }
      async listSites() {
        const data = await this.http.request("GET", "/_api/sites");
        if (!Array.isArray(data)) throw new Error("\u7AD9\u70B9\u5217\u8868\u683C\u5F0F\u65E0\u6CD5\u8BC6\u522B");
        return data.filter(isWikiSite).sort((a, b) => siteLabel(a).localeCompare(siteLabel(b), "zh"));
      }
    };
  }
});

// src/api/wiki-client.ts
var wiki_client_exports = {};
__export(wiki_client_exports, {
  WikiHttpError: () => WikiHttpError,
  WikiJsClient: () => WikiJsClient,
  explainWikiError: () => explainWikiError,
  isSystemApiKey: () => isSystemApiKey,
  siteLabel: () => siteLabel
});
var WikiJsClient;
var init_wiki_client = __esm({
  "src/api/wiki-client.ts"() {
    "use strict";
    init_assets_api();
    init_http_client();
    init_obsidian_transport();
    init_pages_api();
    init_sites_api();
    init_http_client();
    init_sites_api();
    WikiJsClient = class {
      constructor(baseUrl, apiToken, transport = obsidianTransport) {
        this.http = new WikiHttpClient(baseUrl, apiToken, transport);
        this.sites = new SitesApi(this.http);
        this.pages = new PagesApi(this.http);
        this.assets = new AssetsApi(this.http);
      }
      whoami() {
        return this.sites.whoami();
      }
      whoamiProfile() {
        return this.sites.whoamiProfile();
      }
      getSite(siteIdOrHostname) {
        return this.sites.getSite(siteIdOrHostname);
      }
      listSites() {
        return this.sites.listSites();
      }
      getPage(siteId, pageId, options2) {
        return this.pages.getPage(siteId, pageId, options2);
      }
      createPage(siteId, page) {
        return this.pages.createPage(siteId, page);
      }
      updatePage(siteId, pageId, page) {
        return this.pages.updatePage(siteId, pageId, page);
      }
      queueRender(siteId, pageId) {
        return this.pages.queueRender(siteId, pageId);
      }
      findPage(siteId, wikiPath, locale) {
        return this.pages.findPage(siteId, wikiPath, locale);
      }
      deletePage(siteId, pageId) {
        return this.pages.deletePage(siteId, pageId);
      }
      uploadAsset(siteId, fileName2, bytes, mime, folderPath, locale) {
        return this.assets.uploadAsset(siteId, fileName2, bytes, mime, folderPath, locale);
      }
    };
  }
});

// src/mapping/path-normalizer.ts
function normalizeLocalPath(path) {
  if (typeof path !== "string") throw new PathNormalizeError("local path must be a string");
  const trimmed = path.trim();
  if (!trimmed) throw new PathNormalizeError("local path is empty");
  const unified = trimmed.replace(/\\/g, "/");
  const segments = collapseSegments(unified.split("/"), { allowAbsolute: false });
  return segments.join("/");
}
function normalizeRemotePath(path) {
  if (typeof path !== "string") throw new PathNormalizeError("remote path must be a string");
  const trimmed = path.trim();
  if (!trimmed) throw new PathNormalizeError("remote path is empty");
  let unified = trimmed.replace(/\\/g, "/");
  if (unified.toLowerCase().endsWith(".md")) {
    unified = unified.slice(0, -3);
  }
  const segments = collapseSegments(unified.split("/"), { allowAbsolute: true });
  if (segments.length === 0) return "/";
  return `/${segments.join("/")}`;
}
function toRemotePagePath(relativeMarkdownPath) {
  const local = normalizeLocalPath(relativeMarkdownPath);
  const withoutMd = local.toLowerCase().endsWith(".md") ? local.slice(0, -3) : local;
  if (!withoutMd) throw new PathNormalizeError("remote page path is empty after removing .md");
  const segments = collapseSegments(withoutMd.split("/"), { allowAbsolute: false });
  return segments.join("/");
}
function toLocalMarkdownPath(relativeRemotePath) {
  if (typeof relativeRemotePath !== "string") throw new PathNormalizeError("relative remote path must be a string");
  const trimmed = relativeRemotePath.trim().replace(/\\/g, "/").replace(/^\/+/, "");
  if (!trimmed || trimmed === ".") throw new PathNormalizeError("relative remote path is empty");
  const segments = collapseSegments(trimmed.split("/"), { allowAbsolute: false });
  let joined = segments.join("/");
  if (!joined.toLowerCase().endsWith(".md")) joined = `${joined}.md`;
  return joined;
}
function collapseSegments(parts, options2) {
  const out = [];
  for (const raw of parts) {
    if (raw === "" || raw === ".") continue;
    if (raw === "..") {
      throw new PathNormalizeError("path escapes vault/root via ..");
    }
    out.push(raw);
  }
  return out;
}
var PathNormalizeError;
var init_path_normalizer = __esm({
  "src/mapping/path-normalizer.ts"() {
    "use strict";
    PathNormalizeError = class extends Error {
      constructor(message) {
        super(message);
        this.code = "invalid-path";
        this.name = "PathNormalizeError";
      }
    };
  }
});

// src/mapping/mapping-validator.ts
function validateMappingDefinitions(mappings) {
  const issues = [];
  const byId = /* @__PURE__ */ new Map();
  for (const mapping of mappings) {
    if (!mapping.mappingId?.trim()) {
      issues.push({ code: "empty-root", message: "mappingId is required", mappingIds: [mapping.mappingId] });
      continue;
    }
    if (byId.has(mapping.mappingId)) {
      issues.push({
        code: "duplicate-mapping-id",
        message: `duplicate mappingId: ${mapping.mappingId}`,
        mappingIds: [mapping.mappingId],
        siteId: mapping.siteId
      });
    }
    byId.set(mapping.mappingId, mapping);
    try {
      const local = normalizeLocalPath(mapping.localRoot);
      if (!local) issues.push({ code: "empty-root", message: "localRoot is empty", mappingIds: [mapping.mappingId] });
    } catch (error) {
      issues.push({
        code: "invalid-path",
        message: error instanceof PathNormalizeError ? error.message : String(error),
        mappingIds: [mapping.mappingId]
      });
    }
    try {
      normalizeRemotePath(mapping.remoteRoot);
    } catch (error) {
      issues.push({
        code: "invalid-path",
        message: error instanceof PathNormalizeError ? error.message : String(error),
        mappingIds: [mapping.mappingId]
      });
    }
  }
  const enabled = mappings.filter((m) => m.enabled);
  for (let i = 0; i < enabled.length; i++) {
    for (let j = i + 1; j < enabled.length; j++) {
      const a = enabled[i];
      const b = enabled[j];
      if (a.siteId !== b.siteId) continue;
      try {
        const aLocal = normalizeLocalPath(a.localRoot);
        const bLocal = normalizeLocalPath(b.localRoot);
        if (aLocal === bLocal) {
          issues.push({
            code: "overlap",
            message: `identical localRoot between ${a.mappingId} and ${b.mappingId}`,
            mappingIds: [a.mappingId, b.mappingId],
            siteId: a.siteId
          });
        }
        const aRemote = normalizeRemotePath(a.remoteRoot);
        const bRemote = normalizeRemotePath(b.remoteRoot);
        if (aRemote === bRemote) {
          issues.push({
            code: "remote-collision",
            message: `identical remoteRoot between ${a.mappingId} and ${b.mappingId}`,
            mappingIds: [a.mappingId, b.mappingId],
            siteId: a.siteId
          });
        }
      } catch {
      }
    }
  }
  return { ok: issues.length === 0, issues };
}
function validateSites(sites) {
  const issues = [];
  const siteIds = /* @__PURE__ */ new Set();
  for (const site of sites) {
    if (!site.siteId?.trim()) {
      issues.push({ code: "empty-root", message: "siteId is required" });
      continue;
    }
    if (siteIds.has(site.siteId)) {
      issues.push({ code: "duplicate-site-id", message: `duplicate siteId: ${site.siteId}`, siteId: site.siteId });
    }
    siteIds.add(site.siteId);
    const mapped = validateMappingDefinitions(site.mappings);
    issues.push(...mapped.issues);
    for (const mapping of site.mappings) {
      if (mapping.siteId !== site.siteId) {
        issues.push({
          code: "invalid-path",
          message: `mapping ${mapping.mappingId} siteId ${mapping.siteId} != site ${site.siteId}`,
          mappingIds: [mapping.mappingId],
          siteId: site.siteId
        });
      }
    }
  }
  return { ok: issues.length === 0, issues };
}
var init_mapping_validator = __esm({
  "src/mapping/mapping-validator.ts"() {
    "use strict";
    init_path_normalizer();
  }
});

// node_modules/yaml/browser/dist/nodes/identity.js
function isCollection(node) {
  if (node && typeof node === "object")
    switch (node[NODE_TYPE]) {
      case MAP:
      case SEQ:
        return true;
    }
  return false;
}
function isNode(node) {
  if (node && typeof node === "object")
    switch (node[NODE_TYPE]) {
      case ALIAS:
      case MAP:
      case SCALAR:
      case SEQ:
        return true;
    }
  return false;
}
var ALIAS, DOC, MAP, PAIR, SCALAR, SEQ, NODE_TYPE, isAlias, isDocument, isMap, isPair, isScalar, isSeq, hasAnchor;
var init_identity = __esm({
  "node_modules/yaml/browser/dist/nodes/identity.js"() {
    ALIAS = Symbol.for("yaml.alias");
    DOC = Symbol.for("yaml.document");
    MAP = Symbol.for("yaml.map");
    PAIR = Symbol.for("yaml.pair");
    SCALAR = Symbol.for("yaml.scalar");
    SEQ = Symbol.for("yaml.seq");
    NODE_TYPE = Symbol.for("yaml.node.type");
    isAlias = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === ALIAS;
    isDocument = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === DOC;
    isMap = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === MAP;
    isPair = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === PAIR;
    isScalar = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === SCALAR;
    isSeq = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === SEQ;
    hasAnchor = (node) => (isScalar(node) || isCollection(node)) && !!node.anchor;
  }
});

// node_modules/yaml/browser/dist/visit.js
function visit(node, visitor) {
  const visitor_ = initVisitor(visitor);
  if (isDocument(node)) {
    const cd = visit_(null, node.contents, visitor_, Object.freeze([node]));
    if (cd === REMOVE)
      node.contents = null;
  } else
    visit_(null, node, visitor_, Object.freeze([]));
}
function visit_(key, node, visitor, path) {
  const ctrl = callVisitor(key, node, visitor, path);
  if (isNode(ctrl) || isPair(ctrl)) {
    replaceNode(key, path, ctrl);
    return visit_(key, ctrl, visitor, path);
  }
  if (typeof ctrl !== "symbol") {
    if (isCollection(node)) {
      path = Object.freeze(path.concat(node));
      for (let i = 0; i < node.items.length; ++i) {
        const ci = visit_(i, node.items[i], visitor, path);
        if (typeof ci === "number")
          i = ci - 1;
        else if (ci === BREAK)
          return BREAK;
        else if (ci === REMOVE) {
          node.items.splice(i, 1);
          i -= 1;
        }
      }
    } else if (isPair(node)) {
      path = Object.freeze(path.concat(node));
      const ck = visit_("key", node.key, visitor, path);
      if (ck === BREAK)
        return BREAK;
      else if (ck === REMOVE)
        node.key = null;
      const cv = visit_("value", node.value, visitor, path);
      if (cv === BREAK)
        return BREAK;
      else if (cv === REMOVE)
        node.value = null;
    }
  }
  return ctrl;
}
async function visitAsync(node, visitor) {
  const visitor_ = initVisitor(visitor);
  if (isDocument(node)) {
    const cd = await visitAsync_(null, node.contents, visitor_, Object.freeze([node]));
    if (cd === REMOVE)
      node.contents = null;
  } else
    await visitAsync_(null, node, visitor_, Object.freeze([]));
}
async function visitAsync_(key, node, visitor, path) {
  const ctrl = await callVisitor(key, node, visitor, path);
  if (isNode(ctrl) || isPair(ctrl)) {
    replaceNode(key, path, ctrl);
    return visitAsync_(key, ctrl, visitor, path);
  }
  if (typeof ctrl !== "symbol") {
    if (isCollection(node)) {
      path = Object.freeze(path.concat(node));
      for (let i = 0; i < node.items.length; ++i) {
        const ci = await visitAsync_(i, node.items[i], visitor, path);
        if (typeof ci === "number")
          i = ci - 1;
        else if (ci === BREAK)
          return BREAK;
        else if (ci === REMOVE) {
          node.items.splice(i, 1);
          i -= 1;
        }
      }
    } else if (isPair(node)) {
      path = Object.freeze(path.concat(node));
      const ck = await visitAsync_("key", node.key, visitor, path);
      if (ck === BREAK)
        return BREAK;
      else if (ck === REMOVE)
        node.key = null;
      const cv = await visitAsync_("value", node.value, visitor, path);
      if (cv === BREAK)
        return BREAK;
      else if (cv === REMOVE)
        node.value = null;
    }
  }
  return ctrl;
}
function initVisitor(visitor) {
  if (typeof visitor === "object" && (visitor.Collection || visitor.Node || visitor.Value)) {
    return Object.assign({
      Alias: visitor.Node,
      Map: visitor.Node,
      Scalar: visitor.Node,
      Seq: visitor.Node
    }, visitor.Value && {
      Map: visitor.Value,
      Scalar: visitor.Value,
      Seq: visitor.Value
    }, visitor.Collection && {
      Map: visitor.Collection,
      Seq: visitor.Collection
    }, visitor);
  }
  return visitor;
}
function callVisitor(key, node, visitor, path) {
  if (typeof visitor === "function")
    return visitor(key, node, path);
  if (isMap(node))
    return visitor.Map?.(key, node, path);
  if (isSeq(node))
    return visitor.Seq?.(key, node, path);
  if (isPair(node))
    return visitor.Pair?.(key, node, path);
  if (isScalar(node))
    return visitor.Scalar?.(key, node, path);
  if (isAlias(node))
    return visitor.Alias?.(key, node, path);
  return void 0;
}
function replaceNode(key, path, node) {
  const parent = path[path.length - 1];
  if (isCollection(parent)) {
    parent.items[key] = node;
  } else if (isPair(parent)) {
    if (key === "key")
      parent.key = node;
    else
      parent.value = node;
  } else if (isDocument(parent)) {
    parent.contents = node;
  } else {
    const pt = isAlias(parent) ? "alias" : "scalar";
    throw new Error(`Cannot replace node with ${pt} parent`);
  }
}
var BREAK, SKIP, REMOVE;
var init_visit = __esm({
  "node_modules/yaml/browser/dist/visit.js"() {
    init_identity();
    BREAK = Symbol("break visit");
    SKIP = Symbol("skip children");
    REMOVE = Symbol("remove node");
    visit.BREAK = BREAK;
    visit.SKIP = SKIP;
    visit.REMOVE = REMOVE;
    visitAsync.BREAK = BREAK;
    visitAsync.SKIP = SKIP;
    visitAsync.REMOVE = REMOVE;
  }
});

// node_modules/yaml/browser/dist/doc/directives.js
var escapeChars, escapeTagName, Directives;
var init_directives = __esm({
  "node_modules/yaml/browser/dist/doc/directives.js"() {
    init_identity();
    init_visit();
    escapeChars = {
      "!": "%21",
      ",": "%2C",
      "[": "%5B",
      "]": "%5D",
      "{": "%7B",
      "}": "%7D"
    };
    escapeTagName = (tn) => tn.replace(/[!,[\]{}]/g, (ch) => escapeChars[ch]);
    Directives = class _Directives {
      constructor(yaml, tags) {
        this.docStart = null;
        this.docEnd = false;
        this.yaml = Object.assign({}, _Directives.defaultYaml, yaml);
        this.tags = Object.assign({}, _Directives.defaultTags, tags);
      }
      clone() {
        const copy = new _Directives(this.yaml, this.tags);
        copy.docStart = this.docStart;
        return copy;
      }
      /**
       * During parsing, get a Directives instance for the current document and
       * update the stream state according to the current version's spec.
       */
      atDocument() {
        const res = new _Directives(this.yaml, this.tags);
        switch (this.yaml.version) {
          case "1.1":
            this.atNextDocument = true;
            break;
          case "1.2":
            this.atNextDocument = false;
            this.yaml = {
              explicit: _Directives.defaultYaml.explicit,
              version: "1.2"
            };
            this.tags = Object.assign({}, _Directives.defaultTags);
            break;
        }
        return res;
      }
      /**
       * @param onError - May be called even if the action was successful
       * @returns `true` on success
       */
      add(line, onError) {
        if (this.atNextDocument) {
          this.yaml = { explicit: _Directives.defaultYaml.explicit, version: "1.1" };
          this.tags = Object.assign({}, _Directives.defaultTags);
          this.atNextDocument = false;
        }
        const parts = line.trim().split(/[ \t]+/);
        const name = parts.shift();
        switch (name) {
          case "%TAG": {
            if (parts.length !== 2) {
              onError(0, "%TAG directive should contain exactly two parts");
              if (parts.length < 2)
                return false;
            }
            const [handle, prefix] = parts;
            this.tags[handle] = prefix;
            return true;
          }
          case "%YAML": {
            this.yaml.explicit = true;
            if (parts.length !== 1) {
              onError(0, "%YAML directive should contain exactly one part");
              return false;
            }
            const [version] = parts;
            if (version === "1.1" || version === "1.2") {
              this.yaml.version = version;
              return true;
            } else {
              const isValid = /^\d+\.\d+$/.test(version);
              onError(6, `Unsupported YAML version ${version}`, isValid);
              return false;
            }
          }
          default:
            onError(0, `Unknown directive ${name}`, true);
            return false;
        }
      }
      /**
       * Resolves a tag, matching handles to those defined in %TAG directives.
       *
       * @returns Resolved tag, which may also be the non-specific tag `'!'` or a
       *   `'!local'` tag, or `null` if unresolvable.
       */
      tagName(source, onError) {
        if (source === "!")
          return "!";
        if (source[0] !== "!") {
          onError(`Not a valid tag: ${source}`);
          return null;
        }
        if (source[1] === "<") {
          const verbatim = source.slice(2, -1);
          if (verbatim === "!" || verbatim === "!!") {
            onError(`Verbatim tags aren't resolved, so ${source} is invalid.`);
            return null;
          }
          if (source[source.length - 1] !== ">")
            onError("Verbatim tags must end with a >");
          return verbatim;
        }
        const [, handle, suffix] = source.match(/^(.*!)([^!]*)$/s);
        if (!suffix)
          onError(`The ${source} tag has no suffix`);
        const prefix = this.tags[handle];
        if (prefix) {
          try {
            return prefix + decodeURIComponent(suffix);
          } catch (error) {
            onError(String(error));
            return null;
          }
        }
        if (handle === "!")
          return source;
        onError(`Could not resolve tag: ${source}`);
        return null;
      }
      /**
       * Given a fully resolved tag, returns its printable string form,
       * taking into account current tag prefixes and defaults.
       */
      tagString(tag2) {
        for (const [handle, prefix] of Object.entries(this.tags)) {
          if (tag2.startsWith(prefix))
            return handle + escapeTagName(tag2.substring(prefix.length));
        }
        return tag2[0] === "!" ? tag2 : `!<${tag2}>`;
      }
      toString(doc) {
        const lines = this.yaml.explicit ? [`%YAML ${this.yaml.version || "1.2"}`] : [];
        const tagEntries = Object.entries(this.tags);
        let tagNames;
        if (doc && tagEntries.length > 0 && isNode(doc.contents)) {
          const tags = {};
          visit(doc.contents, (_key, node) => {
            if (isNode(node) && node.tag)
              tags[node.tag] = true;
          });
          tagNames = Object.keys(tags);
        } else
          tagNames = [];
        for (const [handle, prefix] of tagEntries) {
          if (handle === "!!" && prefix === "tag:yaml.org,2002:")
            continue;
          if (!doc || tagNames.some((tn) => tn.startsWith(prefix)))
            lines.push(`%TAG ${handle} ${prefix}`);
        }
        return lines.join("\n");
      }
    };
    Directives.defaultYaml = { explicit: false, version: "1.2" };
    Directives.defaultTags = { "!!": "tag:yaml.org,2002:" };
  }
});

// node_modules/yaml/browser/dist/doc/anchors.js
function anchorIsValid(anchor) {
  if (/[\x00-\x19\s,[\]{}]/.test(anchor)) {
    const sa = JSON.stringify(anchor);
    const msg = `Anchor must not contain whitespace or control characters: ${sa}`;
    throw new Error(msg);
  }
  return true;
}
function anchorNames(root) {
  const anchors = /* @__PURE__ */ new Set();
  visit(root, {
    Value(_key, node) {
      if (node.anchor)
        anchors.add(node.anchor);
    }
  });
  return anchors;
}
function findNewAnchor(prefix, exclude) {
  for (let i = 1; true; ++i) {
    const name = `${prefix}${i}`;
    if (!exclude.has(name))
      return name;
  }
}
function createNodeAnchors(doc, prefix) {
  const aliasObjects = [];
  const sourceObjects = /* @__PURE__ */ new Map();
  let prevAnchors = null;
  return {
    onAnchor: (source) => {
      aliasObjects.push(source);
      prevAnchors ?? (prevAnchors = anchorNames(doc));
      const anchor = findNewAnchor(prefix, prevAnchors);
      prevAnchors.add(anchor);
      return anchor;
    },
    /**
     * With circular references, the source node is only resolved after all
     * of its child nodes are. This is why anchors are set only after all of
     * the nodes have been created.
     */
    setAnchors: () => {
      for (const source of aliasObjects) {
        const ref = sourceObjects.get(source);
        if (typeof ref === "object" && ref.anchor && (isScalar(ref.node) || isCollection(ref.node))) {
          ref.node.anchor = ref.anchor;
        } else {
          const error = new Error("Failed to resolve repeated object (this should not happen)");
          error.source = source;
          throw error;
        }
      }
    },
    sourceObjects
  };
}
var init_anchors = __esm({
  "node_modules/yaml/browser/dist/doc/anchors.js"() {
    init_identity();
    init_visit();
  }
});

// node_modules/yaml/browser/dist/doc/applyReviver.js
function applyReviver(reviver, obj, key, val) {
  if (val && typeof val === "object") {
    if (Array.isArray(val)) {
      for (let i = 0, len = val.length; i < len; ++i) {
        const v0 = val[i];
        const v1 = applyReviver(reviver, val, String(i), v0);
        if (v1 === void 0)
          delete val[i];
        else if (v1 !== v0)
          val[i] = v1;
      }
    } else if (val instanceof Map) {
      for (const k of Array.from(val.keys())) {
        const v0 = val.get(k);
        const v1 = applyReviver(reviver, val, k, v0);
        if (v1 === void 0)
          val.delete(k);
        else if (v1 !== v0)
          val.set(k, v1);
      }
    } else if (val instanceof Set) {
      for (const v0 of Array.from(val)) {
        const v1 = applyReviver(reviver, val, v0, v0);
        if (v1 === void 0)
          val.delete(v0);
        else if (v1 !== v0) {
          val.delete(v0);
          val.add(v1);
        }
      }
    } else {
      for (const [k, v0] of Object.entries(val)) {
        const v1 = applyReviver(reviver, val, k, v0);
        if (v1 === void 0)
          delete val[k];
        else if (v1 !== v0)
          val[k] = v1;
      }
    }
  }
  return reviver.call(obj, key, val);
}
var init_applyReviver = __esm({
  "node_modules/yaml/browser/dist/doc/applyReviver.js"() {
  }
});

// node_modules/yaml/browser/dist/nodes/toJS.js
function toJS(value, arg, ctx) {
  if (Array.isArray(value))
    return value.map((v, i) => toJS(v, String(i), ctx));
  if (value && typeof value.toJSON === "function") {
    if (!ctx || !hasAnchor(value))
      return value.toJSON(arg, ctx);
    const data = { aliasCount: 0, count: 1, res: void 0 };
    ctx.anchors.set(value, data);
    ctx.onCreate = (res2) => {
      data.res = res2;
      delete ctx.onCreate;
    };
    const res = value.toJSON(arg, ctx);
    if (ctx.onCreate)
      ctx.onCreate(res);
    return res;
  }
  if (typeof value === "bigint" && !ctx?.keep)
    return Number(value);
  return value;
}
var init_toJS = __esm({
  "node_modules/yaml/browser/dist/nodes/toJS.js"() {
    init_identity();
  }
});

// node_modules/yaml/browser/dist/nodes/Node.js
var NodeBase;
var init_Node = __esm({
  "node_modules/yaml/browser/dist/nodes/Node.js"() {
    init_applyReviver();
    init_identity();
    init_toJS();
    NodeBase = class {
      constructor(type) {
        Object.defineProperty(this, NODE_TYPE, { value: type });
      }
      /** Create a copy of this node.  */
      clone() {
        const copy = Object.create(Object.getPrototypeOf(this), Object.getOwnPropertyDescriptors(this));
        if (this.range)
          copy.range = this.range.slice();
        return copy;
      }
      /** A plain JavaScript representation of this node. */
      toJS(doc, { mapAsMap, maxAliasCount, onAnchor, reviver } = {}) {
        if (!isDocument(doc))
          throw new TypeError("A document argument is required");
        const ctx = {
          anchors: /* @__PURE__ */ new Map(),
          doc,
          keep: true,
          mapAsMap: mapAsMap === true,
          mapKeyWarned: false,
          maxAliasCount: typeof maxAliasCount === "number" ? maxAliasCount : 100
        };
        const res = toJS(this, "", ctx);
        if (typeof onAnchor === "function")
          for (const { count: count3, res: res2 } of ctx.anchors.values())
            onAnchor(res2, count3);
        return typeof reviver === "function" ? applyReviver(reviver, { "": res }, "", res) : res;
      }
    };
  }
});

// node_modules/yaml/browser/dist/nodes/Alias.js
function getAliasCount(doc, node, anchors) {
  if (isAlias(node)) {
    const source = node.resolve(doc);
    const anchor = anchors && source && anchors.get(source);
    return anchor ? anchor.count * anchor.aliasCount : 0;
  } else if (isCollection(node)) {
    let count3 = 0;
    for (const item of node.items) {
      const c = getAliasCount(doc, item, anchors);
      if (c > count3)
        count3 = c;
    }
    return count3;
  } else if (isPair(node)) {
    const kc = getAliasCount(doc, node.key, anchors);
    const vc = getAliasCount(doc, node.value, anchors);
    return Math.max(kc, vc);
  }
  return 1;
}
var Alias;
var init_Alias = __esm({
  "node_modules/yaml/browser/dist/nodes/Alias.js"() {
    init_anchors();
    init_visit();
    init_identity();
    init_Node();
    init_toJS();
    Alias = class extends NodeBase {
      constructor(source) {
        super(ALIAS);
        this.source = source;
        Object.defineProperty(this, "tag", {
          set() {
            throw new Error("Alias nodes cannot have tags");
          }
        });
      }
      /**
       * Resolve the value of this alias within `doc`, finding the last
       * instance of the `source` anchor before this node.
       */
      resolve(doc, ctx) {
        if (ctx?.maxAliasCount === 0)
          throw new ReferenceError("Alias resolution is disabled");
        let nodes;
        if (ctx?.aliasResolveCache) {
          nodes = ctx.aliasResolveCache;
        } else {
          nodes = [];
          visit(doc, {
            Node: (_key, node) => {
              if (isAlias(node) || hasAnchor(node))
                nodes.push(node);
            }
          });
          if (ctx)
            ctx.aliasResolveCache = nodes;
        }
        let found = void 0;
        for (const node of nodes) {
          if (node === this)
            break;
          if (node.anchor === this.source)
            found = node;
        }
        if (found && ctx) {
          const { anchors, doc: doc2, maxAliasCount } = ctx;
          let data = anchors.get(found);
          if (!data) {
            toJS(found, null, ctx);
            data = anchors.get(found);
          }
          if (data?.res === void 0) {
            const msg = "This should not happen: Alias anchor was not resolved?";
            throw new ReferenceError(msg);
          }
          if (maxAliasCount >= 0) {
            data.count += 1;
            if (data.aliasCount === 0)
              data.aliasCount = getAliasCount(doc2, found, anchors);
            if (data.count * data.aliasCount > maxAliasCount) {
              const msg = "Excessive alias count indicates a resource exhaustion attack";
              throw new ReferenceError(msg);
            }
          }
        }
        return found;
      }
      toJSON(_arg, ctx) {
        if (!ctx)
          return { source: this.source };
        const source = this.resolve(ctx.doc, ctx);
        if (!source) {
          const msg = `Unresolved alias (the anchor must be set before the alias): ${this.source}`;
          throw new ReferenceError(msg);
        }
        return ctx.anchors.get(source).res;
      }
      toString(ctx, _onComment, _onChompKeep) {
        const src = `*${this.source}`;
        if (ctx) {
          anchorIsValid(this.source);
          if (ctx.options.verifyAliasOrder && !ctx.anchors.has(this.source)) {
            const msg = `Unresolved alias (the anchor must be set before the alias): ${this.source}`;
            throw new Error(msg);
          }
          if (ctx.implicitKey)
            return `${src} `;
        }
        return src;
      }
    };
  }
});

// node_modules/yaml/browser/dist/nodes/Scalar.js
var isScalarValue, Scalar;
var init_Scalar = __esm({
  "node_modules/yaml/browser/dist/nodes/Scalar.js"() {
    init_identity();
    init_Node();
    init_toJS();
    isScalarValue = (value) => !value || typeof value !== "function" && typeof value !== "object";
    Scalar = class extends NodeBase {
      constructor(value) {
        super(SCALAR);
        this.value = value;
      }
      toJSON(arg, ctx) {
        return ctx?.keep ? this.value : toJS(this.value, arg, ctx);
      }
      toString() {
        return String(this.value);
      }
    };
    Scalar.BLOCK_FOLDED = "BLOCK_FOLDED";
    Scalar.BLOCK_LITERAL = "BLOCK_LITERAL";
    Scalar.PLAIN = "PLAIN";
    Scalar.QUOTE_DOUBLE = "QUOTE_DOUBLE";
    Scalar.QUOTE_SINGLE = "QUOTE_SINGLE";
  }
});

// node_modules/yaml/browser/dist/doc/createNode.js
function findTagObject(value, tagName, tags) {
  if (tagName) {
    const match = tags.filter((t) => t.tag === tagName);
    const tagObj = match.find((t) => !t.format) ?? match[0];
    if (!tagObj)
      throw new Error(`Tag ${tagName} not found`);
    return tagObj;
  }
  return tags.find((t) => t.identify?.(value) && !t.format);
}
function createNode(value, tagName, ctx) {
  if (isDocument(value))
    value = value.contents;
  if (isNode(value))
    return value;
  if (isPair(value)) {
    const map2 = ctx.schema[MAP].createNode?.(ctx.schema, null, ctx);
    map2.items.push(value);
    return map2;
  }
  if (value instanceof String || value instanceof Number || value instanceof Boolean || typeof BigInt !== "undefined" && value instanceof BigInt) {
    value = value.valueOf();
  }
  const { aliasDuplicateObjects, onAnchor, onTagObj, schema: schema4, sourceObjects } = ctx;
  let ref = void 0;
  if (aliasDuplicateObjects && value && typeof value === "object") {
    ref = sourceObjects.get(value);
    if (ref) {
      ref.anchor ?? (ref.anchor = onAnchor(value));
      return new Alias(ref.anchor);
    } else {
      ref = { anchor: null, node: null };
      sourceObjects.set(value, ref);
    }
  }
  if (tagName?.startsWith("!!"))
    tagName = defaultTagPrefix + tagName.slice(2);
  let tagObj = findTagObject(value, tagName, schema4.tags);
  if (!tagObj) {
    if (value && typeof value.toJSON === "function") {
      value = value.toJSON();
    }
    if (!value || typeof value !== "object") {
      const node2 = new Scalar(value);
      if (ref)
        ref.node = node2;
      return node2;
    }
    tagObj = value instanceof Map ? schema4[MAP] : Symbol.iterator in Object(value) ? schema4[SEQ] : schema4[MAP];
  }
  if (onTagObj) {
    onTagObj(tagObj);
    delete ctx.onTagObj;
  }
  const node = tagObj?.createNode ? tagObj.createNode(ctx.schema, value, ctx) : typeof tagObj?.nodeClass?.from === "function" ? tagObj.nodeClass.from(ctx.schema, value, ctx) : new Scalar(value);
  if (tagName)
    node.tag = tagName;
  else if (!tagObj.default)
    node.tag = tagObj.tag;
  if (ref)
    ref.node = node;
  return node;
}
var defaultTagPrefix;
var init_createNode = __esm({
  "node_modules/yaml/browser/dist/doc/createNode.js"() {
    init_Alias();
    init_identity();
    init_Scalar();
    defaultTagPrefix = "tag:yaml.org,2002:";
  }
});

// node_modules/yaml/browser/dist/nodes/Collection.js
function collectionFromPath(schema4, path, value) {
  let v = value;
  for (let i = path.length - 1; i >= 0; --i) {
    const k = path[i];
    if (typeof k === "number" && Number.isInteger(k) && k >= 0) {
      const a = [];
      a[k] = v;
      v = a;
    } else {
      v = /* @__PURE__ */ new Map([[k, v]]);
    }
  }
  return createNode(v, void 0, {
    aliasDuplicateObjects: false,
    keepUndefined: false,
    onAnchor: () => {
      throw new Error("This should not happen, please report a bug.");
    },
    schema: schema4,
    sourceObjects: /* @__PURE__ */ new Map()
  });
}
var isEmptyPath, Collection;
var init_Collection = __esm({
  "node_modules/yaml/browser/dist/nodes/Collection.js"() {
    init_createNode();
    init_identity();
    init_Node();
    isEmptyPath = (path) => path == null || typeof path === "object" && !!path[Symbol.iterator]().next().done;
    Collection = class extends NodeBase {
      constructor(type, schema4) {
        super(type);
        Object.defineProperty(this, "schema", {
          value: schema4,
          configurable: true,
          enumerable: false,
          writable: true
        });
      }
      /**
       * Create a copy of this collection.
       *
       * @param schema - If defined, overwrites the original's schema
       */
      clone(schema4) {
        const copy = Object.create(Object.getPrototypeOf(this), Object.getOwnPropertyDescriptors(this));
        if (schema4)
          copy.schema = schema4;
        copy.items = copy.items.map((it) => isNode(it) || isPair(it) ? it.clone(schema4) : it);
        if (this.range)
          copy.range = this.range.slice();
        return copy;
      }
      /**
       * Adds a value to the collection. For `!!map` and `!!omap` the value must
       * be a Pair instance or a `{ key, value }` object, which may not have a key
       * that already exists in the map.
       */
      addIn(path, value) {
        if (isEmptyPath(path))
          this.add(value);
        else {
          const [key, ...rest] = path;
          const node = this.get(key, true);
          if (isCollection(node))
            node.addIn(rest, value);
          else if (node === void 0 && this.schema)
            this.set(key, collectionFromPath(this.schema, rest, value));
          else
            throw new Error(`Expected YAML collection at ${key}. Remaining path: ${rest}`);
        }
      }
      /**
       * Removes a value from the collection.
       * @returns `true` if the item was found and removed.
       */
      deleteIn(path) {
        const [key, ...rest] = path;
        if (rest.length === 0)
          return this.delete(key);
        const node = this.get(key, true);
        if (isCollection(node))
          return node.deleteIn(rest);
        else
          throw new Error(`Expected YAML collection at ${key}. Remaining path: ${rest}`);
      }
      /**
       * Returns item at `key`, or `undefined` if not found. By default unwraps
       * scalar values from their surrounding node; to disable set `keepScalar` to
       * `true` (collections are always returned intact).
       */
      getIn(path, keepScalar) {
        const [key, ...rest] = path;
        const node = this.get(key, true);
        if (rest.length === 0)
          return !keepScalar && isScalar(node) ? node.value : node;
        else
          return isCollection(node) ? node.getIn(rest, keepScalar) : void 0;
      }
      hasAllNullValues(allowScalar) {
        return this.items.every((node) => {
          if (!isPair(node))
            return false;
          const n = node.value;
          return n == null || allowScalar && isScalar(n) && n.value == null && !n.commentBefore && !n.comment && !n.tag;
        });
      }
      /**
       * Checks if the collection includes a value with the key `key`.
       */
      hasIn(path) {
        const [key, ...rest] = path;
        if (rest.length === 0)
          return this.has(key);
        const node = this.get(key, true);
        return isCollection(node) ? node.hasIn(rest) : false;
      }
      /**
       * Sets a value in this collection. For `!!set`, `value` needs to be a
       * boolean to add/remove the item from the set.
       */
      setIn(path, value) {
        const [key, ...rest] = path;
        if (rest.length === 0) {
          this.set(key, value);
        } else {
          const node = this.get(key, true);
          if (isCollection(node))
            node.setIn(rest, value);
          else if (node === void 0 && this.schema)
            this.set(key, collectionFromPath(this.schema, rest, value));
          else
            throw new Error(`Expected YAML collection at ${key}. Remaining path: ${rest}`);
        }
      }
    };
  }
});

// node_modules/yaml/browser/dist/stringify/stringifyComment.js
function indentComment(comment, indent) {
  if (/^\n+$/.test(comment))
    return comment.substring(1);
  return indent ? comment.replace(/^(?! *$)/gm, indent) : comment;
}
var stringifyComment, lineComment;
var init_stringifyComment = __esm({
  "node_modules/yaml/browser/dist/stringify/stringifyComment.js"() {
    stringifyComment = (str) => str.replace(/^(?!$)(?: $)?/gm, "#");
    lineComment = (str, indent, comment) => str.endsWith("\n") ? indentComment(comment, indent) : comment.includes("\n") ? "\n" + indentComment(comment, indent) : (str.endsWith(" ") ? "" : " ") + comment;
  }
});

// node_modules/yaml/browser/dist/stringify/foldFlowLines.js
function foldFlowLines(text, indent, mode = "flow", { indentAtStart, lineWidth = 80, minContentWidth = 20, onFold, onOverflow } = {}) {
  if (!lineWidth || lineWidth < 0)
    return text;
  if (lineWidth < minContentWidth)
    minContentWidth = 0;
  const endStep = Math.max(1 + minContentWidth, 1 + lineWidth - indent.length);
  if (text.length <= endStep)
    return text;
  const folds = [];
  const escapedFolds = {};
  let end = lineWidth - indent.length;
  if (typeof indentAtStart === "number") {
    if (indentAtStart > lineWidth - Math.max(2, minContentWidth))
      folds.push(0);
    else
      end = lineWidth - indentAtStart;
  }
  let split = void 0;
  let prev = void 0;
  let overflow = false;
  let i = -1;
  let escStart = -1;
  let escEnd = -1;
  if (mode === FOLD_BLOCK) {
    i = consumeMoreIndentedLines(text, i, indent.length);
    if (i !== -1)
      end = i + endStep;
  }
  for (let ch; ch = text[i += 1]; ) {
    if (mode === FOLD_QUOTED && ch === "\\") {
      escStart = i;
      switch (text[i + 1]) {
        case "x":
          i += 3;
          break;
        case "u":
          i += 5;
          break;
        case "U":
          i += 9;
          break;
        default:
          i += 1;
      }
      escEnd = i;
    }
    if (ch === "\n") {
      if (mode === FOLD_BLOCK)
        i = consumeMoreIndentedLines(text, i, indent.length);
      end = i + indent.length + endStep;
      split = void 0;
    } else {
      if (ch === " " && prev && prev !== " " && prev !== "\n" && prev !== "	") {
        const next = text[i + 1];
        if (next && next !== " " && next !== "\n" && next !== "	")
          split = i;
      }
      if (i >= end) {
        if (split) {
          folds.push(split);
          end = split + endStep;
          split = void 0;
        } else if (mode === FOLD_QUOTED) {
          while (prev === " " || prev === "	") {
            prev = ch;
            ch = text[i += 1];
            overflow = true;
          }
          const j = i > escEnd + 1 ? i - 2 : escStart - 1;
          if (escapedFolds[j])
            return text;
          folds.push(j);
          escapedFolds[j] = true;
          end = j + endStep;
          split = void 0;
        } else {
          overflow = true;
        }
      }
    }
    prev = ch;
  }
  if (overflow && onOverflow)
    onOverflow();
  if (folds.length === 0)
    return text;
  if (onFold)
    onFold();
  let res = text.slice(0, folds[0]);
  for (let i2 = 0; i2 < folds.length; ++i2) {
    const fold = folds[i2];
    const end2 = folds[i2 + 1] || text.length;
    if (fold === 0)
      res = `
${indent}${text.slice(0, end2)}`;
    else {
      if (mode === FOLD_QUOTED && escapedFolds[fold])
        res += `${text[fold]}\\`;
      res += `
${indent}${text.slice(fold + 1, end2)}`;
    }
  }
  return res;
}
function consumeMoreIndentedLines(text, i, indent) {
  let end = i;
  let start = i + 1;
  let ch = text[start];
  while (ch === " " || ch === "	") {
    if (i < start + indent) {
      ch = text[++i];
    } else {
      do {
        ch = text[++i];
      } while (ch && ch !== "\n");
      end = i;
      start = i + 1;
      ch = text[start];
    }
  }
  return end;
}
var FOLD_FLOW, FOLD_BLOCK, FOLD_QUOTED;
var init_foldFlowLines = __esm({
  "node_modules/yaml/browser/dist/stringify/foldFlowLines.js"() {
    FOLD_FLOW = "flow";
    FOLD_BLOCK = "block";
    FOLD_QUOTED = "quoted";
  }
});

// node_modules/yaml/browser/dist/stringify/stringifyString.js
function lineLengthOverLimit(str, lineWidth, indentLength) {
  if (!lineWidth || lineWidth < 0)
    return false;
  const limit = lineWidth - indentLength;
  const strLen = str.length;
  if (strLen <= limit)
    return false;
  for (let i = 0, start = 0; i < strLen; ++i) {
    if (str[i] === "\n") {
      if (i - start > limit)
        return true;
      start = i + 1;
      if (strLen - start <= limit)
        return false;
    }
  }
  return true;
}
function doubleQuotedString(value, ctx) {
  const json = JSON.stringify(value);
  if (ctx.options.doubleQuotedAsJSON)
    return json;
  const { implicitKey } = ctx;
  const minMultiLineLength = ctx.options.doubleQuotedMinMultiLineLength;
  const indent = ctx.indent || (containsDocumentMarker(value) ? "  " : "");
  let str = "";
  let start = 0;
  for (let i = 0, ch = json[i]; ch; ch = json[++i]) {
    if (ch === " " && json[i + 1] === "\\" && json[i + 2] === "n") {
      str += json.slice(start, i) + "\\ ";
      i += 1;
      start = i;
      ch = "\\";
    }
    if (ch === "\\")
      switch (json[i + 1]) {
        case "u":
          {
            str += json.slice(start, i);
            const code = json.substr(i + 2, 4);
            switch (code) {
              case "0000":
                str += "\\0";
                break;
              case "0007":
                str += "\\a";
                break;
              case "000b":
                str += "\\v";
                break;
              case "001b":
                str += "\\e";
                break;
              case "0085":
                str += "\\N";
                break;
              case "00a0":
                str += "\\_";
                break;
              case "2028":
                str += "\\L";
                break;
              case "2029":
                str += "\\P";
                break;
              default:
                if (code.substr(0, 2) === "00")
                  str += "\\x" + code.substr(2);
                else
                  str += json.substr(i, 6);
            }
            i += 5;
            start = i + 1;
          }
          break;
        case "n":
          if (implicitKey || json[i + 2] === '"' || json.length < minMultiLineLength) {
            i += 1;
          } else {
            str += json.slice(start, i) + "\n\n";
            while (json[i + 2] === "\\" && json[i + 3] === "n" && json[i + 4] !== '"') {
              str += "\n";
              i += 2;
            }
            str += indent;
            if (json[i + 2] === " ")
              str += "\\";
            i += 1;
            start = i + 1;
          }
          break;
        default:
          i += 1;
      }
  }
  str = start ? str + json.slice(start) : json;
  return implicitKey ? str : foldFlowLines(str, indent, FOLD_QUOTED, getFoldOptions(ctx, false));
}
function singleQuotedString(value, ctx) {
  if (ctx.options.singleQuote === false || ctx.implicitKey && value.includes("\n") || /[ \t]\n|\n[ \t]/.test(value))
    return doubleQuotedString(value, ctx);
  const indent = ctx.indent || (containsDocumentMarker(value) ? "  " : "");
  const res = "'" + value.replace(/'/g, "''").replace(/\n+/g, `$&
${indent}`) + "'";
  return ctx.implicitKey ? res : foldFlowLines(res, indent, FOLD_FLOW, getFoldOptions(ctx, false));
}
function quotedString(value, ctx) {
  const { singleQuote } = ctx.options;
  let qs;
  if (singleQuote === false)
    qs = doubleQuotedString;
  else {
    const hasDouble = value.includes('"');
    const hasSingle = value.includes("'");
    if (hasDouble && !hasSingle)
      qs = singleQuotedString;
    else if (hasSingle && !hasDouble)
      qs = doubleQuotedString;
    else
      qs = singleQuote ? singleQuotedString : doubleQuotedString;
  }
  return qs(value, ctx);
}
function blockString({ comment, type, value }, ctx, onComment, onChompKeep) {
  const { blockQuote, commentString, lineWidth } = ctx.options;
  if (!blockQuote || /\n[\t ]+$/.test(value)) {
    return quotedString(value, ctx);
  }
  const indent = ctx.indent || (ctx.forceBlockIndent || containsDocumentMarker(value) ? "  " : "");
  const literal = blockQuote === "literal" ? true : blockQuote === "folded" || type === Scalar.BLOCK_FOLDED ? false : type === Scalar.BLOCK_LITERAL ? true : !lineLengthOverLimit(value, lineWidth, indent.length);
  if (!value)
    return literal ? "|\n" : ">\n";
  let chomp;
  let endStart;
  for (endStart = value.length; endStart > 0; --endStart) {
    const ch = value[endStart - 1];
    if (ch !== "\n" && ch !== "	" && ch !== " ")
      break;
  }
  let end = value.substring(endStart);
  const endNlPos = end.indexOf("\n");
  if (endNlPos === -1) {
    chomp = "-";
  } else if (value === end || endNlPos !== end.length - 1) {
    chomp = "+";
    if (onChompKeep)
      onChompKeep();
  } else {
    chomp = "";
  }
  if (end) {
    value = value.slice(0, -end.length);
    if (end[end.length - 1] === "\n")
      end = end.slice(0, -1);
    end = end.replace(blockEndNewlines, `$&${indent}`);
  }
  let startWithSpace = false;
  let startEnd;
  let startNlPos = -1;
  for (startEnd = 0; startEnd < value.length; ++startEnd) {
    const ch = value[startEnd];
    if (ch === " ")
      startWithSpace = true;
    else if (ch === "\n")
      startNlPos = startEnd;
    else
      break;
  }
  let start = value.substring(0, startNlPos < startEnd ? startNlPos + 1 : startEnd);
  if (start) {
    value = value.substring(start.length);
    start = start.replace(/\n+/g, `$&${indent}`);
  }
  const indentSize = indent ? "2" : "1";
  let header = (startWithSpace ? indentSize : "") + chomp;
  if (comment) {
    header += " " + commentString(comment.replace(/ ?[\r\n]+/g, " "));
    if (onComment)
      onComment();
  }
  if (!literal) {
    const foldedValue = value.replace(/\n+/g, "\n$&").replace(/(?:^|\n)([\t ].*)(?:([\n\t ]*)\n(?![\n\t ]))?/g, "$1$2").replace(/\n+/g, `$&${indent}`);
    let literalFallback = false;
    const foldOptions = getFoldOptions(ctx, true);
    if (blockQuote !== "folded" && type !== Scalar.BLOCK_FOLDED) {
      foldOptions.onOverflow = () => {
        literalFallback = true;
      };
    }
    const body = foldFlowLines(`${start}${foldedValue}${end}`, indent, FOLD_BLOCK, foldOptions);
    if (!literalFallback)
      return `>${header}
${indent}${body}`;
  }
  value = value.replace(/\n+/g, `$&${indent}`);
  return `|${header}
${indent}${start}${value}${end}`;
}
function plainString(item, ctx, onComment, onChompKeep) {
  const { type, value } = item;
  const { actualString, implicitKey, indent, indentStep, inFlow } = ctx;
  if (implicitKey && value.includes("\n") || inFlow && /[[\]{},]/.test(value)) {
    return quotedString(value, ctx);
  }
  if (/^[\n\t ,[\]{}#&*!|>'"%@`]|^[?-]$|^[?-][ \t]|[\n:][ \t]|[ \t]\n|[\n\t ]#|[\n\t :]$/.test(value)) {
    return implicitKey || inFlow || !value.includes("\n") ? quotedString(value, ctx) : blockString(item, ctx, onComment, onChompKeep);
  }
  if (!implicitKey && !inFlow && type !== Scalar.PLAIN && value.includes("\n")) {
    return blockString(item, ctx, onComment, onChompKeep);
  }
  if (containsDocumentMarker(value)) {
    if (indent === "") {
      ctx.forceBlockIndent = true;
      return blockString(item, ctx, onComment, onChompKeep);
    } else if (implicitKey && indent === indentStep) {
      return quotedString(value, ctx);
    }
  }
  const str = value.replace(/\n+/g, `$&
${indent}`);
  if (actualString) {
    const test = (tag2) => tag2.default && tag2.tag !== "tag:yaml.org,2002:str" && tag2.test?.test(str);
    const { compat, tags } = ctx.doc.schema;
    if (tags.some(test) || compat?.some(test))
      return quotedString(value, ctx);
  }
  return implicitKey ? str : foldFlowLines(str, indent, FOLD_FLOW, getFoldOptions(ctx, false));
}
function stringifyString(item, ctx, onComment, onChompKeep) {
  const { implicitKey, inFlow } = ctx;
  const ss = typeof item.value === "string" ? item : Object.assign({}, item, { value: String(item.value) });
  let { type } = item;
  if (type !== Scalar.QUOTE_DOUBLE) {
    if (/[\x00-\x08\x0b-\x1f\x7f-\x9f\u{D800}-\u{DFFF}]/u.test(ss.value))
      type = Scalar.QUOTE_DOUBLE;
  }
  const _stringify = (_type) => {
    switch (_type) {
      case Scalar.BLOCK_FOLDED:
      case Scalar.BLOCK_LITERAL:
        return implicitKey || inFlow ? quotedString(ss.value, ctx) : blockString(ss, ctx, onComment, onChompKeep);
      case Scalar.QUOTE_DOUBLE:
        return doubleQuotedString(ss.value, ctx);
      case Scalar.QUOTE_SINGLE:
        return singleQuotedString(ss.value, ctx);
      case Scalar.PLAIN:
        return plainString(ss, ctx, onComment, onChompKeep);
      default:
        return null;
    }
  };
  let res = _stringify(type);
  if (res === null) {
    const { defaultKeyType, defaultStringType } = ctx.options;
    const t = implicitKey && defaultKeyType || defaultStringType;
    res = _stringify(t);
    if (res === null)
      throw new Error(`Unsupported default string type ${t}`);
  }
  return res;
}
var getFoldOptions, containsDocumentMarker, blockEndNewlines;
var init_stringifyString = __esm({
  "node_modules/yaml/browser/dist/stringify/stringifyString.js"() {
    init_Scalar();
    init_foldFlowLines();
    getFoldOptions = (ctx, isBlock2) => ({
      indentAtStart: isBlock2 ? ctx.indent.length : ctx.indentAtStart,
      lineWidth: ctx.options.lineWidth,
      minContentWidth: ctx.options.minContentWidth
    });
    containsDocumentMarker = (str) => /^(%|---|\.\.\.)/m.test(str);
    try {
      blockEndNewlines = new RegExp("(^|(?<!\n))\n+(?!\n|$)", "g");
    } catch {
      blockEndNewlines = /\n+(?!\n|$)/g;
    }
  }
});

// node_modules/yaml/browser/dist/stringify/stringify.js
function createStringifyContext(doc, options2) {
  const opt = Object.assign({
    blockQuote: true,
    commentString: stringifyComment,
    defaultKeyType: null,
    defaultStringType: "PLAIN",
    directives: null,
    doubleQuotedAsJSON: false,
    doubleQuotedMinMultiLineLength: 40,
    falseStr: "false",
    flowCollectionPadding: true,
    indentSeq: true,
    lineWidth: 80,
    minContentWidth: 20,
    nullStr: "null",
    simpleKeys: false,
    singleQuote: null,
    trailingComma: false,
    trueStr: "true",
    verifyAliasOrder: true
  }, doc.schema.toStringOptions, options2);
  let inFlow;
  switch (opt.collectionStyle) {
    case "block":
      inFlow = false;
      break;
    case "flow":
      inFlow = true;
      break;
    default:
      inFlow = null;
  }
  return {
    anchors: /* @__PURE__ */ new Set(),
    doc,
    flowCollectionPadding: opt.flowCollectionPadding ? " " : "",
    indent: "",
    indentStep: typeof opt.indent === "number" ? " ".repeat(opt.indent) : "  ",
    inFlow,
    options: opt
  };
}
function getTagObject(tags, item) {
  if (item.tag) {
    const match = tags.filter((t) => t.tag === item.tag);
    if (match.length > 0)
      return match.find((t) => t.format === item.format) ?? match[0];
  }
  let tagObj = void 0;
  let obj;
  if (isScalar(item)) {
    obj = item.value;
    let match = tags.filter((t) => t.identify?.(obj));
    if (match.length > 1) {
      const testMatch = match.filter((t) => t.test);
      if (testMatch.length > 0)
        match = testMatch;
    }
    tagObj = match.find((t) => t.format === item.format) ?? match.find((t) => !t.format);
  } else {
    obj = item;
    tagObj = tags.find((t) => t.nodeClass && obj instanceof t.nodeClass);
  }
  if (!tagObj) {
    const name = obj?.constructor?.name ?? (obj === null ? "null" : typeof obj);
    throw new Error(`Tag not resolved for ${name} value`);
  }
  return tagObj;
}
function stringifyProps(node, tagObj, { anchors, doc }) {
  if (!doc.directives)
    return "";
  const props = [];
  const anchor = (isScalar(node) || isCollection(node)) && node.anchor;
  if (anchor && anchorIsValid(anchor)) {
    anchors.add(anchor);
    props.push(`&${anchor}`);
  }
  const tag2 = node.tag ?? (tagObj.default ? null : tagObj.tag);
  if (tag2)
    props.push(doc.directives.tagString(tag2));
  return props.join(" ");
}
function stringify(item, ctx, onComment, onChompKeep) {
  if (isPair(item))
    return item.toString(ctx, onComment, onChompKeep);
  if (isAlias(item)) {
    if (ctx.doc.directives)
      return item.toString(ctx);
    if (ctx.resolvedAliases?.has(item)) {
      throw new TypeError(`Cannot stringify circular structure without alias nodes`);
    } else {
      if (ctx.resolvedAliases)
        ctx.resolvedAliases.add(item);
      else
        ctx.resolvedAliases = /* @__PURE__ */ new Set([item]);
      item = item.resolve(ctx.doc);
    }
  }
  let tagObj = void 0;
  const node = isNode(item) ? item : ctx.doc.createNode(item, { onTagObj: (o) => tagObj = o });
  tagObj ?? (tagObj = getTagObject(ctx.doc.schema.tags, node));
  const props = stringifyProps(node, tagObj, ctx);
  if (props.length > 0)
    ctx.indentAtStart = (ctx.indentAtStart ?? 0) + props.length + 1;
  const str = typeof tagObj.stringify === "function" ? tagObj.stringify(node, ctx, onComment, onChompKeep) : isScalar(node) ? stringifyString(node, ctx, onComment, onChompKeep) : node.toString(ctx, onComment, onChompKeep);
  if (!props)
    return str;
  return isScalar(node) || str[0] === "{" || str[0] === "[" ? `${props} ${str}` : `${props}
${ctx.indent}${str}`;
}
var init_stringify = __esm({
  "node_modules/yaml/browser/dist/stringify/stringify.js"() {
    init_anchors();
    init_identity();
    init_stringifyComment();
    init_stringifyString();
  }
});

// node_modules/yaml/browser/dist/stringify/stringifyPair.js
function stringifyPair({ key, value }, ctx, onComment, onChompKeep) {
  const { allNullValues, doc, indent, indentStep, options: { commentString, indentSeq, simpleKeys } } = ctx;
  let keyComment = isNode(key) && key.comment || null;
  if (simpleKeys) {
    if (keyComment) {
      throw new Error("With simple keys, key nodes cannot have comments");
    }
    if (isCollection(key) || !isNode(key) && typeof key === "object") {
      const msg = "With simple keys, collection cannot be used as a key value";
      throw new Error(msg);
    }
  }
  let explicitKey = !simpleKeys && (!key || keyComment && value == null && !ctx.inFlow || isCollection(key) || (isScalar(key) ? key.type === Scalar.BLOCK_FOLDED || key.type === Scalar.BLOCK_LITERAL : typeof key === "object"));
  ctx = Object.assign({}, ctx, {
    allNullValues: false,
    implicitKey: !explicitKey && (simpleKeys || !allNullValues),
    indent: indent + indentStep
  });
  let keyCommentDone = false;
  let chompKeep = false;
  let str = stringify(key, ctx, () => keyCommentDone = true, () => chompKeep = true);
  if (!explicitKey && !ctx.inFlow && str.length > 1024) {
    if (simpleKeys)
      throw new Error("With simple keys, single line scalar must not span more than 1024 characters");
    explicitKey = true;
  }
  if (ctx.inFlow) {
    if (allNullValues || value == null) {
      if (keyCommentDone && onComment)
        onComment();
      return str === "" ? "?" : explicitKey ? `? ${str}` : str;
    }
  } else if (allNullValues && !simpleKeys || value == null && explicitKey) {
    str = `? ${str}`;
    if (keyComment && !keyCommentDone) {
      str += lineComment(str, ctx.indent, commentString(keyComment));
    } else if (chompKeep && onChompKeep)
      onChompKeep();
    return str;
  }
  if (keyCommentDone)
    keyComment = null;
  if (explicitKey) {
    if (keyComment)
      str += lineComment(str, ctx.indent, commentString(keyComment));
    str = `? ${str}
${indent}:`;
  } else {
    str = `${str}:`;
    if (keyComment)
      str += lineComment(str, ctx.indent, commentString(keyComment));
  }
  let vsb, vcb, valueComment;
  if (isNode(value)) {
    vsb = !!value.spaceBefore;
    vcb = value.commentBefore;
    valueComment = value.comment;
  } else {
    vsb = false;
    vcb = null;
    valueComment = null;
    if (value && typeof value === "object")
      value = doc.createNode(value);
  }
  ctx.implicitKey = false;
  if (!explicitKey && !keyComment && isScalar(value))
    ctx.indentAtStart = str.length + 1;
  chompKeep = false;
  if (!indentSeq && indentStep.length >= 2 && !ctx.inFlow && !explicitKey && isSeq(value) && !value.flow && !value.tag && !value.anchor) {
    ctx.indent = ctx.indent.substring(2);
  }
  let valueCommentDone = false;
  const valueStr = stringify(value, ctx, () => valueCommentDone = true, () => chompKeep = true);
  let ws = " ";
  if (keyComment || vsb || vcb) {
    ws = vsb ? "\n" : "";
    if (vcb) {
      const cs = commentString(vcb);
      ws += `
${indentComment(cs, ctx.indent)}`;
    }
    if (valueStr === "" && !ctx.inFlow) {
      if (ws === "\n" && valueComment)
        ws = "\n\n";
    } else {
      ws += `
${ctx.indent}`;
    }
  } else if (!explicitKey && isCollection(value)) {
    const vs0 = valueStr[0];
    const nl0 = valueStr.indexOf("\n");
    const hasNewline = nl0 !== -1;
    const flow = ctx.inFlow ?? value.flow ?? value.items.length === 0;
    if (hasNewline || !flow) {
      let hasPropsLine = false;
      if (hasNewline && (vs0 === "&" || vs0 === "!")) {
        let sp0 = valueStr.indexOf(" ");
        if (vs0 === "&" && sp0 !== -1 && sp0 < nl0 && valueStr[sp0 + 1] === "!") {
          sp0 = valueStr.indexOf(" ", sp0 + 1);
        }
        if (sp0 === -1 || nl0 < sp0)
          hasPropsLine = true;
      }
      if (!hasPropsLine)
        ws = `
${ctx.indent}`;
    }
  } else if (valueStr === "" || valueStr[0] === "\n") {
    ws = "";
  }
  str += ws + valueStr;
  if (ctx.inFlow) {
    if (valueCommentDone && onComment)
      onComment();
  } else if (valueComment && !valueCommentDone) {
    str += lineComment(str, ctx.indent, commentString(valueComment));
  } else if (chompKeep && onChompKeep) {
    onChompKeep();
  }
  return str;
}
var init_stringifyPair = __esm({
  "node_modules/yaml/browser/dist/stringify/stringifyPair.js"() {
    init_identity();
    init_Scalar();
    init_stringify();
    init_stringifyComment();
  }
});

// node_modules/yaml/browser/dist/log.js
function warn(logLevel, warning) {
  if (logLevel === "debug" || logLevel === "warn") {
    console.warn(warning);
  }
}
var init_log = __esm({
  "node_modules/yaml/browser/dist/log.js"() {
  }
});

// node_modules/yaml/browser/dist/schema/yaml-1.1/merge.js
function addMergeToJSMap(ctx, map2, value) {
  const source = resolveAliasValue(ctx, value);
  if (isSeq(source))
    for (const it of source.items)
      mergeValue(ctx, map2, it);
  else if (Array.isArray(source))
    for (const it of source)
      mergeValue(ctx, map2, it);
  else
    mergeValue(ctx, map2, source);
}
function mergeValue(ctx, map2, value) {
  const source = resolveAliasValue(ctx, value);
  if (!isMap(source))
    throw new Error("Merge sources must be maps or map aliases");
  const srcMap = source.toJSON(null, ctx, Map);
  for (const [key, value2] of srcMap) {
    if (map2 instanceof Map) {
      if (!map2.has(key))
        map2.set(key, value2);
    } else if (map2 instanceof Set) {
      map2.add(key);
    } else if (!Object.prototype.hasOwnProperty.call(map2, key)) {
      Object.defineProperty(map2, key, {
        value: value2,
        writable: true,
        enumerable: true,
        configurable: true
      });
    }
  }
  return map2;
}
function resolveAliasValue(ctx, value) {
  return ctx && isAlias(value) ? value.resolve(ctx.doc, ctx) : value;
}
var MERGE_KEY, merge, isMergeKey;
var init_merge = __esm({
  "node_modules/yaml/browser/dist/schema/yaml-1.1/merge.js"() {
    init_identity();
    init_Scalar();
    MERGE_KEY = "<<";
    merge = {
      identify: (value) => value === MERGE_KEY || typeof value === "symbol" && value.description === MERGE_KEY,
      default: "key",
      tag: "tag:yaml.org,2002:merge",
      test: /^<<$/,
      resolve: () => Object.assign(new Scalar(Symbol(MERGE_KEY)), {
        addToJSMap: addMergeToJSMap
      }),
      stringify: () => MERGE_KEY
    };
    isMergeKey = (ctx, key) => (merge.identify(key) || isScalar(key) && (!key.type || key.type === Scalar.PLAIN) && merge.identify(key.value)) && ctx?.doc.schema.tags.some((tag2) => tag2.tag === merge.tag && tag2.default);
  }
});

// node_modules/yaml/browser/dist/nodes/addPairToJSMap.js
function addPairToJSMap(ctx, map2, { key, value }) {
  if (isNode(key) && key.addToJSMap)
    key.addToJSMap(ctx, map2, value);
  else if (isMergeKey(ctx, key))
    addMergeToJSMap(ctx, map2, value);
  else {
    const jsKey = toJS(key, "", ctx);
    if (map2 instanceof Map) {
      map2.set(jsKey, toJS(value, jsKey, ctx));
    } else if (map2 instanceof Set) {
      map2.add(jsKey);
    } else {
      const stringKey = stringifyKey(key, jsKey, ctx);
      const jsValue = toJS(value, stringKey, ctx);
      if (stringKey in map2)
        Object.defineProperty(map2, stringKey, {
          value: jsValue,
          writable: true,
          enumerable: true,
          configurable: true
        });
      else
        map2[stringKey] = jsValue;
    }
  }
  return map2;
}
function stringifyKey(key, jsKey, ctx) {
  if (jsKey === null)
    return "";
  if (typeof jsKey !== "object")
    return String(jsKey);
  if (isNode(key) && ctx?.doc) {
    const strCtx = createStringifyContext(ctx.doc, {});
    strCtx.anchors = /* @__PURE__ */ new Set();
    for (const node of ctx.anchors.keys())
      strCtx.anchors.add(node.anchor);
    strCtx.inFlow = true;
    strCtx.inStringifyKey = true;
    const strKey = key.toString(strCtx);
    if (!ctx.mapKeyWarned) {
      let jsonStr = JSON.stringify(strKey);
      if (jsonStr.length > 40)
        jsonStr = jsonStr.substring(0, 36) + '..."';
      warn(ctx.doc.options.logLevel, `Keys with collection values will be stringified due to JS Object restrictions: ${jsonStr}. Set mapAsMap: true to use object keys.`);
      ctx.mapKeyWarned = true;
    }
    return strKey;
  }
  return JSON.stringify(jsKey);
}
var init_addPairToJSMap = __esm({
  "node_modules/yaml/browser/dist/nodes/addPairToJSMap.js"() {
    init_log();
    init_merge();
    init_stringify();
    init_identity();
    init_toJS();
  }
});

// node_modules/yaml/browser/dist/nodes/Pair.js
function createPair(key, value, ctx) {
  const k = createNode(key, void 0, ctx);
  const v = createNode(value, void 0, ctx);
  return new Pair(k, v);
}
var Pair;
var init_Pair = __esm({
  "node_modules/yaml/browser/dist/nodes/Pair.js"() {
    init_createNode();
    init_stringifyPair();
    init_addPairToJSMap();
    init_identity();
    Pair = class _Pair {
      constructor(key, value = null) {
        Object.defineProperty(this, NODE_TYPE, { value: PAIR });
        this.key = key;
        this.value = value;
      }
      clone(schema4) {
        let { key, value } = this;
        if (isNode(key))
          key = key.clone(schema4);
        if (isNode(value))
          value = value.clone(schema4);
        return new _Pair(key, value);
      }
      toJSON(_, ctx) {
        const pair = ctx?.mapAsMap ? /* @__PURE__ */ new Map() : {};
        return addPairToJSMap(ctx, pair, this);
      }
      toString(ctx, onComment, onChompKeep) {
        return ctx?.doc ? stringifyPair(this, ctx, onComment, onChompKeep) : JSON.stringify(this);
      }
    };
  }
});

// node_modules/yaml/browser/dist/stringify/stringifyCollection.js
function stringifyCollection(collection, ctx, options2) {
  const flow = ctx.inFlow ?? collection.flow;
  const stringify4 = flow ? stringifyFlowCollection : stringifyBlockCollection;
  return stringify4(collection, ctx, options2);
}
function stringifyBlockCollection({ comment, items }, ctx, { blockItemPrefix, flowChars, itemIndent, onChompKeep, onComment }) {
  const { indent, options: { commentString } } = ctx;
  const itemCtx = Object.assign({}, ctx, { indent: itemIndent, type: null });
  let chompKeep = false;
  const lines = [];
  for (let i = 0; i < items.length; ++i) {
    const item = items[i];
    let comment2 = null;
    if (isNode(item)) {
      if (!chompKeep && item.spaceBefore)
        lines.push("");
      addCommentBefore(ctx, lines, item.commentBefore, chompKeep);
      if (item.comment)
        comment2 = item.comment;
    } else if (isPair(item)) {
      const ik = isNode(item.key) ? item.key : null;
      if (ik) {
        if (!chompKeep && ik.spaceBefore)
          lines.push("");
        addCommentBefore(ctx, lines, ik.commentBefore, chompKeep);
      }
    }
    chompKeep = false;
    let str2 = stringify(item, itemCtx, () => comment2 = null, () => chompKeep = true);
    if (comment2)
      str2 += lineComment(str2, itemIndent, commentString(comment2));
    if (chompKeep && comment2)
      chompKeep = false;
    lines.push(blockItemPrefix + str2);
  }
  let str;
  if (lines.length === 0) {
    str = flowChars.start + flowChars.end;
  } else {
    str = lines[0];
    for (let i = 1; i < lines.length; ++i) {
      const line = lines[i];
      str += line ? `
${indent}${line}` : "\n";
    }
  }
  if (comment) {
    str += "\n" + indentComment(commentString(comment), indent);
    if (onComment)
      onComment();
  } else if (chompKeep && onChompKeep)
    onChompKeep();
  return str;
}
function stringifyFlowCollection({ items }, ctx, { flowChars, itemIndent }) {
  const { indent, indentStep, flowCollectionPadding: fcPadding, options: { commentString } } = ctx;
  itemIndent += indentStep;
  const itemCtx = Object.assign({}, ctx, {
    indent: itemIndent,
    inFlow: true,
    type: null
  });
  let reqNewline = false;
  let linesAtValue = 0;
  const lines = [];
  for (let i = 0; i < items.length; ++i) {
    const item = items[i];
    let comment = null;
    if (isNode(item)) {
      if (item.spaceBefore)
        lines.push("");
      addCommentBefore(ctx, lines, item.commentBefore, false);
      if (item.comment)
        comment = item.comment;
    } else if (isPair(item)) {
      const ik = isNode(item.key) ? item.key : null;
      if (ik) {
        if (ik.spaceBefore)
          lines.push("");
        addCommentBefore(ctx, lines, ik.commentBefore, false);
        if (ik.comment)
          reqNewline = true;
      }
      const iv = isNode(item.value) ? item.value : null;
      if (iv) {
        if (iv.comment)
          comment = iv.comment;
        if (iv.commentBefore)
          reqNewline = true;
      } else if (item.value == null && ik?.comment) {
        comment = ik.comment;
      }
    }
    if (comment)
      reqNewline = true;
    let str = stringify(item, itemCtx, () => comment = null);
    reqNewline || (reqNewline = lines.length > linesAtValue || str.includes("\n"));
    if (i < items.length - 1) {
      str += ",";
    } else if (ctx.options.trailingComma) {
      if (ctx.options.lineWidth > 0) {
        reqNewline || (reqNewline = lines.reduce((sum, line) => sum + line.length + 2, 2) + (str.length + 2) > ctx.options.lineWidth);
      }
      if (reqNewline) {
        str += ",";
      }
    }
    if (comment)
      str += lineComment(str, itemIndent, commentString(comment));
    lines.push(str);
    linesAtValue = lines.length;
  }
  const { start, end } = flowChars;
  if (lines.length === 0) {
    return start + end;
  } else {
    if (!reqNewline) {
      const len = lines.reduce((sum, line) => sum + line.length + 2, 2);
      reqNewline = ctx.options.lineWidth > 0 && len > ctx.options.lineWidth;
    }
    if (reqNewline) {
      let str = start;
      for (const line of lines)
        str += line ? `
${indentStep}${indent}${line}` : "\n";
      return `${str}
${indent}${end}`;
    } else {
      return `${start}${fcPadding}${lines.join(" ")}${fcPadding}${end}`;
    }
  }
}
function addCommentBefore({ indent, options: { commentString } }, lines, comment, chompKeep) {
  if (comment && chompKeep)
    comment = comment.replace(/^\n+/, "");
  if (comment) {
    const ic = indentComment(commentString(comment), indent);
    lines.push(ic.trimStart());
  }
}
var init_stringifyCollection = __esm({
  "node_modules/yaml/browser/dist/stringify/stringifyCollection.js"() {
    init_identity();
    init_stringify();
    init_stringifyComment();
  }
});

// node_modules/yaml/browser/dist/nodes/YAMLMap.js
function findPair(items, key) {
  const k = isScalar(key) ? key.value : key;
  for (const it of items) {
    if (isPair(it)) {
      if (it.key === key || it.key === k)
        return it;
      if (isScalar(it.key) && it.key.value === k)
        return it;
    }
  }
  return void 0;
}
var YAMLMap;
var init_YAMLMap = __esm({
  "node_modules/yaml/browser/dist/nodes/YAMLMap.js"() {
    init_stringifyCollection();
    init_addPairToJSMap();
    init_Collection();
    init_identity();
    init_Pair();
    init_Scalar();
    YAMLMap = class extends Collection {
      static get tagName() {
        return "tag:yaml.org,2002:map";
      }
      constructor(schema4) {
        super(MAP, schema4);
        this.items = [];
      }
      /**
       * A generic collection parsing method that can be extended
       * to other node classes that inherit from YAMLMap
       */
      static from(schema4, obj, ctx) {
        const { keepUndefined, replacer } = ctx;
        const map2 = new this(schema4);
        const add = (key, value) => {
          if (typeof replacer === "function")
            value = replacer.call(obj, key, value);
          else if (Array.isArray(replacer) && !replacer.includes(key))
            return;
          if (value !== void 0 || keepUndefined)
            map2.items.push(createPair(key, value, ctx));
        };
        if (obj instanceof Map) {
          for (const [key, value] of obj)
            add(key, value);
        } else if (obj && typeof obj === "object") {
          for (const key of Object.keys(obj))
            add(key, obj[key]);
        }
        if (typeof schema4.sortMapEntries === "function") {
          map2.items.sort(schema4.sortMapEntries);
        }
        return map2;
      }
      /**
       * Adds a value to the collection.
       *
       * @param overwrite - If not set `true`, using a key that is already in the
       *   collection will throw. Otherwise, overwrites the previous value.
       */
      add(pair, overwrite) {
        let _pair;
        if (isPair(pair))
          _pair = pair;
        else if (!pair || typeof pair !== "object" || !("key" in pair)) {
          _pair = new Pair(pair, pair?.value);
        } else
          _pair = new Pair(pair.key, pair.value);
        const prev = findPair(this.items, _pair.key);
        const sortEntries = this.schema?.sortMapEntries;
        if (prev) {
          if (!overwrite)
            throw new Error(`Key ${_pair.key} already set`);
          if (isScalar(prev.value) && isScalarValue(_pair.value))
            prev.value.value = _pair.value;
          else
            prev.value = _pair.value;
        } else if (sortEntries) {
          const i = this.items.findIndex((item) => sortEntries(_pair, item) < 0);
          if (i === -1)
            this.items.push(_pair);
          else
            this.items.splice(i, 0, _pair);
        } else {
          this.items.push(_pair);
        }
      }
      delete(key) {
        const it = findPair(this.items, key);
        if (!it)
          return false;
        const del = this.items.splice(this.items.indexOf(it), 1);
        return del.length > 0;
      }
      get(key, keepScalar) {
        const it = findPair(this.items, key);
        const node = it?.value;
        return (!keepScalar && isScalar(node) ? node.value : node) ?? void 0;
      }
      has(key) {
        return !!findPair(this.items, key);
      }
      set(key, value) {
        this.add(new Pair(key, value), true);
      }
      /**
       * @param ctx - Conversion context, originally set in Document#toJS()
       * @param {Class} Type - If set, forces the returned collection type
       * @returns Instance of Type, Map, or Object
       */
      toJSON(_, ctx, Type) {
        const map2 = Type ? new Type() : ctx?.mapAsMap ? /* @__PURE__ */ new Map() : {};
        if (ctx?.onCreate)
          ctx.onCreate(map2);
        for (const item of this.items)
          addPairToJSMap(ctx, map2, item);
        return map2;
      }
      toString(ctx, onComment, onChompKeep) {
        if (!ctx)
          return JSON.stringify(this);
        for (const item of this.items) {
          if (!isPair(item))
            throw new Error(`Map items must all be pairs; found ${JSON.stringify(item)} instead`);
        }
        if (!ctx.allNullValues && this.hasAllNullValues(false))
          ctx = Object.assign({}, ctx, { allNullValues: true });
        return stringifyCollection(this, ctx, {
          blockItemPrefix: "",
          flowChars: { start: "{", end: "}" },
          itemIndent: ctx.indent || "",
          onChompKeep,
          onComment
        });
      }
    };
  }
});

// node_modules/yaml/browser/dist/schema/common/map.js
var map;
var init_map = __esm({
  "node_modules/yaml/browser/dist/schema/common/map.js"() {
    init_identity();
    init_YAMLMap();
    map = {
      collection: "map",
      default: true,
      nodeClass: YAMLMap,
      tag: "tag:yaml.org,2002:map",
      resolve(map2, onError) {
        if (!isMap(map2))
          onError("Expected a mapping for this tag");
        return map2;
      },
      createNode: (schema4, obj, ctx) => YAMLMap.from(schema4, obj, ctx)
    };
  }
});

// node_modules/yaml/browser/dist/nodes/YAMLSeq.js
function asItemIndex(key) {
  let idx = isScalar(key) ? key.value : key;
  if (idx && typeof idx === "string")
    idx = Number(idx);
  return typeof idx === "number" && Number.isInteger(idx) && idx >= 0 ? idx : null;
}
var YAMLSeq;
var init_YAMLSeq = __esm({
  "node_modules/yaml/browser/dist/nodes/YAMLSeq.js"() {
    init_createNode();
    init_stringifyCollection();
    init_Collection();
    init_identity();
    init_Scalar();
    init_toJS();
    YAMLSeq = class extends Collection {
      static get tagName() {
        return "tag:yaml.org,2002:seq";
      }
      constructor(schema4) {
        super(SEQ, schema4);
        this.items = [];
      }
      add(value) {
        this.items.push(value);
      }
      /**
       * Removes a value from the collection.
       *
       * `key` must contain a representation of an integer for this to succeed.
       * It may be wrapped in a `Scalar`.
       *
       * @returns `true` if the item was found and removed.
       */
      delete(key) {
        const idx = asItemIndex(key);
        if (typeof idx !== "number")
          return false;
        const del = this.items.splice(idx, 1);
        return del.length > 0;
      }
      get(key, keepScalar) {
        const idx = asItemIndex(key);
        if (typeof idx !== "number")
          return void 0;
        const it = this.items[idx];
        return !keepScalar && isScalar(it) ? it.value : it;
      }
      /**
       * Checks if the collection includes a value with the key `key`.
       *
       * `key` must contain a representation of an integer for this to succeed.
       * It may be wrapped in a `Scalar`.
       */
      has(key) {
        const idx = asItemIndex(key);
        return typeof idx === "number" && idx < this.items.length;
      }
      /**
       * Sets a value in this collection. For `!!set`, `value` needs to be a
       * boolean to add/remove the item from the set.
       *
       * If `key` does not contain a representation of an integer, this will throw.
       * It may be wrapped in a `Scalar`.
       */
      set(key, value) {
        const idx = asItemIndex(key);
        if (typeof idx !== "number")
          throw new Error(`Expected a valid index, not ${key}.`);
        const prev = this.items[idx];
        if (isScalar(prev) && isScalarValue(value))
          prev.value = value;
        else
          this.items[idx] = value;
      }
      toJSON(_, ctx) {
        const seq2 = [];
        if (ctx?.onCreate)
          ctx.onCreate(seq2);
        let i = 0;
        for (const item of this.items)
          seq2.push(toJS(item, String(i++), ctx));
        return seq2;
      }
      toString(ctx, onComment, onChompKeep) {
        if (!ctx)
          return JSON.stringify(this);
        return stringifyCollection(this, ctx, {
          blockItemPrefix: "- ",
          flowChars: { start: "[", end: "]" },
          itemIndent: (ctx.indent || "") + "  ",
          onChompKeep,
          onComment
        });
      }
      static from(schema4, obj, ctx) {
        const { replacer } = ctx;
        const seq2 = new this(schema4);
        if (obj && Symbol.iterator in Object(obj)) {
          let i = 0;
          for (let it of obj) {
            if (typeof replacer === "function") {
              const key = obj instanceof Set ? it : String(i++);
              it = replacer.call(obj, key, it);
            }
            seq2.items.push(createNode(it, void 0, ctx));
          }
        }
        return seq2;
      }
    };
  }
});

// node_modules/yaml/browser/dist/schema/common/seq.js
var seq;
var init_seq = __esm({
  "node_modules/yaml/browser/dist/schema/common/seq.js"() {
    init_identity();
    init_YAMLSeq();
    seq = {
      collection: "seq",
      default: true,
      nodeClass: YAMLSeq,
      tag: "tag:yaml.org,2002:seq",
      resolve(seq2, onError) {
        if (!isSeq(seq2))
          onError("Expected a sequence for this tag");
        return seq2;
      },
      createNode: (schema4, obj, ctx) => YAMLSeq.from(schema4, obj, ctx)
    };
  }
});

// node_modules/yaml/browser/dist/schema/common/string.js
var string;
var init_string = __esm({
  "node_modules/yaml/browser/dist/schema/common/string.js"() {
    init_stringifyString();
    string = {
      identify: (value) => typeof value === "string",
      default: true,
      tag: "tag:yaml.org,2002:str",
      resolve: (str) => str,
      stringify(item, ctx, onComment, onChompKeep) {
        ctx = Object.assign({ actualString: true }, ctx);
        return stringifyString(item, ctx, onComment, onChompKeep);
      }
    };
  }
});

// node_modules/yaml/browser/dist/schema/common/null.js
var nullTag;
var init_null = __esm({
  "node_modules/yaml/browser/dist/schema/common/null.js"() {
    init_Scalar();
    nullTag = {
      identify: (value) => value == null,
      createNode: () => new Scalar(null),
      default: true,
      tag: "tag:yaml.org,2002:null",
      test: /^(?:~|[Nn]ull|NULL)?$/,
      resolve: () => new Scalar(null),
      stringify: ({ source }, ctx) => typeof source === "string" && nullTag.test.test(source) ? source : ctx.options.nullStr
    };
  }
});

// node_modules/yaml/browser/dist/schema/core/bool.js
var boolTag;
var init_bool = __esm({
  "node_modules/yaml/browser/dist/schema/core/bool.js"() {
    init_Scalar();
    boolTag = {
      identify: (value) => typeof value === "boolean",
      default: true,
      tag: "tag:yaml.org,2002:bool",
      test: /^(?:[Tt]rue|TRUE|[Ff]alse|FALSE)$/,
      resolve: (str) => new Scalar(str[0] === "t" || str[0] === "T"),
      stringify({ source, value }, ctx) {
        if (source && boolTag.test.test(source)) {
          const sv = source[0] === "t" || source[0] === "T";
          if (value === sv)
            return source;
        }
        return value ? ctx.options.trueStr : ctx.options.falseStr;
      }
    };
  }
});

// node_modules/yaml/browser/dist/stringify/stringifyNumber.js
function stringifyNumber({ format, minFractionDigits, tag: tag2, value }) {
  if (typeof value === "bigint")
    return String(value);
  const num = typeof value === "number" ? value : Number(value);
  if (!isFinite(num))
    return isNaN(num) ? ".nan" : num < 0 ? "-.inf" : ".inf";
  let n = Object.is(value, -0) ? "-0" : JSON.stringify(value);
  if (!format && minFractionDigits && (!tag2 || tag2 === "tag:yaml.org,2002:float") && /^-?\d/.test(n) && !n.includes("e")) {
    let i = n.indexOf(".");
    if (i < 0) {
      i = n.length;
      n += ".";
    }
    let d = minFractionDigits - (n.length - i - 1);
    while (d-- > 0)
      n += "0";
  }
  return n;
}
var init_stringifyNumber = __esm({
  "node_modules/yaml/browser/dist/stringify/stringifyNumber.js"() {
  }
});

// node_modules/yaml/browser/dist/schema/core/float.js
var floatNaN, floatExp, float;
var init_float = __esm({
  "node_modules/yaml/browser/dist/schema/core/float.js"() {
    init_Scalar();
    init_stringifyNumber();
    floatNaN = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      test: /^(?:[-+]?\.(?:inf|Inf|INF)|\.nan|\.NaN|\.NAN)$/,
      resolve: (str) => str.slice(-3).toLowerCase() === "nan" ? NaN : str[0] === "-" ? Number.NEGATIVE_INFINITY : Number.POSITIVE_INFINITY,
      stringify: stringifyNumber
    };
    floatExp = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      format: "EXP",
      test: /^[-+]?(?:\.[0-9]+|[0-9]+(?:\.[0-9]*)?)[eE][-+]?[0-9]+$/,
      resolve: (str) => parseFloat(str),
      stringify(node) {
        const num = Number(node.value);
        return isFinite(num) ? num.toExponential() : stringifyNumber(node);
      }
    };
    float = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      test: /^[-+]?(?:\.[0-9]+|[0-9]+\.[0-9]*)$/,
      resolve(str) {
        const node = new Scalar(parseFloat(str));
        const dot = str.indexOf(".");
        if (dot !== -1 && str[str.length - 1] === "0")
          node.minFractionDigits = str.length - dot - 1;
        return node;
      },
      stringify: stringifyNumber
    };
  }
});

// node_modules/yaml/browser/dist/schema/core/int.js
function intStringify(node, radix, prefix) {
  const { value } = node;
  if (intIdentify(value) && value >= 0)
    return prefix + value.toString(radix);
  return stringifyNumber(node);
}
var intIdentify, intResolve, intOct, int, intHex;
var init_int = __esm({
  "node_modules/yaml/browser/dist/schema/core/int.js"() {
    init_stringifyNumber();
    intIdentify = (value) => typeof value === "bigint" || Number.isInteger(value);
    intResolve = (str, offset, radix, { intAsBigInt }) => intAsBigInt ? BigInt(str) : parseInt(str.substring(offset), radix);
    intOct = {
      identify: (value) => intIdentify(value) && value >= 0,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "OCT",
      test: /^0o[0-7]+$/,
      resolve: (str, _onError, opt) => intResolve(str, 2, 8, opt),
      stringify: (node) => intStringify(node, 8, "0o")
    };
    int = {
      identify: intIdentify,
      default: true,
      tag: "tag:yaml.org,2002:int",
      test: /^[-+]?[0-9]+$/,
      resolve: (str, _onError, opt) => intResolve(str, 0, 10, opt),
      stringify: stringifyNumber
    };
    intHex = {
      identify: (value) => intIdentify(value) && value >= 0,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "HEX",
      test: /^0x[0-9a-fA-F]+$/,
      resolve: (str, _onError, opt) => intResolve(str, 2, 16, opt),
      stringify: (node) => intStringify(node, 16, "0x")
    };
  }
});

// node_modules/yaml/browser/dist/schema/core/schema.js
var schema;
var init_schema = __esm({
  "node_modules/yaml/browser/dist/schema/core/schema.js"() {
    init_map();
    init_null();
    init_seq();
    init_string();
    init_bool();
    init_float();
    init_int();
    schema = [
      map,
      seq,
      string,
      nullTag,
      boolTag,
      intOct,
      int,
      intHex,
      floatNaN,
      floatExp,
      float
    ];
  }
});

// node_modules/yaml/browser/dist/schema/json/schema.js
function intIdentify2(value) {
  return typeof value === "bigint" || Number.isInteger(value);
}
var stringifyJSON, jsonScalars, jsonError, schema2;
var init_schema2 = __esm({
  "node_modules/yaml/browser/dist/schema/json/schema.js"() {
    init_Scalar();
    init_map();
    init_seq();
    stringifyJSON = ({ value }) => JSON.stringify(value);
    jsonScalars = [
      {
        identify: (value) => typeof value === "string",
        default: true,
        tag: "tag:yaml.org,2002:str",
        resolve: (str) => str,
        stringify: stringifyJSON
      },
      {
        identify: (value) => value == null,
        createNode: () => new Scalar(null),
        default: true,
        tag: "tag:yaml.org,2002:null",
        test: /^null$/,
        resolve: () => null,
        stringify: stringifyJSON
      },
      {
        identify: (value) => typeof value === "boolean",
        default: true,
        tag: "tag:yaml.org,2002:bool",
        test: /^true$|^false$/,
        resolve: (str) => str === "true",
        stringify: stringifyJSON
      },
      {
        identify: intIdentify2,
        default: true,
        tag: "tag:yaml.org,2002:int",
        test: /^-?(?:0|[1-9][0-9]*)$/,
        resolve: (str, _onError, { intAsBigInt }) => intAsBigInt ? BigInt(str) : parseInt(str, 10),
        stringify: ({ value }) => intIdentify2(value) ? value.toString() : JSON.stringify(value)
      },
      {
        identify: (value) => typeof value === "number",
        default: true,
        tag: "tag:yaml.org,2002:float",
        test: /^-?(?:0|[1-9][0-9]*)(?:\.[0-9]*)?(?:[eE][-+]?[0-9]+)?$/,
        resolve: (str) => parseFloat(str),
        stringify: stringifyJSON
      }
    ];
    jsonError = {
      default: true,
      tag: "",
      test: /^/,
      resolve(str, onError) {
        onError(`Unresolved plain scalar ${JSON.stringify(str)}`);
        return str;
      }
    };
    schema2 = [map, seq].concat(jsonScalars, jsonError);
  }
});

// node_modules/yaml/browser/dist/schema/yaml-1.1/binary.js
var binary;
var init_binary = __esm({
  "node_modules/yaml/browser/dist/schema/yaml-1.1/binary.js"() {
    init_Scalar();
    init_stringifyString();
    binary = {
      identify: (value) => value instanceof Uint8Array,
      // Buffer inherits from Uint8Array
      default: false,
      tag: "tag:yaml.org,2002:binary",
      /**
       * Returns a Buffer in node and an Uint8Array in browsers
       *
       * To use the resulting buffer as an image, you'll want to do something like:
       *
       *   const blob = new Blob([buffer], { type: 'image/jpeg' })
       *   document.querySelector('#photo').src = URL.createObjectURL(blob)
       */
      resolve(src, onError) {
        if (typeof atob === "function") {
          const str = atob(src.replace(/[\n\r]/g, ""));
          const buffer = new Uint8Array(str.length);
          for (let i = 0; i < str.length; ++i)
            buffer[i] = str.charCodeAt(i);
          return buffer;
        } else {
          onError("This environment does not support reading binary tags; either Buffer or atob is required");
          return src;
        }
      },
      stringify({ comment, type, value }, ctx, onComment, onChompKeep) {
        if (!value)
          return "";
        const buf = value;
        let str;
        if (typeof btoa === "function") {
          let s = "";
          for (let i = 0; i < buf.length; ++i)
            s += String.fromCharCode(buf[i]);
          str = btoa(s);
        } else {
          throw new Error("This environment does not support writing binary tags; either Buffer or btoa is required");
        }
        type ?? (type = Scalar.BLOCK_LITERAL);
        if (type !== Scalar.QUOTE_DOUBLE) {
          const lineWidth = Math.max(ctx.options.lineWidth - ctx.indent.length, ctx.options.minContentWidth);
          const n = Math.ceil(str.length / lineWidth);
          const lines = new Array(n);
          for (let i = 0, o = 0; i < n; ++i, o += lineWidth) {
            lines[i] = str.substr(o, lineWidth);
          }
          str = lines.join(type === Scalar.BLOCK_LITERAL ? "\n" : " ");
        }
        return stringifyString({ comment, type, value: str }, ctx, onComment, onChompKeep);
      }
    };
  }
});

// node_modules/yaml/browser/dist/schema/yaml-1.1/pairs.js
function resolvePairs(seq2, onError) {
  if (isSeq(seq2)) {
    for (let i = 0; i < seq2.items.length; ++i) {
      let item = seq2.items[i];
      if (isPair(item))
        continue;
      else if (isMap(item)) {
        if (item.items.length > 1)
          onError("Each pair must have its own sequence indicator");
        const pair = item.items[0] || new Pair(new Scalar(null));
        if (item.commentBefore)
          pair.key.commentBefore = pair.key.commentBefore ? `${item.commentBefore}
${pair.key.commentBefore}` : item.commentBefore;
        if (item.comment) {
          const cn = pair.value ?? pair.key;
          cn.comment = cn.comment ? `${item.comment}
${cn.comment}` : item.comment;
        }
        item = pair;
      }
      seq2.items[i] = isPair(item) ? item : new Pair(item);
    }
  } else
    onError("Expected a sequence for this tag");
  return seq2;
}
function createPairs(schema4, iterable, ctx) {
  const { replacer } = ctx;
  const pairs2 = new YAMLSeq(schema4);
  pairs2.tag = "tag:yaml.org,2002:pairs";
  let i = 0;
  if (iterable && Symbol.iterator in Object(iterable))
    for (let it of iterable) {
      if (typeof replacer === "function")
        it = replacer.call(iterable, String(i++), it);
      let key, value;
      if (Array.isArray(it)) {
        if (it.length === 2) {
          key = it[0];
          value = it[1];
        } else
          throw new TypeError(`Expected [key, value] tuple: ${it}`);
      } else if (it && it instanceof Object) {
        const keys = Object.keys(it);
        if (keys.length === 1) {
          key = keys[0];
          value = it[key];
        } else {
          throw new TypeError(`Expected tuple with one key, not ${keys.length} keys`);
        }
      } else {
        key = it;
      }
      pairs2.items.push(createPair(key, value, ctx));
    }
  return pairs2;
}
var pairs;
var init_pairs = __esm({
  "node_modules/yaml/browser/dist/schema/yaml-1.1/pairs.js"() {
    init_identity();
    init_Pair();
    init_Scalar();
    init_YAMLSeq();
    pairs = {
      collection: "seq",
      default: false,
      tag: "tag:yaml.org,2002:pairs",
      resolve: resolvePairs,
      createNode: createPairs
    };
  }
});

// node_modules/yaml/browser/dist/schema/yaml-1.1/omap.js
var YAMLOMap, omap;
var init_omap = __esm({
  "node_modules/yaml/browser/dist/schema/yaml-1.1/omap.js"() {
    init_identity();
    init_toJS();
    init_YAMLMap();
    init_YAMLSeq();
    init_pairs();
    YAMLOMap = class _YAMLOMap extends YAMLSeq {
      constructor() {
        super();
        this.add = YAMLMap.prototype.add.bind(this);
        this.delete = YAMLMap.prototype.delete.bind(this);
        this.get = YAMLMap.prototype.get.bind(this);
        this.has = YAMLMap.prototype.has.bind(this);
        this.set = YAMLMap.prototype.set.bind(this);
        this.tag = _YAMLOMap.tag;
      }
      /**
       * If `ctx` is given, the return type is actually `Map<unknown, unknown>`,
       * but TypeScript won't allow widening the signature of a child method.
       */
      toJSON(_, ctx) {
        if (!ctx)
          return super.toJSON(_);
        const map2 = /* @__PURE__ */ new Map();
        if (ctx?.onCreate)
          ctx.onCreate(map2);
        for (const pair of this.items) {
          let key, value;
          if (isPair(pair)) {
            key = toJS(pair.key, "", ctx);
            value = toJS(pair.value, key, ctx);
          } else {
            key = toJS(pair, "", ctx);
          }
          if (map2.has(key))
            throw new Error("Ordered maps must not include duplicate keys");
          map2.set(key, value);
        }
        return map2;
      }
      static from(schema4, iterable, ctx) {
        const pairs2 = createPairs(schema4, iterable, ctx);
        const omap2 = new this();
        omap2.items = pairs2.items;
        return omap2;
      }
    };
    YAMLOMap.tag = "tag:yaml.org,2002:omap";
    omap = {
      collection: "seq",
      identify: (value) => value instanceof Map,
      nodeClass: YAMLOMap,
      default: false,
      tag: "tag:yaml.org,2002:omap",
      resolve(seq2, onError) {
        const pairs2 = resolvePairs(seq2, onError);
        const seenKeys = [];
        for (const { key } of pairs2.items) {
          if (isScalar(key)) {
            if (seenKeys.includes(key.value)) {
              onError(`Ordered maps must not include duplicate keys: ${key.value}`);
            } else {
              seenKeys.push(key.value);
            }
          }
        }
        return Object.assign(new YAMLOMap(), pairs2);
      },
      createNode: (schema4, iterable, ctx) => YAMLOMap.from(schema4, iterable, ctx)
    };
  }
});

// node_modules/yaml/browser/dist/schema/yaml-1.1/bool.js
function boolStringify({ value, source }, ctx) {
  const boolObj = value ? trueTag : falseTag;
  if (source && boolObj.test.test(source))
    return source;
  return value ? ctx.options.trueStr : ctx.options.falseStr;
}
var trueTag, falseTag;
var init_bool2 = __esm({
  "node_modules/yaml/browser/dist/schema/yaml-1.1/bool.js"() {
    init_Scalar();
    trueTag = {
      identify: (value) => value === true,
      default: true,
      tag: "tag:yaml.org,2002:bool",
      test: /^(?:Y|y|[Yy]es|YES|[Tt]rue|TRUE|[Oo]n|ON)$/,
      resolve: () => new Scalar(true),
      stringify: boolStringify
    };
    falseTag = {
      identify: (value) => value === false,
      default: true,
      tag: "tag:yaml.org,2002:bool",
      test: /^(?:N|n|[Nn]o|NO|[Ff]alse|FALSE|[Oo]ff|OFF)$/,
      resolve: () => new Scalar(false),
      stringify: boolStringify
    };
  }
});

// node_modules/yaml/browser/dist/schema/yaml-1.1/float.js
var floatNaN2, floatExp2, float2;
var init_float2 = __esm({
  "node_modules/yaml/browser/dist/schema/yaml-1.1/float.js"() {
    init_Scalar();
    init_stringifyNumber();
    floatNaN2 = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      test: /^(?:[-+]?\.(?:inf|Inf|INF)|\.nan|\.NaN|\.NAN)$/,
      resolve: (str) => str.slice(-3).toLowerCase() === "nan" ? NaN : str[0] === "-" ? Number.NEGATIVE_INFINITY : Number.POSITIVE_INFINITY,
      stringify: stringifyNumber
    };
    floatExp2 = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      format: "EXP",
      test: /^[-+]?(?:[0-9][0-9_]*)?(?:\.[0-9_]*)?[eE][-+]?[0-9]+$/,
      resolve: (str) => parseFloat(str.replace(/_/g, "")),
      stringify(node) {
        const num = Number(node.value);
        return isFinite(num) ? num.toExponential() : stringifyNumber(node);
      }
    };
    float2 = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      test: /^[-+]?(?:[0-9][0-9_]*)?\.[0-9_]*$/,
      resolve(str) {
        const node = new Scalar(parseFloat(str.replace(/_/g, "")));
        const dot = str.indexOf(".");
        if (dot !== -1) {
          const f = str.substring(dot + 1).replace(/_/g, "");
          if (f[f.length - 1] === "0")
            node.minFractionDigits = f.length;
        }
        return node;
      },
      stringify: stringifyNumber
    };
  }
});

// node_modules/yaml/browser/dist/schema/yaml-1.1/int.js
function intResolve2(str, offset, radix, { intAsBigInt }) {
  const sign = str[0];
  if (sign === "-" || sign === "+")
    offset += 1;
  str = str.substring(offset).replace(/_/g, "");
  if (intAsBigInt) {
    switch (radix) {
      case 2:
        str = `0b${str}`;
        break;
      case 8:
        str = `0o${str}`;
        break;
      case 16:
        str = `0x${str}`;
        break;
    }
    const n2 = BigInt(str);
    return sign === "-" ? BigInt(-1) * n2 : n2;
  }
  const n = parseInt(str, radix);
  return sign === "-" ? -1 * n : n;
}
function intStringify2(node, radix, prefix) {
  const { value } = node;
  if (intIdentify3(value)) {
    const str = value.toString(radix);
    return value < 0 ? "-" + prefix + str.substr(1) : prefix + str;
  }
  return stringifyNumber(node);
}
var intIdentify3, intBin, intOct2, int2, intHex2;
var init_int2 = __esm({
  "node_modules/yaml/browser/dist/schema/yaml-1.1/int.js"() {
    init_stringifyNumber();
    intIdentify3 = (value) => typeof value === "bigint" || Number.isInteger(value);
    intBin = {
      identify: intIdentify3,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "BIN",
      test: /^[-+]?0b[0-1_]+$/,
      resolve: (str, _onError, opt) => intResolve2(str, 2, 2, opt),
      stringify: (node) => intStringify2(node, 2, "0b")
    };
    intOct2 = {
      identify: intIdentify3,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "OCT",
      test: /^[-+]?0[0-7_]+$/,
      resolve: (str, _onError, opt) => intResolve2(str, 1, 8, opt),
      stringify: (node) => intStringify2(node, 8, "0")
    };
    int2 = {
      identify: intIdentify3,
      default: true,
      tag: "tag:yaml.org,2002:int",
      test: /^[-+]?[0-9][0-9_]*$/,
      resolve: (str, _onError, opt) => intResolve2(str, 0, 10, opt),
      stringify: stringifyNumber
    };
    intHex2 = {
      identify: intIdentify3,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "HEX",
      test: /^[-+]?0x[0-9a-fA-F_]+$/,
      resolve: (str, _onError, opt) => intResolve2(str, 2, 16, opt),
      stringify: (node) => intStringify2(node, 16, "0x")
    };
  }
});

// node_modules/yaml/browser/dist/schema/yaml-1.1/set.js
var YAMLSet, set;
var init_set = __esm({
  "node_modules/yaml/browser/dist/schema/yaml-1.1/set.js"() {
    init_identity();
    init_Pair();
    init_YAMLMap();
    YAMLSet = class _YAMLSet extends YAMLMap {
      constructor(schema4) {
        super(schema4);
        this.tag = _YAMLSet.tag;
      }
      add(key) {
        let pair;
        if (isPair(key))
          pair = key;
        else if (key && typeof key === "object" && "key" in key && "value" in key && key.value === null)
          pair = new Pair(key.key, null);
        else
          pair = new Pair(key, null);
        const prev = findPair(this.items, pair.key);
        if (!prev)
          this.items.push(pair);
      }
      /**
       * If `keepPair` is `true`, returns the Pair matching `key`.
       * Otherwise, returns the value of that Pair's key.
       */
      get(key, keepPair) {
        const pair = findPair(this.items, key);
        return !keepPair && isPair(pair) ? isScalar(pair.key) ? pair.key.value : pair.key : pair;
      }
      set(key, value) {
        if (typeof value !== "boolean")
          throw new Error(`Expected boolean value for set(key, value) in a YAML set, not ${typeof value}`);
        const prev = findPair(this.items, key);
        if (prev && !value) {
          this.items.splice(this.items.indexOf(prev), 1);
        } else if (!prev && value) {
          this.items.push(new Pair(key));
        }
      }
      toJSON(_, ctx) {
        return super.toJSON(_, ctx, Set);
      }
      toString(ctx, onComment, onChompKeep) {
        if (!ctx)
          return JSON.stringify(this);
        if (this.hasAllNullValues(true))
          return super.toString(Object.assign({}, ctx, { allNullValues: true }), onComment, onChompKeep);
        else
          throw new Error("Set items must all have null values");
      }
      static from(schema4, iterable, ctx) {
        const { replacer } = ctx;
        const set2 = new this(schema4);
        if (iterable && Symbol.iterator in Object(iterable))
          for (let value of iterable) {
            if (typeof replacer === "function")
              value = replacer.call(iterable, value, value);
            set2.items.push(createPair(value, null, ctx));
          }
        return set2;
      }
    };
    YAMLSet.tag = "tag:yaml.org,2002:set";
    set = {
      collection: "map",
      identify: (value) => value instanceof Set,
      nodeClass: YAMLSet,
      default: false,
      tag: "tag:yaml.org,2002:set",
      createNode: (schema4, iterable, ctx) => YAMLSet.from(schema4, iterable, ctx),
      resolve(map2, onError) {
        if (isMap(map2)) {
          if (map2.hasAllNullValues(true))
            return Object.assign(new YAMLSet(), map2);
          else
            onError("Set items must all have null values");
        } else
          onError("Expected a mapping for this tag");
        return map2;
      }
    };
  }
});

// node_modules/yaml/browser/dist/schema/yaml-1.1/timestamp.js
function parseSexagesimal(str, asBigInt) {
  const sign = str[0];
  const parts = sign === "-" || sign === "+" ? str.substring(1) : str;
  const num = (n) => asBigInt ? BigInt(n) : Number(n);
  const res = parts.replace(/_/g, "").split(":").reduce((res2, p) => res2 * num(60) + num(p), num(0));
  return sign === "-" ? num(-1) * res : res;
}
function stringifySexagesimal(node) {
  let { value } = node;
  let num = (n) => n;
  if (typeof value === "bigint")
    num = (n) => BigInt(n);
  else if (isNaN(value) || !isFinite(value))
    return stringifyNumber(node);
  let sign = "";
  if (value < 0) {
    sign = "-";
    value *= num(-1);
  }
  const _60 = num(60);
  const parts = [value % _60];
  if (value < 60) {
    parts.unshift(0);
  } else {
    value = (value - parts[0]) / _60;
    parts.unshift(value % _60);
    if (value >= 60) {
      value = (value - parts[0]) / _60;
      parts.unshift(value);
    }
  }
  return sign + parts.map((n) => String(n).padStart(2, "0")).join(":").replace(/000000\d*$/, "");
}
var intTime, floatTime, timestamp;
var init_timestamp = __esm({
  "node_modules/yaml/browser/dist/schema/yaml-1.1/timestamp.js"() {
    init_stringifyNumber();
    intTime = {
      identify: (value) => typeof value === "bigint" || Number.isInteger(value),
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "TIME",
      test: /^[-+]?[0-9][0-9_]*(?::[0-5]?[0-9])+$/,
      resolve: (str, _onError, { intAsBigInt }) => parseSexagesimal(str, intAsBigInt),
      stringify: stringifySexagesimal
    };
    floatTime = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      format: "TIME",
      test: /^[-+]?[0-9][0-9_]*(?::[0-5]?[0-9])+\.[0-9_]*$/,
      resolve: (str) => parseSexagesimal(str, false),
      stringify: stringifySexagesimal
    };
    timestamp = {
      identify: (value) => value instanceof Date,
      default: true,
      tag: "tag:yaml.org,2002:timestamp",
      // If the time zone is omitted, the timestamp is assumed to be specified in UTC. The time part
      // may be omitted altogether, resulting in a date format. In such a case, the time part is
      // assumed to be 00:00:00Z (start of day, UTC).
      test: RegExp("^([0-9]{4})-([0-9]{1,2})-([0-9]{1,2})(?:(?:t|T|[ \\t]+)([0-9]{1,2}):([0-9]{1,2}):([0-9]{1,2}(\\.[0-9]+)?)(?:[ \\t]*(Z|[-+][012]?[0-9](?::[0-9]{2})?))?)?$"),
      resolve(str) {
        const match = str.match(timestamp.test);
        if (!match)
          throw new Error("!!timestamp expects a date, starting with yyyy-mm-dd");
        const [, year, month, day, hour, minute, second] = match.map(Number);
        const millisec = match[7] ? Number((match[7] + "00").substr(1, 3)) : 0;
        let date = Date.UTC(year, month - 1, day, hour || 0, minute || 0, second || 0, millisec);
        const tz = match[8];
        if (tz && tz !== "Z") {
          let d = parseSexagesimal(tz, false);
          if (Math.abs(d) < 30)
            d *= 60;
          date -= 6e4 * d;
        }
        return new Date(date);
      },
      stringify: ({ value }) => value?.toISOString().replace(/(T00:00:00)?\.000Z$/, "") ?? ""
    };
  }
});

// node_modules/yaml/browser/dist/schema/yaml-1.1/schema.js
var schema3;
var init_schema3 = __esm({
  "node_modules/yaml/browser/dist/schema/yaml-1.1/schema.js"() {
    init_map();
    init_null();
    init_seq();
    init_string();
    init_binary();
    init_bool2();
    init_float2();
    init_int2();
    init_merge();
    init_omap();
    init_pairs();
    init_set();
    init_timestamp();
    schema3 = [
      map,
      seq,
      string,
      nullTag,
      trueTag,
      falseTag,
      intBin,
      intOct2,
      int2,
      intHex2,
      floatNaN2,
      floatExp2,
      float2,
      binary,
      merge,
      omap,
      pairs,
      set,
      intTime,
      floatTime,
      timestamp
    ];
  }
});

// node_modules/yaml/browser/dist/schema/tags.js
function getTags(customTags, schemaName, addMergeTag) {
  const schemaTags = schemas.get(schemaName);
  if (schemaTags && !customTags) {
    return addMergeTag && !schemaTags.includes(merge) ? schemaTags.concat(merge) : schemaTags.slice();
  }
  let tags = schemaTags;
  if (!tags) {
    if (Array.isArray(customTags))
      tags = [];
    else {
      const keys = Array.from(schemas.keys()).filter((key) => key !== "yaml11").map((key) => JSON.stringify(key)).join(", ");
      throw new Error(`Unknown schema "${schemaName}"; use one of ${keys} or define customTags array`);
    }
  }
  if (Array.isArray(customTags)) {
    for (const tag2 of customTags)
      tags = tags.concat(tag2);
  } else if (typeof customTags === "function") {
    tags = customTags(tags.slice());
  }
  if (addMergeTag)
    tags = tags.concat(merge);
  return tags.reduce((tags2, tag2) => {
    const tagObj = typeof tag2 === "string" ? tagsByName[tag2] : tag2;
    if (!tagObj) {
      const tagName = JSON.stringify(tag2);
      const keys = Object.keys(tagsByName).map((key) => JSON.stringify(key)).join(", ");
      throw new Error(`Unknown custom tag ${tagName}; use one of ${keys}`);
    }
    if (!tags2.includes(tagObj))
      tags2.push(tagObj);
    return tags2;
  }, []);
}
var schemas, tagsByName, coreKnownTags;
var init_tags = __esm({
  "node_modules/yaml/browser/dist/schema/tags.js"() {
    init_map();
    init_null();
    init_seq();
    init_string();
    init_bool();
    init_float();
    init_int();
    init_schema();
    init_schema2();
    init_binary();
    init_merge();
    init_omap();
    init_pairs();
    init_schema3();
    init_set();
    init_timestamp();
    schemas = /* @__PURE__ */ new Map([
      ["core", schema],
      ["failsafe", [map, seq, string]],
      ["json", schema2],
      ["yaml11", schema3],
      ["yaml-1.1", schema3]
    ]);
    tagsByName = {
      binary,
      bool: boolTag,
      float,
      floatExp,
      floatNaN,
      floatTime,
      int,
      intHex,
      intOct,
      intTime,
      map,
      merge,
      null: nullTag,
      omap,
      pairs,
      seq,
      set,
      timestamp
    };
    coreKnownTags = {
      "tag:yaml.org,2002:binary": binary,
      "tag:yaml.org,2002:merge": merge,
      "tag:yaml.org,2002:omap": omap,
      "tag:yaml.org,2002:pairs": pairs,
      "tag:yaml.org,2002:set": set,
      "tag:yaml.org,2002:timestamp": timestamp
    };
  }
});

// node_modules/yaml/browser/dist/schema/Schema.js
var sortMapEntriesByKey, Schema;
var init_Schema = __esm({
  "node_modules/yaml/browser/dist/schema/Schema.js"() {
    init_identity();
    init_map();
    init_seq();
    init_string();
    init_tags();
    sortMapEntriesByKey = (a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
    Schema = class _Schema {
      constructor({ compat, customTags, merge: merge2, resolveKnownTags, schema: schema4, sortMapEntries, toStringDefaults }) {
        this.compat = Array.isArray(compat) ? getTags(compat, "compat") : compat ? getTags(null, compat) : null;
        this.name = typeof schema4 === "string" && schema4 || "core";
        this.knownTags = resolveKnownTags ? coreKnownTags : {};
        this.tags = getTags(customTags, this.name, merge2);
        this.toStringOptions = toStringDefaults ?? null;
        Object.defineProperty(this, MAP, { value: map });
        Object.defineProperty(this, SCALAR, { value: string });
        Object.defineProperty(this, SEQ, { value: seq });
        this.sortMapEntries = typeof sortMapEntries === "function" ? sortMapEntries : sortMapEntries === true ? sortMapEntriesByKey : null;
      }
      clone() {
        const copy = Object.create(_Schema.prototype, Object.getOwnPropertyDescriptors(this));
        copy.tags = this.tags.slice();
        return copy;
      }
    };
  }
});

// node_modules/yaml/browser/dist/stringify/stringifyDocument.js
function stringifyDocument(doc, options2) {
  const lines = [];
  let hasDirectives = options2.directives === true;
  if (options2.directives !== false && doc.directives) {
    const dir = doc.directives.toString(doc);
    if (dir) {
      lines.push(dir);
      hasDirectives = true;
    } else if (doc.directives.docStart)
      hasDirectives = true;
  }
  if (hasDirectives)
    lines.push("---");
  const ctx = createStringifyContext(doc, options2);
  const { commentString } = ctx.options;
  if (doc.commentBefore) {
    if (lines.length !== 1)
      lines.unshift("");
    const cs = commentString(doc.commentBefore);
    lines.unshift(indentComment(cs, ""));
  }
  let chompKeep = false;
  let contentComment = null;
  if (doc.contents) {
    if (isNode(doc.contents)) {
      if (doc.contents.spaceBefore && hasDirectives)
        lines.push("");
      if (doc.contents.commentBefore) {
        const cs = commentString(doc.contents.commentBefore);
        lines.push(indentComment(cs, ""));
      }
      ctx.forceBlockIndent = !!doc.comment;
      contentComment = doc.contents.comment;
    }
    const onChompKeep = contentComment ? void 0 : () => chompKeep = true;
    let body = stringify(doc.contents, ctx, () => contentComment = null, onChompKeep);
    if (contentComment)
      body += lineComment(body, "", commentString(contentComment));
    if ((body[0] === "|" || body[0] === ">") && lines[lines.length - 1] === "---") {
      lines[lines.length - 1] = `--- ${body}`;
    } else
      lines.push(body);
  } else {
    lines.push(stringify(doc.contents, ctx));
  }
  if (doc.directives?.docEnd) {
    if (doc.comment) {
      const cs = commentString(doc.comment);
      if (cs.includes("\n")) {
        lines.push("...");
        lines.push(indentComment(cs, ""));
      } else {
        lines.push(`... ${cs}`);
      }
    } else {
      lines.push("...");
    }
  } else {
    let dc = doc.comment;
    if (dc && chompKeep)
      dc = dc.replace(/^\n+/, "");
    if (dc) {
      if ((!chompKeep || contentComment) && lines[lines.length - 1] !== "")
        lines.push("");
      lines.push(indentComment(commentString(dc), ""));
    }
  }
  return lines.join("\n") + "\n";
}
var init_stringifyDocument = __esm({
  "node_modules/yaml/browser/dist/stringify/stringifyDocument.js"() {
    init_identity();
    init_stringify();
    init_stringifyComment();
  }
});

// node_modules/yaml/browser/dist/doc/Document.js
function assertCollection(contents) {
  if (isCollection(contents))
    return true;
  throw new Error("Expected a YAML collection as document contents");
}
var Document;
var init_Document = __esm({
  "node_modules/yaml/browser/dist/doc/Document.js"() {
    init_Alias();
    init_Collection();
    init_identity();
    init_Pair();
    init_toJS();
    init_Schema();
    init_stringifyDocument();
    init_anchors();
    init_applyReviver();
    init_createNode();
    init_directives();
    Document = class _Document {
      constructor(value, replacer, options2) {
        this.commentBefore = null;
        this.comment = null;
        this.errors = [];
        this.warnings = [];
        Object.defineProperty(this, NODE_TYPE, { value: DOC });
        let _replacer = null;
        if (typeof replacer === "function" || Array.isArray(replacer)) {
          _replacer = replacer;
        } else if (options2 === void 0 && replacer) {
          options2 = replacer;
          replacer = void 0;
        }
        const opt = Object.assign({
          intAsBigInt: false,
          keepSourceTokens: false,
          logLevel: "warn",
          prettyErrors: true,
          strict: true,
          stringKeys: false,
          uniqueKeys: true,
          version: "1.2"
        }, options2);
        this.options = opt;
        let { version } = opt;
        if (options2?._directives) {
          this.directives = options2._directives.atDocument();
          if (this.directives.yaml.explicit)
            version = this.directives.yaml.version;
        } else
          this.directives = new Directives({ version });
        this.setSchema(version, options2);
        this.contents = value === void 0 ? null : this.createNode(value, _replacer, options2);
      }
      /**
       * Create a deep copy of this Document and its contents.
       *
       * Custom Node values that inherit from `Object` still refer to their original instances.
       */
      clone() {
        const copy = Object.create(_Document.prototype, {
          [NODE_TYPE]: { value: DOC }
        });
        copy.commentBefore = this.commentBefore;
        copy.comment = this.comment;
        copy.errors = this.errors.slice();
        copy.warnings = this.warnings.slice();
        copy.options = Object.assign({}, this.options);
        if (this.directives)
          copy.directives = this.directives.clone();
        copy.schema = this.schema.clone();
        copy.contents = isNode(this.contents) ? this.contents.clone(copy.schema) : this.contents;
        if (this.range)
          copy.range = this.range.slice();
        return copy;
      }
      /** Adds a value to the document. */
      add(value) {
        if (assertCollection(this.contents))
          this.contents.add(value);
      }
      /** Adds a value to the document. */
      addIn(path, value) {
        if (assertCollection(this.contents))
          this.contents.addIn(path, value);
      }
      /**
       * Create a new `Alias` node, ensuring that the target `node` has the required anchor.
       *
       * If `node` already has an anchor, `name` is ignored.
       * Otherwise, the `node.anchor` value will be set to `name`,
       * or if an anchor with that name is already present in the document,
       * `name` will be used as a prefix for a new unique anchor.
       * If `name` is undefined, the generated anchor will use 'a' as a prefix.
       */
      createAlias(node, name) {
        if (!node.anchor) {
          const prev = anchorNames(this);
          node.anchor = // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing
          !name || prev.has(name) ? findNewAnchor(name || "a", prev) : name;
        }
        return new Alias(node.anchor);
      }
      createNode(value, replacer, options2) {
        let _replacer = void 0;
        if (typeof replacer === "function") {
          value = replacer.call({ "": value }, "", value);
          _replacer = replacer;
        } else if (Array.isArray(replacer)) {
          const keyToStr = (v) => typeof v === "number" || v instanceof String || v instanceof Number;
          const asStr = replacer.filter(keyToStr).map(String);
          if (asStr.length > 0)
            replacer = replacer.concat(asStr);
          _replacer = replacer;
        } else if (options2 === void 0 && replacer) {
          options2 = replacer;
          replacer = void 0;
        }
        const { aliasDuplicateObjects, anchorPrefix, flow, keepUndefined, onTagObj, tag: tag2 } = options2 ?? {};
        const { onAnchor, setAnchors, sourceObjects } = createNodeAnchors(
          this,
          // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing
          anchorPrefix || "a"
        );
        const ctx = {
          aliasDuplicateObjects: aliasDuplicateObjects ?? true,
          keepUndefined: keepUndefined ?? false,
          onAnchor,
          onTagObj,
          replacer: _replacer,
          schema: this.schema,
          sourceObjects
        };
        const node = createNode(value, tag2, ctx);
        if (flow && isCollection(node))
          node.flow = true;
        setAnchors();
        return node;
      }
      /**
       * Convert a key and a value into a `Pair` using the current schema,
       * recursively wrapping all values as `Scalar` or `Collection` nodes.
       */
      createPair(key, value, options2 = {}) {
        const k = this.createNode(key, null, options2);
        const v = this.createNode(value, null, options2);
        return new Pair(k, v);
      }
      /**
       * Removes a value from the document.
       * @returns `true` if the item was found and removed.
       */
      delete(key) {
        return assertCollection(this.contents) ? this.contents.delete(key) : false;
      }
      /**
       * Removes a value from the document.
       * @returns `true` if the item was found and removed.
       */
      deleteIn(path) {
        if (isEmptyPath(path)) {
          if (this.contents == null)
            return false;
          this.contents = null;
          return true;
        }
        return assertCollection(this.contents) ? this.contents.deleteIn(path) : false;
      }
      /**
       * Returns item at `key`, or `undefined` if not found. By default unwraps
       * scalar values from their surrounding node; to disable set `keepScalar` to
       * `true` (collections are always returned intact).
       */
      get(key, keepScalar) {
        return isCollection(this.contents) ? this.contents.get(key, keepScalar) : void 0;
      }
      /**
       * Returns item at `path`, or `undefined` if not found. By default unwraps
       * scalar values from their surrounding node; to disable set `keepScalar` to
       * `true` (collections are always returned intact).
       */
      getIn(path, keepScalar) {
        if (isEmptyPath(path))
          return !keepScalar && isScalar(this.contents) ? this.contents.value : this.contents;
        return isCollection(this.contents) ? this.contents.getIn(path, keepScalar) : void 0;
      }
      /**
       * Checks if the document includes a value with the key `key`.
       */
      has(key) {
        return isCollection(this.contents) ? this.contents.has(key) : false;
      }
      /**
       * Checks if the document includes a value at `path`.
       */
      hasIn(path) {
        if (isEmptyPath(path))
          return this.contents !== void 0;
        return isCollection(this.contents) ? this.contents.hasIn(path) : false;
      }
      /**
       * Sets a value in this document. For `!!set`, `value` needs to be a
       * boolean to add/remove the item from the set.
       */
      set(key, value) {
        if (this.contents == null) {
          this.contents = collectionFromPath(this.schema, [key], value);
        } else if (assertCollection(this.contents)) {
          this.contents.set(key, value);
        }
      }
      /**
       * Sets a value in this document. For `!!set`, `value` needs to be a
       * boolean to add/remove the item from the set.
       */
      setIn(path, value) {
        if (isEmptyPath(path)) {
          this.contents = value;
        } else if (this.contents == null) {
          this.contents = collectionFromPath(this.schema, Array.from(path), value);
        } else if (assertCollection(this.contents)) {
          this.contents.setIn(path, value);
        }
      }
      /**
       * Change the YAML version and schema used by the document.
       * A `null` version disables support for directives, explicit tags, anchors, and aliases.
       * It also requires the `schema` option to be given as a `Schema` instance value.
       *
       * Overrides all previously set schema options.
       */
      setSchema(version, options2 = {}) {
        if (typeof version === "number")
          version = String(version);
        let opt;
        switch (version) {
          case "1.1":
            if (this.directives)
              this.directives.yaml.version = "1.1";
            else
              this.directives = new Directives({ version: "1.1" });
            opt = { resolveKnownTags: false, schema: "yaml-1.1" };
            break;
          case "1.2":
          case "next":
            if (this.directives)
              this.directives.yaml.version = version;
            else
              this.directives = new Directives({ version });
            opt = { resolveKnownTags: true, schema: "core" };
            break;
          case null:
            if (this.directives)
              delete this.directives;
            opt = null;
            break;
          default: {
            const sv = JSON.stringify(version);
            throw new Error(`Expected '1.1', '1.2' or null as first argument, but found: ${sv}`);
          }
        }
        if (options2.schema instanceof Object)
          this.schema = options2.schema;
        else if (opt)
          this.schema = new Schema(Object.assign(opt, options2));
        else
          throw new Error(`With a null YAML version, the { schema: Schema } option is required`);
      }
      // json & jsonArg are only used from toJSON()
      toJS({ json, jsonArg, mapAsMap, maxAliasCount, onAnchor, reviver } = {}) {
        const ctx = {
          anchors: /* @__PURE__ */ new Map(),
          doc: this,
          keep: !json,
          mapAsMap: mapAsMap === true,
          mapKeyWarned: false,
          maxAliasCount: typeof maxAliasCount === "number" ? maxAliasCount : 100
        };
        const res = toJS(this.contents, jsonArg ?? "", ctx);
        if (typeof onAnchor === "function")
          for (const { count: count3, res: res2 } of ctx.anchors.values())
            onAnchor(res2, count3);
        return typeof reviver === "function" ? applyReviver(reviver, { "": res }, "", res) : res;
      }
      /**
       * A JSON representation of the document `contents`.
       *
       * @param jsonArg Used by `JSON.stringify` to indicate the array index or
       *   property name.
       */
      toJSON(jsonArg, onAnchor) {
        return this.toJS({ json: true, jsonArg, mapAsMap: false, onAnchor });
      }
      /** A YAML representation of the document. */
      toString(options2 = {}) {
        if (this.errors.length > 0)
          throw new Error("Document with errors cannot be stringified");
        if ("indent" in options2 && (!Number.isInteger(options2.indent) || Number(options2.indent) <= 0)) {
          const s = JSON.stringify(options2.indent);
          throw new Error(`"indent" option must be a positive integer, not ${s}`);
        }
        return stringifyDocument(this, options2);
      }
    };
  }
});

// node_modules/yaml/browser/dist/errors.js
var YAMLError, YAMLParseError, YAMLWarning, prettifyError;
var init_errors = __esm({
  "node_modules/yaml/browser/dist/errors.js"() {
    YAMLError = class extends Error {
      constructor(name, pos, code, message) {
        super();
        this.name = name;
        this.code = code;
        this.message = message;
        this.pos = pos;
      }
    };
    YAMLParseError = class extends YAMLError {
      constructor(pos, code, message) {
        super("YAMLParseError", pos, code, message);
      }
    };
    YAMLWarning = class extends YAMLError {
      constructor(pos, code, message) {
        super("YAMLWarning", pos, code, message);
      }
    };
    prettifyError = (src, lc) => (error) => {
      if (error.pos[0] === -1)
        return;
      error.linePos = error.pos.map((pos) => lc.linePos(pos));
      const { line, col } = error.linePos[0];
      error.message += ` at line ${line}, column ${col}`;
      let ci = col - 1;
      let lineStr = src.substring(lc.lineStarts[line - 1], lc.lineStarts[line]).replace(/[\n\r]+$/, "");
      if (ci >= 60 && lineStr.length > 80) {
        const trimStart = Math.min(ci - 39, lineStr.length - 79);
        lineStr = "\u2026" + lineStr.substring(trimStart);
        ci -= trimStart - 1;
      }
      if (lineStr.length > 80)
        lineStr = lineStr.substring(0, 79) + "\u2026";
      if (line > 1 && /^ *$/.test(lineStr.substring(0, ci))) {
        let prev = src.substring(lc.lineStarts[line - 2], lc.lineStarts[line - 1]);
        if (prev.length > 80)
          prev = prev.substring(0, 79) + "\u2026\n";
        lineStr = prev + lineStr;
      }
      if (/[^ ]/.test(lineStr)) {
        let count3 = 1;
        const end = error.linePos[1];
        if (end?.line === line && end.col > col) {
          count3 = Math.max(1, Math.min(end.col - col, 80 - ci));
        }
        const pointer = " ".repeat(ci) + "^".repeat(count3);
        error.message += `:

${lineStr}
${pointer}
`;
      }
    };
  }
});

// node_modules/yaml/browser/dist/compose/resolve-props.js
function resolveProps(tokens, { flow, indicator, next, offset, onError, parentIndent, startOnNewline }) {
  let spaceBefore = false;
  let atNewline = startOnNewline;
  let hasSpace = startOnNewline;
  let comment = "";
  let commentSep = "";
  let hasNewline = false;
  let reqSpace = false;
  let tab = null;
  let anchor = null;
  let tag2 = null;
  let newlineAfterProp = null;
  let comma = null;
  let found = null;
  let start = null;
  for (const token of tokens) {
    if (reqSpace) {
      if (token.type !== "space" && token.type !== "newline" && token.type !== "comma")
        onError(token.offset, "MISSING_CHAR", "Tags and anchors must be separated from the next token by white space");
      reqSpace = false;
    }
    if (tab) {
      if (atNewline && token.type !== "comment" && token.type !== "newline") {
        onError(tab, "TAB_AS_INDENT", "Tabs are not allowed as indentation");
      }
      tab = null;
    }
    switch (token.type) {
      case "space":
        if (!flow && (indicator !== "doc-start" || next?.type !== "flow-collection") && token.source.includes("	")) {
          tab = token;
        }
        hasSpace = true;
        break;
      case "comment": {
        if (!hasSpace)
          onError(token, "MISSING_CHAR", "Comments must be separated from other tokens by white space characters");
        const cb = token.source.substring(1) || " ";
        if (!comment)
          comment = cb;
        else
          comment += commentSep + cb;
        commentSep = "";
        atNewline = false;
        break;
      }
      case "newline":
        if (atNewline) {
          if (comment)
            comment += token.source;
          else if (!found || indicator !== "seq-item-ind")
            spaceBefore = true;
        } else
          commentSep += token.source;
        atNewline = true;
        hasNewline = true;
        if (anchor || tag2)
          newlineAfterProp = token;
        hasSpace = true;
        break;
      case "anchor":
        if (anchor)
          onError(token, "MULTIPLE_ANCHORS", "A node can have at most one anchor");
        if (token.source.endsWith(":"))
          onError(token.offset + token.source.length - 1, "BAD_ALIAS", "Anchor ending in : is ambiguous", true);
        anchor = token;
        start ?? (start = token.offset);
        atNewline = false;
        hasSpace = false;
        reqSpace = true;
        break;
      case "tag": {
        if (tag2)
          onError(token, "MULTIPLE_TAGS", "A node can have at most one tag");
        tag2 = token;
        start ?? (start = token.offset);
        atNewline = false;
        hasSpace = false;
        reqSpace = true;
        break;
      }
      case indicator:
        if (anchor || tag2)
          onError(token, "BAD_PROP_ORDER", `Anchors and tags must be after the ${token.source} indicator`);
        if (found)
          onError(token, "UNEXPECTED_TOKEN", `Unexpected ${token.source} in ${flow ?? "collection"}`);
        found = token;
        atNewline = indicator === "seq-item-ind" || indicator === "explicit-key-ind";
        hasSpace = false;
        break;
      case "comma":
        if (flow) {
          if (comma)
            onError(token, "UNEXPECTED_TOKEN", `Unexpected , in ${flow}`);
          comma = token;
          atNewline = false;
          hasSpace = false;
          break;
        }
      // else fallthrough
      default:
        onError(token, "UNEXPECTED_TOKEN", `Unexpected ${token.type} token`);
        atNewline = false;
        hasSpace = false;
    }
  }
  const last = tokens[tokens.length - 1];
  const end = last ? last.offset + last.source.length : offset;
  if (reqSpace && next && next.type !== "space" && next.type !== "newline" && next.type !== "comma" && (next.type !== "scalar" || next.source !== "")) {
    onError(next.offset, "MISSING_CHAR", "Tags and anchors must be separated from the next token by white space");
  }
  if (tab && (atNewline && tab.indent <= parentIndent || next?.type === "block-map" || next?.type === "block-seq"))
    onError(tab, "TAB_AS_INDENT", "Tabs are not allowed as indentation");
  return {
    comma,
    found,
    spaceBefore,
    comment,
    hasNewline,
    anchor,
    tag: tag2,
    newlineAfterProp,
    end,
    start: start ?? end
  };
}
var init_resolve_props = __esm({
  "node_modules/yaml/browser/dist/compose/resolve-props.js"() {
  }
});

// node_modules/yaml/browser/dist/compose/util-contains-newline.js
function containsNewline(key) {
  if (!key)
    return null;
  switch (key.type) {
    case "alias":
    case "scalar":
    case "double-quoted-scalar":
    case "single-quoted-scalar":
      if (key.source.includes("\n"))
        return true;
      if (key.end) {
        for (const st of key.end)
          if (st.type === "newline")
            return true;
      }
      return false;
    case "flow-collection":
      for (const it of key.items) {
        for (const st of it.start)
          if (st.type === "newline")
            return true;
        if (it.sep) {
          for (const st of it.sep)
            if (st.type === "newline")
              return true;
        }
        if (containsNewline(it.key) || containsNewline(it.value))
          return true;
      }
      return false;
    default:
      return true;
  }
}
var init_util_contains_newline = __esm({
  "node_modules/yaml/browser/dist/compose/util-contains-newline.js"() {
  }
});

// node_modules/yaml/browser/dist/compose/util-flow-indent-check.js
function flowIndentCheck(indent, fc, onError) {
  if (fc?.type === "flow-collection") {
    const end = fc.end[0];
    if (end.indent === indent && (end.source === "]" || end.source === "}") && containsNewline(fc)) {
      const msg = "Flow end indicator should be more indented than parent";
      onError(end, "BAD_INDENT", msg, true);
    }
  }
}
var init_util_flow_indent_check = __esm({
  "node_modules/yaml/browser/dist/compose/util-flow-indent-check.js"() {
    init_util_contains_newline();
  }
});

// node_modules/yaml/browser/dist/compose/util-map-includes.js
function mapIncludes(ctx, items, search) {
  const { uniqueKeys } = ctx.options;
  if (uniqueKeys === false)
    return false;
  const isEqual = typeof uniqueKeys === "function" ? uniqueKeys : (a, b) => a === b || isScalar(a) && isScalar(b) && a.value === b.value;
  return items.some((pair) => isEqual(pair.key, search));
}
var init_util_map_includes = __esm({
  "node_modules/yaml/browser/dist/compose/util-map-includes.js"() {
    init_identity();
  }
});

// node_modules/yaml/browser/dist/compose/resolve-block-map.js
function resolveBlockMap({ composeNode: composeNode2, composeEmptyNode: composeEmptyNode2 }, ctx, bm, onError, tag2) {
  const NodeClass = tag2?.nodeClass ?? YAMLMap;
  const map2 = new NodeClass(ctx.schema);
  if (ctx.atRoot)
    ctx.atRoot = false;
  let offset = bm.offset;
  let commentEnd = null;
  for (const collItem of bm.items) {
    const { start, key, sep, value } = collItem;
    const keyProps = resolveProps(start, {
      indicator: "explicit-key-ind",
      next: key ?? sep?.[0],
      offset,
      onError,
      parentIndent: bm.indent,
      startOnNewline: true
    });
    const implicitKey = !keyProps.found;
    if (implicitKey) {
      if (key) {
        if (key.type === "block-seq")
          onError(offset, "BLOCK_AS_IMPLICIT_KEY", "A block sequence may not be used as an implicit map key");
        else if ("indent" in key && key.indent !== bm.indent)
          onError(offset, "BAD_INDENT", startColMsg);
      }
      if (!keyProps.anchor && !keyProps.tag && !sep) {
        commentEnd = keyProps.end;
        if (keyProps.comment) {
          if (map2.comment)
            map2.comment += "\n" + keyProps.comment;
          else
            map2.comment = keyProps.comment;
        }
        continue;
      }
      if (keyProps.newlineAfterProp || containsNewline(key)) {
        onError(key ?? start[start.length - 1], "MULTILINE_IMPLICIT_KEY", "Implicit keys need to be on a single line");
      }
    } else if (keyProps.found?.indent !== bm.indent) {
      onError(offset, "BAD_INDENT", startColMsg);
    }
    ctx.atKey = true;
    const keyStart = keyProps.end;
    const keyNode = key ? composeNode2(ctx, key, keyProps, onError) : composeEmptyNode2(ctx, keyStart, start, null, keyProps, onError);
    if (ctx.schema.compat)
      flowIndentCheck(bm.indent, key, onError);
    ctx.atKey = false;
    if (mapIncludes(ctx, map2.items, keyNode))
      onError(keyStart, "DUPLICATE_KEY", "Map keys must be unique");
    const valueProps = resolveProps(sep ?? [], {
      indicator: "map-value-ind",
      next: value,
      offset: keyNode.range[2],
      onError,
      parentIndent: bm.indent,
      startOnNewline: !key || key.type === "block-scalar"
    });
    offset = valueProps.end;
    if (valueProps.found) {
      if (implicitKey) {
        if (value?.type === "block-map" && !valueProps.hasNewline)
          onError(offset, "BLOCK_AS_IMPLICIT_KEY", "Nested mappings are not allowed in compact mappings");
        if (ctx.options.strict && keyProps.start < valueProps.found.offset - 1024)
          onError(keyNode.range, "KEY_OVER_1024_CHARS", "The : indicator must be at most 1024 chars after the start of an implicit block mapping key");
      }
      const valueNode = value ? composeNode2(ctx, value, valueProps, onError) : composeEmptyNode2(ctx, offset, sep, null, valueProps, onError);
      if (ctx.schema.compat)
        flowIndentCheck(bm.indent, value, onError);
      offset = valueNode.range[2];
      const pair = new Pair(keyNode, valueNode);
      if (ctx.options.keepSourceTokens)
        pair.srcToken = collItem;
      map2.items.push(pair);
    } else {
      if (implicitKey)
        onError(keyNode.range, "MISSING_CHAR", "Implicit map keys need to be followed by map values");
      if (valueProps.comment) {
        if (keyNode.comment)
          keyNode.comment += "\n" + valueProps.comment;
        else
          keyNode.comment = valueProps.comment;
      }
      const pair = new Pair(keyNode);
      if (ctx.options.keepSourceTokens)
        pair.srcToken = collItem;
      map2.items.push(pair);
    }
  }
  if (commentEnd && commentEnd < offset)
    onError(commentEnd, "IMPOSSIBLE", "Map comment with trailing content");
  map2.range = [bm.offset, offset, commentEnd ?? offset];
  return map2;
}
var startColMsg;
var init_resolve_block_map = __esm({
  "node_modules/yaml/browser/dist/compose/resolve-block-map.js"() {
    init_Pair();
    init_YAMLMap();
    init_resolve_props();
    init_util_contains_newline();
    init_util_flow_indent_check();
    init_util_map_includes();
    startColMsg = "All mapping items must start at the same column";
  }
});

// node_modules/yaml/browser/dist/compose/resolve-block-seq.js
function resolveBlockSeq({ composeNode: composeNode2, composeEmptyNode: composeEmptyNode2 }, ctx, bs, onError, tag2) {
  const NodeClass = tag2?.nodeClass ?? YAMLSeq;
  const seq2 = new NodeClass(ctx.schema);
  if (ctx.atRoot)
    ctx.atRoot = false;
  if (ctx.atKey)
    ctx.atKey = false;
  let offset = bs.offset;
  let commentEnd = null;
  for (const { start, value } of bs.items) {
    const props = resolveProps(start, {
      indicator: "seq-item-ind",
      next: value,
      offset,
      onError,
      parentIndent: bs.indent,
      startOnNewline: true
    });
    if (!props.found) {
      if (props.anchor || props.tag || value) {
        if (value?.type === "block-seq")
          onError(props.end, "BAD_INDENT", "All sequence items must start at the same column");
        else
          onError(offset, "MISSING_CHAR", "Sequence item without - indicator");
      } else {
        commentEnd = props.end;
        if (props.comment)
          seq2.comment = props.comment;
        continue;
      }
    }
    const node = value ? composeNode2(ctx, value, props, onError) : composeEmptyNode2(ctx, props.end, start, null, props, onError);
    if (ctx.schema.compat)
      flowIndentCheck(bs.indent, value, onError);
    offset = node.range[2];
    seq2.items.push(node);
  }
  seq2.range = [bs.offset, offset, commentEnd ?? offset];
  return seq2;
}
var init_resolve_block_seq = __esm({
  "node_modules/yaml/browser/dist/compose/resolve-block-seq.js"() {
    init_YAMLSeq();
    init_resolve_props();
    init_util_flow_indent_check();
  }
});

// node_modules/yaml/browser/dist/compose/resolve-end.js
function resolveEnd(end, offset, reqSpace, onError) {
  let comment = "";
  if (end) {
    let hasSpace = false;
    let sep = "";
    for (const token of end) {
      const { source, type } = token;
      switch (type) {
        case "space":
          hasSpace = true;
          break;
        case "comment": {
          if (reqSpace && !hasSpace)
            onError(token, "MISSING_CHAR", "Comments must be separated from other tokens by white space characters");
          const cb = source.substring(1) || " ";
          if (!comment)
            comment = cb;
          else
            comment += sep + cb;
          sep = "";
          break;
        }
        case "newline":
          if (comment)
            sep += source;
          hasSpace = true;
          break;
        default:
          onError(token, "UNEXPECTED_TOKEN", `Unexpected ${type} at node end`);
      }
      offset += source.length;
    }
  }
  return { comment, offset };
}
var init_resolve_end = __esm({
  "node_modules/yaml/browser/dist/compose/resolve-end.js"() {
  }
});

// node_modules/yaml/browser/dist/compose/resolve-flow-collection.js
function resolveFlowCollection({ composeNode: composeNode2, composeEmptyNode: composeEmptyNode2 }, ctx, fc, onError, tag2) {
  const isMap2 = fc.start.source === "{";
  const fcName = isMap2 ? "flow map" : "flow sequence";
  const NodeClass = tag2?.nodeClass ?? (isMap2 ? YAMLMap : YAMLSeq);
  const coll = new NodeClass(ctx.schema);
  coll.flow = true;
  const atRoot = ctx.atRoot;
  if (atRoot)
    ctx.atRoot = false;
  if (ctx.atKey)
    ctx.atKey = false;
  let offset = fc.offset + fc.start.source.length;
  for (let i = 0; i < fc.items.length; ++i) {
    const collItem = fc.items[i];
    const { start, key, sep, value } = collItem;
    const props = resolveProps(start, {
      flow: fcName,
      indicator: "explicit-key-ind",
      next: key ?? sep?.[0],
      offset,
      onError,
      parentIndent: fc.indent,
      startOnNewline: false
    });
    if (!props.found) {
      if (!props.anchor && !props.tag && !sep && !value) {
        if (i === 0 && props.comma)
          onError(props.comma, "UNEXPECTED_TOKEN", `Unexpected , in ${fcName}`);
        else if (i < fc.items.length - 1)
          onError(props.start, "UNEXPECTED_TOKEN", `Unexpected empty item in ${fcName}`);
        if (props.comment) {
          if (coll.comment)
            coll.comment += "\n" + props.comment;
          else
            coll.comment = props.comment;
        }
        offset = props.end;
        continue;
      }
      if (!isMap2 && ctx.options.strict && containsNewline(key))
        onError(
          key,
          // checked by containsNewline()
          "MULTILINE_IMPLICIT_KEY",
          "Implicit keys of flow sequence pairs need to be on a single line"
        );
    }
    if (i === 0) {
      if (props.comma)
        onError(props.comma, "UNEXPECTED_TOKEN", `Unexpected , in ${fcName}`);
    } else {
      if (!props.comma)
        onError(props.start, "MISSING_CHAR", `Missing , between ${fcName} items`);
      if (props.comment) {
        let prevItemComment = "";
        loop: for (const st of start) {
          switch (st.type) {
            case "comma":
            case "space":
              break;
            case "comment":
              prevItemComment = st.source.substring(1);
              break loop;
            default:
              break loop;
          }
        }
        if (prevItemComment) {
          let prev = coll.items[coll.items.length - 1];
          if (isPair(prev))
            prev = prev.value ?? prev.key;
          if (prev.comment)
            prev.comment += "\n" + prevItemComment;
          else
            prev.comment = prevItemComment;
          props.comment = props.comment.substring(prevItemComment.length + 1);
        }
      }
    }
    if (!isMap2 && !sep && !props.found) {
      const valueNode = value ? composeNode2(ctx, value, props, onError) : composeEmptyNode2(ctx, props.end, sep, null, props, onError);
      coll.items.push(valueNode);
      offset = valueNode.range[2];
      if (isBlock(value))
        onError(valueNode.range, "BLOCK_IN_FLOW", blockMsg);
    } else {
      ctx.atKey = true;
      const keyStart = props.end;
      const keyNode = key ? composeNode2(ctx, key, props, onError) : composeEmptyNode2(ctx, keyStart, start, null, props, onError);
      if (isBlock(key))
        onError(keyNode.range, "BLOCK_IN_FLOW", blockMsg);
      ctx.atKey = false;
      const valueProps = resolveProps(sep ?? [], {
        flow: fcName,
        indicator: "map-value-ind",
        next: value,
        offset: keyNode.range[2],
        onError,
        parentIndent: fc.indent,
        startOnNewline: false
      });
      if (valueProps.found) {
        if (!isMap2 && !props.found && ctx.options.strict) {
          if (sep)
            for (const st of sep) {
              if (st === valueProps.found)
                break;
              if (st.type === "newline") {
                onError(st, "MULTILINE_IMPLICIT_KEY", "Implicit keys of flow sequence pairs need to be on a single line");
                break;
              }
            }
          if (props.start < valueProps.found.offset - 1024)
            onError(valueProps.found, "KEY_OVER_1024_CHARS", "The : indicator must be at most 1024 chars after the start of an implicit flow sequence key");
        }
      } else if (value) {
        if ("source" in value && value.source?.[0] === ":")
          onError(value, "MISSING_CHAR", `Missing space after : in ${fcName}`);
        else
          onError(valueProps.start, "MISSING_CHAR", `Missing , or : between ${fcName} items`);
      }
      const valueNode = value ? composeNode2(ctx, value, valueProps, onError) : valueProps.found ? composeEmptyNode2(ctx, valueProps.end, sep, null, valueProps, onError) : null;
      if (valueNode) {
        if (isBlock(value))
          onError(valueNode.range, "BLOCK_IN_FLOW", blockMsg);
      } else if (valueProps.comment) {
        if (keyNode.comment)
          keyNode.comment += "\n" + valueProps.comment;
        else
          keyNode.comment = valueProps.comment;
      }
      const pair = new Pair(keyNode, valueNode);
      if (ctx.options.keepSourceTokens)
        pair.srcToken = collItem;
      if (isMap2) {
        const map2 = coll;
        if (mapIncludes(ctx, map2.items, keyNode))
          onError(keyStart, "DUPLICATE_KEY", "Map keys must be unique");
        map2.items.push(pair);
      } else {
        const map2 = new YAMLMap(ctx.schema);
        map2.flow = true;
        map2.items.push(pair);
        const endRange = (valueNode ?? keyNode).range;
        map2.range = [keyNode.range[0], endRange[1], endRange[2]];
        coll.items.push(map2);
      }
      offset = valueNode ? valueNode.range[2] : valueProps.end;
    }
  }
  const expectedEnd = isMap2 ? "}" : "]";
  const [ce, ...ee] = fc.end;
  let cePos = offset;
  if (ce?.source === expectedEnd)
    cePos = ce.offset + ce.source.length;
  else {
    const name = fcName[0].toUpperCase() + fcName.substring(1);
    const msg = atRoot ? `${name} must end with a ${expectedEnd}` : `${name} in block collection must be sufficiently indented and end with a ${expectedEnd}`;
    onError(offset, atRoot ? "MISSING_CHAR" : "BAD_INDENT", msg);
    if (ce && ce.source.length !== 1)
      ee.unshift(ce);
  }
  if (ee.length > 0) {
    const end = resolveEnd(ee, cePos, ctx.options.strict, onError);
    if (end.comment) {
      if (coll.comment)
        coll.comment += "\n" + end.comment;
      else
        coll.comment = end.comment;
    }
    coll.range = [fc.offset, cePos, end.offset];
  } else {
    coll.range = [fc.offset, cePos, cePos];
  }
  return coll;
}
var blockMsg, isBlock;
var init_resolve_flow_collection = __esm({
  "node_modules/yaml/browser/dist/compose/resolve-flow-collection.js"() {
    init_identity();
    init_Pair();
    init_YAMLMap();
    init_YAMLSeq();
    init_resolve_end();
    init_resolve_props();
    init_util_contains_newline();
    init_util_map_includes();
    blockMsg = "Block collections are not allowed within flow collections";
    isBlock = (token) => token && (token.type === "block-map" || token.type === "block-seq");
  }
});

// node_modules/yaml/browser/dist/compose/compose-collection.js
function resolveCollection(CN2, ctx, token, onError, tagName, tag2) {
  const coll = token.type === "block-map" ? resolveBlockMap(CN2, ctx, token, onError, tag2) : token.type === "block-seq" ? resolveBlockSeq(CN2, ctx, token, onError, tag2) : resolveFlowCollection(CN2, ctx, token, onError, tag2);
  const Coll = coll.constructor;
  if (tagName === "!" || tagName === Coll.tagName) {
    coll.tag = Coll.tagName;
    return coll;
  }
  if (tagName)
    coll.tag = tagName;
  return coll;
}
function composeCollection(CN2, ctx, token, props, onError) {
  const tagToken = props.tag;
  const tagName = !tagToken ? null : ctx.directives.tagName(tagToken.source, (msg) => onError(tagToken, "TAG_RESOLVE_FAILED", msg));
  if (token.type === "block-seq") {
    const { anchor, newlineAfterProp: nl } = props;
    const lastProp = anchor && tagToken ? anchor.offset > tagToken.offset ? anchor : tagToken : anchor ?? tagToken;
    if (lastProp && (!nl || nl.offset < lastProp.offset)) {
      const message = "Missing newline after block sequence props";
      onError(lastProp, "MISSING_CHAR", message);
    }
  }
  const expType = token.type === "block-map" ? "map" : token.type === "block-seq" ? "seq" : token.start.source === "{" ? "map" : "seq";
  if (!tagToken || !tagName || tagName === "!" || tagName === YAMLMap.tagName && expType === "map" || tagName === YAMLSeq.tagName && expType === "seq") {
    return resolveCollection(CN2, ctx, token, onError, tagName);
  }
  let tag2 = ctx.schema.tags.find((t) => t.tag === tagName && t.collection === expType);
  if (!tag2) {
    const kt = ctx.schema.knownTags[tagName];
    if (kt?.collection === expType) {
      ctx.schema.tags.push(Object.assign({}, kt, { default: false }));
      tag2 = kt;
    } else {
      if (kt) {
        onError(tagToken, "BAD_COLLECTION_TYPE", `${kt.tag} used for ${expType} collection, but expects ${kt.collection ?? "scalar"}`, true);
      } else {
        onError(tagToken, "TAG_RESOLVE_FAILED", `Unresolved tag: ${tagName}`, true);
      }
      return resolveCollection(CN2, ctx, token, onError, tagName);
    }
  }
  const coll = resolveCollection(CN2, ctx, token, onError, tagName, tag2);
  const res = tag2.resolve?.(coll, (msg) => onError(tagToken, "TAG_RESOLVE_FAILED", msg), ctx.options) ?? coll;
  const node = isNode(res) ? res : new Scalar(res);
  node.range = coll.range;
  node.tag = tagName;
  if (tag2?.format)
    node.format = tag2.format;
  return node;
}
var init_compose_collection = __esm({
  "node_modules/yaml/browser/dist/compose/compose-collection.js"() {
    init_identity();
    init_Scalar();
    init_YAMLMap();
    init_YAMLSeq();
    init_resolve_block_map();
    init_resolve_block_seq();
    init_resolve_flow_collection();
  }
});

// node_modules/yaml/browser/dist/compose/resolve-block-scalar.js
function resolveBlockScalar(ctx, scalar3, onError) {
  const start = scalar3.offset;
  const header = parseBlockScalarHeader(scalar3, ctx.options.strict, onError);
  if (!header)
    return { value: "", type: null, comment: "", range: [start, start, start] };
  const type = header.mode === ">" ? Scalar.BLOCK_FOLDED : Scalar.BLOCK_LITERAL;
  const lines = scalar3.source ? splitLines(scalar3.source) : [];
  let chompStart = lines.length;
  for (let i = lines.length - 1; i >= 0; --i) {
    const content = lines[i][1];
    if (content === "" || content === "\r")
      chompStart = i;
    else
      break;
  }
  if (chompStart === 0) {
    const value2 = header.chomp === "+" && lines.length > 0 ? "\n".repeat(Math.max(1, lines.length - 1)) : "";
    let end2 = start + header.length;
    if (scalar3.source)
      end2 += scalar3.source.length;
    return { value: value2, type, comment: header.comment, range: [start, end2, end2] };
  }
  let trimIndent = scalar3.indent + header.indent;
  let offset = scalar3.offset + header.length;
  let contentStart = 0;
  for (let i = 0; i < chompStart; ++i) {
    const [indent, content] = lines[i];
    if (content === "" || content === "\r") {
      if (header.indent === 0 && indent.length > trimIndent)
        trimIndent = indent.length;
    } else {
      if (indent.length < trimIndent) {
        const message = "Block scalars with more-indented leading empty lines must use an explicit indentation indicator";
        onError(offset + indent.length, "MISSING_CHAR", message);
      }
      if (header.indent === 0)
        trimIndent = indent.length;
      contentStart = i;
      if (trimIndent === 0 && !ctx.atRoot) {
        const message = "Block scalar values in collections must be indented";
        onError(offset, "BAD_INDENT", message);
      }
      break;
    }
    offset += indent.length + content.length + 1;
  }
  for (let i = lines.length - 1; i >= chompStart; --i) {
    if (lines[i][0].length > trimIndent)
      chompStart = i + 1;
  }
  let value = "";
  let sep = "";
  let prevMoreIndented = false;
  for (let i = 0; i < contentStart; ++i)
    value += lines[i][0].slice(trimIndent) + "\n";
  for (let i = contentStart; i < chompStart; ++i) {
    let [indent, content] = lines[i];
    offset += indent.length + content.length + 1;
    const crlf = content[content.length - 1] === "\r";
    if (crlf)
      content = content.slice(0, -1);
    if (content && indent.length < trimIndent) {
      const src = header.indent ? "explicit indentation indicator" : "first line";
      const message = `Block scalar lines must not be less indented than their ${src}`;
      onError(offset - content.length - (crlf ? 2 : 1), "BAD_INDENT", message);
      indent = "";
    }
    if (type === Scalar.BLOCK_LITERAL) {
      value += sep + indent.slice(trimIndent) + content;
      sep = "\n";
    } else if (indent.length > trimIndent || content[0] === "	") {
      if (sep === " ")
        sep = "\n";
      else if (!prevMoreIndented && sep === "\n")
        sep = "\n\n";
      value += sep + indent.slice(trimIndent) + content;
      sep = "\n";
      prevMoreIndented = true;
    } else if (content === "") {
      if (sep === "\n")
        value += "\n";
      else
        sep = "\n";
    } else {
      value += sep + content;
      sep = " ";
      prevMoreIndented = false;
    }
  }
  switch (header.chomp) {
    case "-":
      break;
    case "+":
      for (let i = chompStart; i < lines.length; ++i)
        value += "\n" + lines[i][0].slice(trimIndent);
      if (value[value.length - 1] !== "\n")
        value += "\n";
      break;
    default:
      value += "\n";
  }
  const end = start + header.length + scalar3.source.length;
  return { value, type, comment: header.comment, range: [start, end, end] };
}
function parseBlockScalarHeader({ offset, props }, strict, onError) {
  if (props[0].type !== "block-scalar-header") {
    onError(props[0], "IMPOSSIBLE", "Block scalar header not found");
    return null;
  }
  const { source } = props[0];
  const mode = source[0];
  let indent = 0;
  let chomp = "";
  let error = -1;
  for (let i = 1; i < source.length; ++i) {
    const ch = source[i];
    if (!chomp && (ch === "-" || ch === "+"))
      chomp = ch;
    else {
      const n = Number(ch);
      if (!indent && n)
        indent = n;
      else if (error === -1)
        error = offset + i;
    }
  }
  if (error !== -1)
    onError(error, "UNEXPECTED_TOKEN", `Block scalar header includes extra characters: ${source}`);
  let hasSpace = false;
  let comment = "";
  let length = source.length;
  for (let i = 1; i < props.length; ++i) {
    const token = props[i];
    switch (token.type) {
      case "space":
        hasSpace = true;
      // fallthrough
      case "newline":
        length += token.source.length;
        break;
      case "comment":
        if (strict && !hasSpace) {
          const message = "Comments must be separated from other tokens by white space characters";
          onError(token, "MISSING_CHAR", message);
        }
        length += token.source.length;
        comment = token.source.substring(1);
        break;
      case "error":
        onError(token, "UNEXPECTED_TOKEN", token.message);
        length += token.source.length;
        break;
      /* istanbul ignore next should not happen */
      default: {
        const message = `Unexpected token in block scalar header: ${token.type}`;
        onError(token, "UNEXPECTED_TOKEN", message);
        const ts = token.source;
        if (ts && typeof ts === "string")
          length += ts.length;
      }
    }
  }
  return { mode, indent, chomp, comment, length };
}
function splitLines(source) {
  const split = source.split(/\n( *)/);
  const first = split[0];
  const m = first.match(/^( *)/);
  const line0 = m?.[1] ? [m[1], first.slice(m[1].length)] : ["", first];
  const lines = [line0];
  for (let i = 1; i < split.length; i += 2)
    lines.push([split[i], split[i + 1]]);
  return lines;
}
var init_resolve_block_scalar = __esm({
  "node_modules/yaml/browser/dist/compose/resolve-block-scalar.js"() {
    init_Scalar();
  }
});

// node_modules/yaml/browser/dist/compose/resolve-flow-scalar.js
function resolveFlowScalar(scalar3, strict, onError) {
  const { offset, type, source, end } = scalar3;
  let _type;
  let value;
  const _onError = (rel, code, msg) => onError(offset + rel, code, msg);
  switch (type) {
    case "scalar":
      _type = Scalar.PLAIN;
      value = plainValue(source, _onError);
      break;
    case "single-quoted-scalar":
      _type = Scalar.QUOTE_SINGLE;
      value = singleQuotedValue(source, _onError);
      break;
    case "double-quoted-scalar":
      _type = Scalar.QUOTE_DOUBLE;
      value = doubleQuotedValue(source, _onError);
      break;
    /* istanbul ignore next should not happen */
    default:
      onError(scalar3, "UNEXPECTED_TOKEN", `Expected a flow scalar value, but found: ${type}`);
      return {
        value: "",
        type: null,
        comment: "",
        range: [offset, offset + source.length, offset + source.length]
      };
  }
  const valueEnd = offset + source.length;
  const re = resolveEnd(end, valueEnd, strict, onError);
  return {
    value,
    type: _type,
    comment: re.comment,
    range: [offset, valueEnd, re.offset]
  };
}
function plainValue(source, onError) {
  let badChar = "";
  switch (source[0]) {
    /* istanbul ignore next should not happen */
    case "	":
      badChar = "a tab character";
      break;
    case ",":
      badChar = "flow indicator character ,";
      break;
    case "%":
      badChar = "directive indicator character %";
      break;
    case "|":
    case ">": {
      badChar = `block scalar indicator ${source[0]}`;
      break;
    }
    case "@":
    case "`": {
      badChar = `reserved character ${source[0]}`;
      break;
    }
  }
  if (badChar)
    onError(0, "BAD_SCALAR_START", `Plain value cannot start with ${badChar}`);
  return unfoldLines(source);
}
function singleQuotedValue(source, onError) {
  if (source[source.length - 1] !== "'" || source.length === 1)
    onError(source.length, "MISSING_CHAR", "Missing closing 'quote");
  return unfoldLines(source.slice(1, -1)).replace(/''/g, "'");
}
function unfoldLines(source) {
  const line = /(.*?)\r?\n/sy;
  let match = line.exec(source);
  if (!match)
    return source;
  let trimEnd, trimBoth;
  try {
    trimEnd = new RegExp("(?<![ 	])[ 	]+$");
    trimBoth = new RegExp("^[ 	]+|(?<![ 	])[ 	]+$", "g");
  } catch {
    trimEnd = /[ \t]+$/;
    trimBoth = /^[ \t]+|[ \t]+$/g;
  }
  let res = match[1].replace(trimEnd, "");
  let sep = " ";
  let pos = line.lastIndex;
  while (match = line.exec(source)) {
    const lm = match[1].replace(trimBoth, "");
    if (lm === "") {
      if (sep === "\n")
        res += sep;
      else
        sep = "\n";
    } else {
      res += sep + lm;
      sep = " ";
    }
    pos = line.lastIndex;
  }
  const last = /[ \t]*(.*)/sy;
  last.lastIndex = pos;
  match = last.exec(source);
  return res + sep + (match?.[1] ?? "");
}
function doubleQuotedValue(source, onError) {
  let res = "";
  for (let i = 1; i < source.length - 1; ++i) {
    const ch = source[i];
    if (ch === "\r" && source[i + 1] === "\n")
      continue;
    if (ch === "\n") {
      const { fold, offset } = foldNewline(source, i);
      res += fold;
      i = offset;
    } else if (ch === "\\") {
      let next = source[++i];
      const cc = escapeCodes[next];
      if (cc)
        res += cc;
      else if (next === "\n") {
        next = source[i + 1];
        while (next === " " || next === "	")
          next = source[++i + 1];
      } else if (next === "\r" && source[i + 1] === "\n") {
        next = source[++i + 1];
        while (next === " " || next === "	")
          next = source[++i + 1];
      } else if (next === "x" || next === "u" || next === "U") {
        const length = next === "x" ? 2 : next === "u" ? 4 : 8;
        res += parseCharCode(source, i + 1, length, onError);
        i += length;
      } else {
        const raw = source.substr(i - 1, 2);
        onError(i - 1, "BAD_DQ_ESCAPE", `Invalid escape sequence ${raw}`);
        res += raw;
      }
    } else if (ch === " " || ch === "	") {
      const wsStart = i;
      let next = source[i + 1];
      while (next === " " || next === "	")
        next = source[++i + 1];
      if (next !== "\n" && !(next === "\r" && source[i + 2] === "\n"))
        res += i > wsStart ? source.slice(wsStart, i + 1) : ch;
    } else {
      res += ch;
    }
  }
  if (source[source.length - 1] !== '"' || source.length === 1)
    onError(source.length, "MISSING_CHAR", 'Missing closing "quote');
  return res;
}
function foldNewline(source, offset) {
  let fold = "";
  let ch = source[offset + 1];
  while (ch === " " || ch === "	" || ch === "\n" || ch === "\r") {
    if (ch === "\r" && source[offset + 2] !== "\n")
      break;
    if (ch === "\n")
      fold += "\n";
    offset += 1;
    ch = source[offset + 1];
  }
  if (!fold)
    fold = " ";
  return { fold, offset };
}
function parseCharCode(source, offset, length, onError) {
  const cc = source.substr(offset, length);
  const ok = cc.length === length && /^[0-9a-fA-F]+$/.test(cc);
  const code = ok ? parseInt(cc, 16) : NaN;
  try {
    return String.fromCodePoint(code);
  } catch {
    const raw = source.substr(offset - 2, length + 2);
    onError(offset - 2, "BAD_DQ_ESCAPE", `Invalid escape sequence ${raw}`);
    return raw;
  }
}
var escapeCodes;
var init_resolve_flow_scalar = __esm({
  "node_modules/yaml/browser/dist/compose/resolve-flow-scalar.js"() {
    init_Scalar();
    init_resolve_end();
    escapeCodes = {
      "0": "\0",
      // null character
      a: "\x07",
      // bell character
      b: "\b",
      // backspace
      e: "\x1B",
      // escape character
      f: "\f",
      // form feed
      n: "\n",
      // line feed
      r: "\r",
      // carriage return
      t: "	",
      // horizontal tab
      v: "\v",
      // vertical tab
      N: "\x85",
      // Unicode next line
      _: "\xA0",
      // Unicode non-breaking space
      L: "\u2028",
      // Unicode line separator
      P: "\u2029",
      // Unicode paragraph separator
      " ": " ",
      '"': '"',
      "/": "/",
      "\\": "\\",
      "	": "	"
    };
  }
});

// node_modules/yaml/browser/dist/compose/compose-scalar.js
function composeScalar(ctx, token, tagToken, onError) {
  const { value, type, comment, range } = token.type === "block-scalar" ? resolveBlockScalar(ctx, token, onError) : resolveFlowScalar(token, ctx.options.strict, onError);
  const tagName = tagToken ? ctx.directives.tagName(tagToken.source, (msg) => onError(tagToken, "TAG_RESOLVE_FAILED", msg)) : null;
  let tag2;
  if (ctx.options.stringKeys && ctx.atKey) {
    tag2 = ctx.schema[SCALAR];
  } else if (tagName)
    tag2 = findScalarTagByName(ctx.schema, value, tagName, tagToken, onError);
  else if (token.type === "scalar")
    tag2 = findScalarTagByTest(ctx, value, token, onError);
  else
    tag2 = ctx.schema[SCALAR];
  let scalar3;
  try {
    const res = tag2.resolve(value, (msg) => onError(tagToken ?? token, "TAG_RESOLVE_FAILED", msg), ctx.options);
    scalar3 = isScalar(res) ? res : new Scalar(res);
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    onError(tagToken ?? token, "TAG_RESOLVE_FAILED", msg);
    scalar3 = new Scalar(value);
  }
  scalar3.range = range;
  scalar3.source = value;
  if (type)
    scalar3.type = type;
  if (tagName)
    scalar3.tag = tagName;
  if (tag2.format)
    scalar3.format = tag2.format;
  if (comment)
    scalar3.comment = comment;
  return scalar3;
}
function findScalarTagByName(schema4, value, tagName, tagToken, onError) {
  if (tagName === "!")
    return schema4[SCALAR];
  const matchWithTest = [];
  for (const tag2 of schema4.tags) {
    if (!tag2.collection && tag2.tag === tagName) {
      if (tag2.default && tag2.test)
        matchWithTest.push(tag2);
      else
        return tag2;
    }
  }
  for (const tag2 of matchWithTest)
    if (tag2.test?.test(value))
      return tag2;
  const kt = schema4.knownTags[tagName];
  if (kt && !kt.collection) {
    schema4.tags.push(Object.assign({}, kt, { default: false, test: void 0 }));
    return kt;
  }
  onError(tagToken, "TAG_RESOLVE_FAILED", `Unresolved tag: ${tagName}`, tagName !== "tag:yaml.org,2002:str");
  return schema4[SCALAR];
}
function findScalarTagByTest({ atKey, directives, schema: schema4 }, value, token, onError) {
  const tag2 = schema4.tags.find((tag3) => (tag3.default === true || atKey && tag3.default === "key") && tag3.test?.test(value)) || schema4[SCALAR];
  if (schema4.compat) {
    const compat = schema4.compat.find((tag3) => tag3.default && tag3.test?.test(value)) ?? schema4[SCALAR];
    if (tag2.tag !== compat.tag) {
      const ts = directives.tagString(tag2.tag);
      const cs = directives.tagString(compat.tag);
      const msg = `Value may be parsed as either ${ts} or ${cs}`;
      onError(token, "TAG_RESOLVE_FAILED", msg, true);
    }
  }
  return tag2;
}
var init_compose_scalar = __esm({
  "node_modules/yaml/browser/dist/compose/compose-scalar.js"() {
    init_identity();
    init_Scalar();
    init_resolve_block_scalar();
    init_resolve_flow_scalar();
  }
});

// node_modules/yaml/browser/dist/compose/util-empty-scalar-position.js
function emptyScalarPosition(offset, before, pos) {
  if (before) {
    pos ?? (pos = before.length);
    for (let i = pos - 1; i >= 0; --i) {
      let st = before[i];
      switch (st.type) {
        case "space":
        case "comment":
        case "newline":
          offset -= st.source.length;
          continue;
      }
      st = before[++i];
      while (st?.type === "space") {
        offset += st.source.length;
        st = before[++i];
      }
      break;
    }
  }
  return offset;
}
var init_util_empty_scalar_position = __esm({
  "node_modules/yaml/browser/dist/compose/util-empty-scalar-position.js"() {
  }
});

// node_modules/yaml/browser/dist/compose/compose-node.js
function composeNode(ctx, token, props, onError) {
  const atKey = ctx.atKey;
  const { spaceBefore, comment, anchor, tag: tag2 } = props;
  let node;
  let isSrcToken = true;
  switch (token.type) {
    case "alias":
      node = composeAlias(ctx, token, onError);
      if (anchor || tag2)
        onError(token, "ALIAS_PROPS", "An alias node must not specify any properties");
      break;
    case "scalar":
    case "single-quoted-scalar":
    case "double-quoted-scalar":
    case "block-scalar":
      node = composeScalar(ctx, token, tag2, onError);
      if (anchor)
        node.anchor = anchor.source.substring(1);
      break;
    case "block-map":
    case "block-seq":
    case "flow-collection":
      try {
        node = composeCollection(CN, ctx, token, props, onError);
        if (anchor)
          node.anchor = anchor.source.substring(1);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        onError(token, "RESOURCE_EXHAUSTION", message);
      }
      break;
    default: {
      const message = token.type === "error" ? token.message : `Unsupported token (type: ${token.type})`;
      onError(token, "UNEXPECTED_TOKEN", message);
      isSrcToken = false;
    }
  }
  node ?? (node = composeEmptyNode(ctx, token.offset, void 0, null, props, onError));
  if (anchor && node.anchor === "")
    onError(anchor, "BAD_ALIAS", "Anchor cannot be an empty string");
  if (atKey && ctx.options.stringKeys && (!isScalar(node) || typeof node.value !== "string" || node.tag && node.tag !== "tag:yaml.org,2002:str")) {
    const msg = "With stringKeys, all keys must be strings";
    onError(tag2 ?? token, "NON_STRING_KEY", msg);
  }
  if (spaceBefore)
    node.spaceBefore = true;
  if (comment) {
    if (token.type === "scalar" && token.source === "")
      node.comment = comment;
    else
      node.commentBefore = comment;
  }
  if (ctx.options.keepSourceTokens && isSrcToken)
    node.srcToken = token;
  return node;
}
function composeEmptyNode(ctx, offset, before, pos, { spaceBefore, comment, anchor, tag: tag2, end }, onError) {
  const token = {
    type: "scalar",
    offset: emptyScalarPosition(offset, before, pos),
    indent: -1,
    source: ""
  };
  const node = composeScalar(ctx, token, tag2, onError);
  if (anchor) {
    node.anchor = anchor.source.substring(1);
    if (node.anchor === "")
      onError(anchor, "BAD_ALIAS", "Anchor cannot be an empty string");
  }
  if (spaceBefore)
    node.spaceBefore = true;
  if (comment) {
    node.comment = comment;
    node.range[2] = end;
  }
  return node;
}
function composeAlias({ options: options2 }, { offset, source, end }, onError) {
  const alias = new Alias(source.substring(1));
  if (alias.source === "")
    onError(offset, "BAD_ALIAS", "Alias cannot be an empty string");
  if (alias.source.endsWith(":"))
    onError(offset + source.length - 1, "BAD_ALIAS", "Alias ending in : is ambiguous", true);
  const valueEnd = offset + source.length;
  const re = resolveEnd(end, valueEnd, options2.strict, onError);
  alias.range = [offset, valueEnd, re.offset];
  if (re.comment)
    alias.comment = re.comment;
  return alias;
}
var CN;
var init_compose_node = __esm({
  "node_modules/yaml/browser/dist/compose/compose-node.js"() {
    init_Alias();
    init_identity();
    init_compose_collection();
    init_compose_scalar();
    init_resolve_end();
    init_util_empty_scalar_position();
    CN = { composeNode, composeEmptyNode };
  }
});

// node_modules/yaml/browser/dist/compose/compose-doc.js
function composeDoc(options2, directives, { offset, start, value, end }, onError) {
  const opts = Object.assign({ _directives: directives }, options2);
  const doc = new Document(void 0, opts);
  const ctx = {
    atKey: false,
    atRoot: true,
    directives: doc.directives,
    options: doc.options,
    schema: doc.schema
  };
  const props = resolveProps(start, {
    indicator: "doc-start",
    next: value ?? end?.[0],
    offset,
    onError,
    parentIndent: 0,
    startOnNewline: true
  });
  if (props.found) {
    doc.directives.docStart = true;
    if (value && (value.type === "block-map" || value.type === "block-seq") && !props.hasNewline)
      onError(props.end, "MISSING_CHAR", "Block collection cannot start on same line with directives-end marker");
  }
  doc.contents = value ? composeNode(ctx, value, props, onError) : composeEmptyNode(ctx, props.end, start, null, props, onError);
  const contentEnd = doc.contents.range[2];
  const re = resolveEnd(end, contentEnd, false, onError);
  if (re.comment)
    doc.comment = re.comment;
  doc.range = [offset, contentEnd, re.offset];
  return doc;
}
var init_compose_doc = __esm({
  "node_modules/yaml/browser/dist/compose/compose-doc.js"() {
    init_Document();
    init_compose_node();
    init_resolve_end();
    init_resolve_props();
  }
});

// node_modules/yaml/browser/dist/compose/composer.js
function getErrorPos(src) {
  if (typeof src === "number")
    return [src, src + 1];
  if (Array.isArray(src))
    return src.length === 2 ? src : [src[0], src[1]];
  const { offset, source } = src;
  return [offset, offset + (typeof source === "string" ? source.length : 1)];
}
function parsePrelude(prelude) {
  let comment = "";
  let atComment = false;
  let afterEmptyLine = false;
  for (let i = 0; i < prelude.length; ++i) {
    const source = prelude[i];
    switch (source[0]) {
      case "#":
        comment += (comment === "" ? "" : afterEmptyLine ? "\n\n" : "\n") + (source.substring(1) || " ");
        atComment = true;
        afterEmptyLine = false;
        break;
      case "%":
        if (prelude[i + 1]?.[0] !== "#")
          i += 1;
        atComment = false;
        break;
      default:
        if (!atComment)
          afterEmptyLine = true;
        atComment = false;
    }
  }
  return { comment, afterEmptyLine };
}
var Composer;
var init_composer = __esm({
  "node_modules/yaml/browser/dist/compose/composer.js"() {
    init_directives();
    init_Document();
    init_errors();
    init_identity();
    init_compose_doc();
    init_resolve_end();
    Composer = class {
      constructor(options2 = {}) {
        this.doc = null;
        this.atDirectives = false;
        this.prelude = [];
        this.errors = [];
        this.warnings = [];
        this.onError = (source, code, message, warning) => {
          const pos = getErrorPos(source);
          if (warning)
            this.warnings.push(new YAMLWarning(pos, code, message));
          else
            this.errors.push(new YAMLParseError(pos, code, message));
        };
        this.directives = new Directives({ version: options2.version || "1.2" });
        this.options = options2;
      }
      decorate(doc, afterDoc) {
        const { comment, afterEmptyLine } = parsePrelude(this.prelude);
        if (comment) {
          const dc = doc.contents;
          if (afterDoc) {
            doc.comment = doc.comment ? `${doc.comment}
${comment}` : comment;
          } else if (afterEmptyLine || doc.directives.docStart || !dc) {
            doc.commentBefore = comment;
          } else if (isCollection(dc) && !dc.flow && dc.items.length > 0) {
            let it = dc.items[0];
            if (isPair(it))
              it = it.key;
            const cb = it.commentBefore;
            it.commentBefore = cb ? `${comment}
${cb}` : comment;
          } else {
            const cb = dc.commentBefore;
            dc.commentBefore = cb ? `${comment}
${cb}` : comment;
          }
        }
        if (afterDoc) {
          for (let i = 0; i < this.errors.length; ++i)
            doc.errors.push(this.errors[i]);
          for (let i = 0; i < this.warnings.length; ++i)
            doc.warnings.push(this.warnings[i]);
        } else {
          doc.errors = this.errors;
          doc.warnings = this.warnings;
        }
        this.prelude = [];
        this.errors = [];
        this.warnings = [];
      }
      /**
       * Current stream status information.
       *
       * Mostly useful at the end of input for an empty stream.
       */
      streamInfo() {
        return {
          comment: parsePrelude(this.prelude).comment,
          directives: this.directives,
          errors: this.errors,
          warnings: this.warnings
        };
      }
      /**
       * Compose tokens into documents.
       *
       * @param forceDoc - If the stream contains no document, still emit a final document including any comments and directives that would be applied to a subsequent document.
       * @param endOffset - Should be set if `forceDoc` is also set, to set the document range end and to indicate errors correctly.
       */
      *compose(tokens, forceDoc = false, endOffset = -1) {
        for (const token of tokens)
          yield* this.next(token);
        yield* this.end(forceDoc, endOffset);
      }
      /** Advance the composer by one CST token. */
      *next(token) {
        switch (token.type) {
          case "directive":
            this.directives.add(token.source, (offset, message, warning) => {
              const pos = getErrorPos(token);
              pos[0] += offset;
              this.onError(pos, "BAD_DIRECTIVE", message, warning);
            });
            this.prelude.push(token.source);
            this.atDirectives = true;
            break;
          case "document": {
            const doc = composeDoc(this.options, this.directives, token, this.onError);
            if (this.atDirectives && !doc.directives.docStart)
              this.onError(token, "MISSING_CHAR", "Missing directives-end/doc-start indicator line");
            this.decorate(doc, false);
            if (this.doc)
              yield this.doc;
            this.doc = doc;
            this.atDirectives = false;
            break;
          }
          case "byte-order-mark":
          case "space":
            break;
          case "comment":
          case "newline":
            this.prelude.push(token.source);
            break;
          case "error": {
            const msg = token.source ? `${token.message}: ${JSON.stringify(token.source)}` : token.message;
            const error = new YAMLParseError(getErrorPos(token), "UNEXPECTED_TOKEN", msg);
            if (this.atDirectives || !this.doc)
              this.errors.push(error);
            else
              this.doc.errors.push(error);
            break;
          }
          case "doc-end": {
            if (!this.doc) {
              const msg = "Unexpected doc-end without preceding document";
              this.errors.push(new YAMLParseError(getErrorPos(token), "UNEXPECTED_TOKEN", msg));
              break;
            }
            this.doc.directives.docEnd = true;
            const end = resolveEnd(token.end, token.offset + token.source.length, this.doc.options.strict, this.onError);
            this.decorate(this.doc, true);
            if (end.comment) {
              const dc = this.doc.comment;
              this.doc.comment = dc ? `${dc}
${end.comment}` : end.comment;
            }
            this.doc.range[2] = end.offset;
            break;
          }
          default:
            this.errors.push(new YAMLParseError(getErrorPos(token), "UNEXPECTED_TOKEN", `Unsupported token ${token.type}`));
        }
      }
      /**
       * Call at end of input to yield any remaining document.
       *
       * @param forceDoc - If the stream contains no document, still emit a final document including any comments and directives that would be applied to a subsequent document.
       * @param endOffset - Should be set if `forceDoc` is also set, to set the document range end and to indicate errors correctly.
       */
      *end(forceDoc = false, endOffset = -1) {
        if (this.doc) {
          this.decorate(this.doc, true);
          yield this.doc;
          this.doc = null;
        } else if (forceDoc) {
          const opts = Object.assign({ _directives: this.directives }, this.options);
          const doc = new Document(void 0, opts);
          if (this.atDirectives)
            this.onError(endOffset, "MISSING_CHAR", "Missing directives-end indicator line");
          doc.range = [0, endOffset, endOffset];
          this.decorate(doc, false);
          yield doc;
        }
      }
    };
  }
});

// node_modules/yaml/browser/dist/parse/cst-scalar.js
var init_cst_scalar = __esm({
  "node_modules/yaml/browser/dist/parse/cst-scalar.js"() {
    init_resolve_block_scalar();
    init_resolve_flow_scalar();
    init_errors();
    init_stringifyString();
  }
});

// node_modules/yaml/browser/dist/parse/cst-stringify.js
var init_cst_stringify = __esm({
  "node_modules/yaml/browser/dist/parse/cst-stringify.js"() {
  }
});

// node_modules/yaml/browser/dist/parse/cst-visit.js
function visit2(cst, visitor) {
  if ("type" in cst && cst.type === "document")
    cst = { start: cst.start, value: cst.value };
  _visit(Object.freeze([]), cst, visitor);
}
function _visit(path, item, visitor) {
  let ctrl = visitor(item, path);
  if (typeof ctrl === "symbol")
    return ctrl;
  for (const field of ["key", "value"]) {
    const token = item[field];
    if (token && "items" in token) {
      for (let i = 0; i < token.items.length; ++i) {
        const ci = _visit(Object.freeze(path.concat([[field, i]])), token.items[i], visitor);
        if (typeof ci === "number")
          i = ci - 1;
        else if (ci === BREAK2)
          return BREAK2;
        else if (ci === REMOVE2) {
          token.items.splice(i, 1);
          i -= 1;
        }
      }
      if (typeof ctrl === "function" && field === "key")
        ctrl = ctrl(item, path);
    }
  }
  return typeof ctrl === "function" ? ctrl(item, path) : ctrl;
}
var BREAK2, SKIP2, REMOVE2;
var init_cst_visit = __esm({
  "node_modules/yaml/browser/dist/parse/cst-visit.js"() {
    BREAK2 = Symbol("break visit");
    SKIP2 = Symbol("skip children");
    REMOVE2 = Symbol("remove item");
    visit2.BREAK = BREAK2;
    visit2.SKIP = SKIP2;
    visit2.REMOVE = REMOVE2;
    visit2.itemAtPath = (cst, path) => {
      let item = cst;
      for (const [field, index] of path) {
        const tok = item?.[field];
        if (tok && "items" in tok) {
          item = tok.items[index];
        } else
          return void 0;
      }
      return item;
    };
    visit2.parentCollection = (cst, path) => {
      const parent = visit2.itemAtPath(cst, path.slice(0, -1));
      const field = path[path.length - 1][0];
      const coll = parent?.[field];
      if (coll && "items" in coll)
        return coll;
      throw new Error("Parent collection not found");
    };
  }
});

// node_modules/yaml/browser/dist/parse/cst.js
function tokenType(source) {
  switch (source) {
    case BOM:
      return "byte-order-mark";
    case DOCUMENT:
      return "doc-mode";
    case FLOW_END:
      return "flow-error-end";
    case SCALAR2:
      return "scalar";
    case "---":
      return "doc-start";
    case "...":
      return "doc-end";
    case "":
    case "\n":
    case "\r\n":
      return "newline";
    case "-":
      return "seq-item-ind";
    case "?":
      return "explicit-key-ind";
    case ":":
      return "map-value-ind";
    case "{":
      return "flow-map-start";
    case "}":
      return "flow-map-end";
    case "[":
      return "flow-seq-start";
    case "]":
      return "flow-seq-end";
    case ",":
      return "comma";
  }
  switch (source[0]) {
    case " ":
    case "	":
      return "space";
    case "#":
      return "comment";
    case "%":
      return "directive-line";
    case "*":
      return "alias";
    case "&":
      return "anchor";
    case "!":
      return "tag";
    case "'":
      return "single-quoted-scalar";
    case '"':
      return "double-quoted-scalar";
    case "|":
    case ">":
      return "block-scalar-header";
  }
  return null;
}
var BOM, DOCUMENT, FLOW_END, SCALAR2;
var init_cst = __esm({
  "node_modules/yaml/browser/dist/parse/cst.js"() {
    init_cst_scalar();
    init_cst_stringify();
    init_cst_visit();
    BOM = "\uFEFF";
    DOCUMENT = "";
    FLOW_END = "";
    SCALAR2 = "";
  }
});

// node_modules/yaml/browser/dist/parse/lexer.js
function isEmpty(ch) {
  switch (ch) {
    case void 0:
    case " ":
    case "\n":
    case "\r":
    case "	":
      return true;
    default:
      return false;
  }
}
var hexDigits, tagChars, flowIndicatorChars, invalidAnchorChars, isNotAnchorChar, Lexer;
var init_lexer = __esm({
  "node_modules/yaml/browser/dist/parse/lexer.js"() {
    init_cst();
    hexDigits = new Set("0123456789ABCDEFabcdef");
    tagChars = new Set("0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-#;/?:@&=+$_.!~*'()");
    flowIndicatorChars = new Set(",[]{}");
    invalidAnchorChars = new Set(" ,[]{}\n\r	");
    isNotAnchorChar = (ch) => !ch || invalidAnchorChars.has(ch);
    Lexer = class {
      constructor() {
        this.atEnd = false;
        this.blockScalarIndent = -1;
        this.blockScalarKeep = false;
        this.buffer = "";
        this.flowKey = false;
        this.flowLevel = 0;
        this.indentNext = 0;
        this.indentValue = 0;
        this.lineEndPos = null;
        this.next = null;
        this.pos = 0;
      }
      /**
       * Generate YAML tokens from the `source` string. If `incomplete`,
       * a part of the last line may be left as a buffer for the next call.
       *
       * @returns A generator of lexical tokens
       */
      *lex(source, incomplete = false) {
        if (source) {
          if (typeof source !== "string")
            throw TypeError("source is not a string");
          this.buffer = this.buffer ? this.buffer + source : source;
          this.lineEndPos = null;
        }
        this.atEnd = !incomplete;
        let next = this.next ?? "stream";
        while (next && (incomplete || this.hasChars(1)))
          next = yield* this.parseNext(next);
      }
      atLineEnd() {
        let i = this.pos;
        let ch = this.buffer[i];
        while (ch === " " || ch === "	")
          ch = this.buffer[++i];
        if (!ch || ch === "#" || ch === "\n")
          return true;
        if (ch === "\r")
          return this.buffer[i + 1] === "\n";
        return false;
      }
      charAt(n) {
        return this.buffer[this.pos + n];
      }
      continueScalar(offset) {
        let ch = this.buffer[offset];
        if (this.indentNext > 0) {
          let indent = 0;
          while (ch === " ")
            ch = this.buffer[++indent + offset];
          if (ch === "\r") {
            const next = this.buffer[indent + offset + 1];
            if (next === "\n" || !next && !this.atEnd)
              return offset + indent + 1;
          }
          return ch === "\n" || indent >= this.indentNext || !ch && !this.atEnd ? offset + indent : -1;
        }
        if (ch === "-" || ch === ".") {
          const dt = this.buffer.substr(offset, 3);
          if ((dt === "---" || dt === "...") && isEmpty(this.buffer[offset + 3]))
            return -1;
        }
        return offset;
      }
      getLine() {
        let end = this.lineEndPos;
        if (typeof end !== "number" || end !== -1 && end < this.pos) {
          end = this.buffer.indexOf("\n", this.pos);
          this.lineEndPos = end;
        }
        if (end === -1)
          return this.atEnd ? this.buffer.substring(this.pos) : null;
        if (this.buffer[end - 1] === "\r")
          end -= 1;
        return this.buffer.substring(this.pos, end);
      }
      hasChars(n) {
        return this.pos + n <= this.buffer.length;
      }
      setNext(state) {
        this.buffer = this.buffer.substring(this.pos);
        this.pos = 0;
        this.lineEndPos = null;
        this.next = state;
        return null;
      }
      peek(n) {
        return this.buffer.substr(this.pos, n);
      }
      *parseNext(next) {
        switch (next) {
          case "stream":
            return yield* this.parseStream();
          case "line-start":
            return yield* this.parseLineStart();
          case "block-start":
            return yield* this.parseBlockStart();
          case "doc":
            return yield* this.parseDocument();
          case "flow":
            return yield* this.parseFlowCollection();
          case "quoted-scalar":
            return yield* this.parseQuotedScalar();
          case "block-scalar":
            return yield* this.parseBlockScalar();
          case "plain-scalar":
            return yield* this.parsePlainScalar();
        }
      }
      *parseStream() {
        let line = this.getLine();
        if (line === null)
          return this.setNext("stream");
        if (line[0] === BOM) {
          yield* this.pushCount(1);
          line = line.substring(1);
        }
        if (line[0] === "%") {
          let dirEnd = line.length;
          let cs = line.indexOf("#");
          while (cs !== -1) {
            const ch = line[cs - 1];
            if (ch === " " || ch === "	") {
              dirEnd = cs - 1;
              break;
            } else {
              cs = line.indexOf("#", cs + 1);
            }
          }
          while (true) {
            const ch = line[dirEnd - 1];
            if (ch === " " || ch === "	")
              dirEnd -= 1;
            else
              break;
          }
          const n = (yield* this.pushCount(dirEnd)) + (yield* this.pushSpaces(true));
          yield* this.pushCount(line.length - n);
          this.pushNewline();
          return "stream";
        }
        if (this.atLineEnd()) {
          const sp = yield* this.pushSpaces(true);
          yield* this.pushCount(line.length - sp);
          yield* this.pushNewline();
          return "stream";
        }
        yield DOCUMENT;
        return yield* this.parseLineStart();
      }
      *parseLineStart() {
        const ch = this.charAt(0);
        if (!ch && !this.atEnd)
          return this.setNext("line-start");
        if (ch === "-" || ch === ".") {
          if (!this.atEnd && !this.hasChars(4))
            return this.setNext("line-start");
          const s = this.peek(3);
          if ((s === "---" || s === "...") && isEmpty(this.charAt(3))) {
            yield* this.pushCount(3);
            this.indentValue = 0;
            this.indentNext = 0;
            return s === "---" ? "doc" : "stream";
          }
        }
        this.indentValue = yield* this.pushSpaces(false);
        if (this.indentNext > this.indentValue && !isEmpty(this.charAt(1)))
          this.indentNext = this.indentValue;
        return yield* this.parseBlockStart();
      }
      *parseBlockStart() {
        const [ch0, ch1] = this.peek(2);
        if (!ch1 && !this.atEnd)
          return this.setNext("block-start");
        if ((ch0 === "-" || ch0 === "?" || ch0 === ":") && isEmpty(ch1)) {
          const n = (yield* this.pushCount(1)) + (yield* this.pushSpaces(true));
          this.indentNext = this.indentValue + 1;
          this.indentValue += n;
          return "block-start";
        }
        return "doc";
      }
      *parseDocument() {
        yield* this.pushSpaces(true);
        const line = this.getLine();
        if (line === null)
          return this.setNext("doc");
        let n = yield* this.pushIndicators();
        switch (line[n]) {
          case "#":
            yield* this.pushCount(line.length - n);
          // fallthrough
          case void 0:
            yield* this.pushNewline();
            return yield* this.parseLineStart();
          case "{":
          case "[":
            yield* this.pushCount(1);
            this.flowKey = false;
            this.flowLevel = 1;
            return "flow";
          case "}":
          case "]":
            yield* this.pushCount(1);
            return "doc";
          case "*":
            yield* this.pushUntil(isNotAnchorChar);
            return "doc";
          case '"':
          case "'":
            return yield* this.parseQuotedScalar();
          case "|":
          case ">":
            n += yield* this.parseBlockScalarHeader();
            n += yield* this.pushSpaces(true);
            yield* this.pushCount(line.length - n);
            yield* this.pushNewline();
            return yield* this.parseBlockScalar();
          default:
            return yield* this.parsePlainScalar();
        }
      }
      *parseFlowCollection() {
        let nl, sp;
        let indent = -1;
        do {
          nl = yield* this.pushNewline();
          if (nl > 0) {
            sp = yield* this.pushSpaces(false);
            this.indentValue = indent = sp;
          } else {
            sp = 0;
          }
          sp += yield* this.pushSpaces(true);
        } while (nl + sp > 0);
        const line = this.getLine();
        if (line === null)
          return this.setNext("flow");
        if (indent !== -1 && indent < this.indentNext && line[0] !== "#" || indent === 0 && (line.startsWith("---") || line.startsWith("...")) && isEmpty(line[3])) {
          const atFlowEndMarker = indent === this.indentNext - 1 && this.flowLevel === 1 && (line[0] === "]" || line[0] === "}");
          if (!atFlowEndMarker) {
            this.flowLevel = 0;
            yield FLOW_END;
            return yield* this.parseLineStart();
          }
        }
        let n = 0;
        while (line[n] === ",") {
          n += yield* this.pushCount(1);
          n += yield* this.pushSpaces(true);
          this.flowKey = false;
        }
        n += yield* this.pushIndicators();
        switch (line[n]) {
          case void 0:
            return "flow";
          case "#":
            yield* this.pushCount(line.length - n);
            return "flow";
          case "{":
          case "[":
            yield* this.pushCount(1);
            this.flowKey = false;
            this.flowLevel += 1;
            return "flow";
          case "}":
          case "]":
            yield* this.pushCount(1);
            this.flowKey = true;
            this.flowLevel -= 1;
            return this.flowLevel ? "flow" : "doc";
          case "*":
            yield* this.pushUntil(isNotAnchorChar);
            return "flow";
          case '"':
          case "'":
            this.flowKey = true;
            return yield* this.parseQuotedScalar();
          case ":": {
            const next = this.charAt(1);
            if (this.flowKey || isEmpty(next) || next === ",") {
              this.flowKey = false;
              yield* this.pushCount(1);
              yield* this.pushSpaces(true);
              return "flow";
            }
          }
          // fallthrough
          default:
            this.flowKey = false;
            return yield* this.parsePlainScalar();
        }
      }
      *parseQuotedScalar() {
        const quote = this.charAt(0);
        let end = this.buffer.indexOf(quote, this.pos + 1);
        if (quote === "'") {
          while (end !== -1 && this.buffer[end + 1] === "'")
            end = this.buffer.indexOf("'", end + 2);
        } else {
          while (end !== -1) {
            let n = 0;
            while (this.buffer[end - 1 - n] === "\\")
              n += 1;
            if (n % 2 === 0)
              break;
            end = this.buffer.indexOf('"', end + 1);
          }
        }
        const qb = this.buffer.substring(0, end);
        let nl = qb.indexOf("\n", this.pos);
        if (nl !== -1) {
          while (nl !== -1) {
            const cs = this.continueScalar(nl + 1);
            if (cs === -1)
              break;
            nl = qb.indexOf("\n", cs);
          }
          if (nl !== -1) {
            end = nl - (qb[nl - 1] === "\r" ? 2 : 1);
          }
        }
        if (end === -1) {
          if (!this.atEnd)
            return this.setNext("quoted-scalar");
          end = this.buffer.length;
        }
        yield* this.pushToIndex(end + 1, false);
        return this.flowLevel ? "flow" : "doc";
      }
      *parseBlockScalarHeader() {
        this.blockScalarIndent = -1;
        this.blockScalarKeep = false;
        let i = this.pos;
        while (true) {
          const ch = this.buffer[++i];
          if (ch === "+")
            this.blockScalarKeep = true;
          else if (ch > "0" && ch <= "9")
            this.blockScalarIndent = Number(ch) - 1;
          else if (ch !== "-")
            break;
        }
        return yield* this.pushUntil((ch) => isEmpty(ch) || ch === "#");
      }
      *parseBlockScalar() {
        let nl = this.pos - 1;
        let indent = 0;
        let ch;
        loop: for (let i2 = this.pos; ch = this.buffer[i2]; ++i2) {
          switch (ch) {
            case " ":
              indent += 1;
              break;
            case "\n":
              nl = i2;
              indent = 0;
              break;
            case "\r": {
              const next = this.buffer[i2 + 1];
              if (!next && !this.atEnd)
                return this.setNext("block-scalar");
              if (next === "\n")
                break;
            }
            // fallthrough
            default:
              break loop;
          }
        }
        if (!ch && !this.atEnd)
          return this.setNext("block-scalar");
        if (indent >= this.indentNext) {
          if (this.blockScalarIndent === -1)
            this.indentNext = indent;
          else {
            this.indentNext = this.blockScalarIndent + (this.indentNext === 0 ? 1 : this.indentNext);
          }
          do {
            const cs = this.continueScalar(nl + 1);
            if (cs === -1)
              break;
            nl = this.buffer.indexOf("\n", cs);
          } while (nl !== -1);
          if (nl === -1) {
            if (!this.atEnd)
              return this.setNext("block-scalar");
            nl = this.buffer.length;
          }
        }
        let i = nl + 1;
        ch = this.buffer[i];
        while (ch === " ")
          ch = this.buffer[++i];
        if (ch === "	") {
          while (ch === "	" || ch === " " || ch === "\r" || ch === "\n")
            ch = this.buffer[++i];
          nl = i - 1;
        } else if (!this.blockScalarKeep) {
          do {
            let i2 = nl - 1;
            let ch2 = this.buffer[i2];
            if (ch2 === "\r")
              ch2 = this.buffer[--i2];
            const lastChar = i2;
            while (ch2 === " ")
              ch2 = this.buffer[--i2];
            if (ch2 === "\n" && i2 >= this.pos && i2 + 1 + indent > lastChar)
              nl = i2;
            else
              break;
          } while (true);
        }
        yield SCALAR2;
        yield* this.pushToIndex(nl + 1, true);
        return yield* this.parseLineStart();
      }
      *parsePlainScalar() {
        const inFlow = this.flowLevel > 0;
        let end = this.pos - 1;
        let i = this.pos - 1;
        let ch;
        while (ch = this.buffer[++i]) {
          if (ch === ":") {
            const next = this.buffer[i + 1];
            if (isEmpty(next) || inFlow && flowIndicatorChars.has(next))
              break;
            end = i;
          } else if (isEmpty(ch)) {
            let next = this.buffer[i + 1];
            if (ch === "\r") {
              if (next === "\n") {
                i += 1;
                ch = "\n";
                next = this.buffer[i + 1];
              } else
                end = i;
            }
            if (next === "#" || inFlow && flowIndicatorChars.has(next))
              break;
            if (ch === "\n") {
              const cs = this.continueScalar(i + 1);
              if (cs === -1)
                break;
              i = Math.max(i, cs - 2);
            }
          } else {
            if (inFlow && flowIndicatorChars.has(ch))
              break;
            end = i;
          }
        }
        if (!ch && !this.atEnd)
          return this.setNext("plain-scalar");
        yield SCALAR2;
        yield* this.pushToIndex(end + 1, true);
        return inFlow ? "flow" : "doc";
      }
      *pushCount(n) {
        if (n > 0) {
          yield this.buffer.substr(this.pos, n);
          this.pos += n;
          return n;
        }
        return 0;
      }
      *pushToIndex(i, allowEmpty) {
        const s = this.buffer.slice(this.pos, i);
        if (s) {
          yield s;
          this.pos += s.length;
          return s.length;
        } else if (allowEmpty)
          yield "";
        return 0;
      }
      *pushIndicators() {
        let n = 0;
        loop: while (true) {
          switch (this.charAt(0)) {
            case "!":
              n += yield* this.pushTag();
              n += yield* this.pushSpaces(true);
              continue loop;
            case "&":
              n += yield* this.pushUntil(isNotAnchorChar);
              n += yield* this.pushSpaces(true);
              continue loop;
            case "-":
            // this is an error
            case "?":
            // this is an error outside flow collections
            case ":": {
              const inFlow = this.flowLevel > 0;
              const ch1 = this.charAt(1);
              if (isEmpty(ch1) || inFlow && flowIndicatorChars.has(ch1)) {
                if (!inFlow)
                  this.indentNext = this.indentValue + 1;
                else if (this.flowKey)
                  this.flowKey = false;
                n += yield* this.pushCount(1);
                n += yield* this.pushSpaces(true);
                continue loop;
              }
            }
          }
          break loop;
        }
        return n;
      }
      *pushTag() {
        if (this.charAt(1) === "<") {
          let i = this.pos + 2;
          let ch = this.buffer[i];
          while (!isEmpty(ch) && ch !== ">")
            ch = this.buffer[++i];
          return yield* this.pushToIndex(ch === ">" ? i + 1 : i, false);
        } else {
          let i = this.pos + 1;
          let ch = this.buffer[i];
          while (ch) {
            if (tagChars.has(ch))
              ch = this.buffer[++i];
            else if (ch === "%" && hexDigits.has(this.buffer[i + 1]) && hexDigits.has(this.buffer[i + 2])) {
              ch = this.buffer[i += 3];
            } else
              break;
          }
          return yield* this.pushToIndex(i, false);
        }
      }
      *pushNewline() {
        const ch = this.buffer[this.pos];
        if (ch === "\n")
          return yield* this.pushCount(1);
        else if (ch === "\r" && this.charAt(1) === "\n")
          return yield* this.pushCount(2);
        else
          return 0;
      }
      *pushSpaces(allowTabs) {
        let i = this.pos - 1;
        let ch;
        do {
          ch = this.buffer[++i];
        } while (ch === " " || allowTabs && ch === "	");
        const n = i - this.pos;
        if (n > 0) {
          yield this.buffer.substr(this.pos, n);
          this.pos = i;
        }
        return n;
      }
      *pushUntil(test) {
        let i = this.pos;
        let ch = this.buffer[i];
        while (!test(ch))
          ch = this.buffer[++i];
        return yield* this.pushToIndex(i, false);
      }
    };
  }
});

// node_modules/yaml/browser/dist/parse/line-counter.js
var LineCounter;
var init_line_counter = __esm({
  "node_modules/yaml/browser/dist/parse/line-counter.js"() {
    LineCounter = class {
      constructor() {
        this.lineStarts = [];
        this.addNewLine = (offset) => this.lineStarts.push(offset);
        this.linePos = (offset) => {
          let low = 0;
          let high = this.lineStarts.length;
          while (low < high) {
            const mid = low + high >> 1;
            if (this.lineStarts[mid] < offset)
              low = mid + 1;
            else
              high = mid;
          }
          if (this.lineStarts[low] === offset)
            return { line: low + 1, col: 1 };
          if (low === 0)
            return { line: 0, col: offset };
          const start = this.lineStarts[low - 1];
          return { line: low, col: offset - start + 1 };
        };
      }
    };
  }
});

// node_modules/yaml/browser/dist/parse/parser.js
function includesToken(list2, type) {
  for (let i = 0; i < list2.length; ++i)
    if (list2[i].type === type)
      return true;
  return false;
}
function findNonEmptyIndex(list2) {
  for (let i = 0; i < list2.length; ++i) {
    switch (list2[i].type) {
      case "space":
      case "comment":
      case "newline":
        break;
      default:
        return i;
    }
  }
  return -1;
}
function isFlowToken(token) {
  switch (token?.type) {
    case "alias":
    case "scalar":
    case "single-quoted-scalar":
    case "double-quoted-scalar":
    case "flow-collection":
      return true;
    default:
      return false;
  }
}
function getPrevProps(parent) {
  switch (parent.type) {
    case "document":
      return parent.start;
    case "block-map": {
      const it = parent.items[parent.items.length - 1];
      return it.sep ?? it.start;
    }
    case "block-seq":
      return parent.items[parent.items.length - 1].start;
    /* istanbul ignore next should not happen */
    default:
      return [];
  }
}
function getFirstKeyStartProps(prev) {
  if (prev.length === 0)
    return [];
  let i = prev.length;
  loop: while (--i >= 0) {
    switch (prev[i].type) {
      case "doc-start":
      case "explicit-key-ind":
      case "map-value-ind":
      case "seq-item-ind":
      case "newline":
        break loop;
    }
  }
  while (prev[++i]?.type === "space") {
  }
  return prev.splice(i, prev.length);
}
function arrayPushArray(target, source) {
  if (source.length < 1e5)
    Array.prototype.push.apply(target, source);
  else
    for (let i = 0; i < source.length; ++i)
      target.push(source[i]);
}
function fixFlowSeqItems(fc) {
  if (fc.start.type === "flow-seq-start") {
    for (const it of fc.items) {
      if (it.sep && !it.value && !includesToken(it.start, "explicit-key-ind") && !includesToken(it.sep, "map-value-ind")) {
        if (it.key)
          it.value = it.key;
        delete it.key;
        if (isFlowToken(it.value)) {
          if (it.value.end)
            arrayPushArray(it.value.end, it.sep);
          else
            it.value.end = it.sep;
        } else
          arrayPushArray(it.start, it.sep);
        delete it.sep;
      }
    }
  }
}
var Parser;
var init_parser = __esm({
  "node_modules/yaml/browser/dist/parse/parser.js"() {
    init_cst();
    init_lexer();
    Parser = class {
      /**
       * @param onNewLine - If defined, called separately with the start position of
       *   each new line (in `parse()`, including the start of input).
       */
      constructor(onNewLine) {
        this.atNewLine = true;
        this.atScalar = false;
        this.indent = 0;
        this.offset = 0;
        this.onKeyLine = false;
        this.stack = [];
        this.source = "";
        this.type = "";
        this.lexer = new Lexer();
        this.onNewLine = onNewLine;
      }
      /**
       * Parse `source` as a YAML stream.
       * If `incomplete`, a part of the last line may be left as a buffer for the next call.
       *
       * Errors are not thrown, but yielded as `{ type: 'error', message }` tokens.
       *
       * @returns A generator of tokens representing each directive, document, and other structure.
       */
      *parse(source, incomplete = false) {
        if (this.onNewLine && this.offset === 0)
          this.onNewLine(0);
        for (const lexeme of this.lexer.lex(source, incomplete))
          yield* this.next(lexeme);
        if (!incomplete)
          yield* this.end();
      }
      /**
       * Advance the parser by the `source` of one lexical token.
       */
      *next(source) {
        this.source = source;
        if (this.atScalar) {
          this.atScalar = false;
          yield* this.step();
          this.offset += source.length;
          return;
        }
        const type = tokenType(source);
        if (!type) {
          const message = `Not a YAML token: ${source}`;
          yield* this.pop({ type: "error", offset: this.offset, message, source });
          this.offset += source.length;
        } else if (type === "scalar") {
          this.atNewLine = false;
          this.atScalar = true;
          this.type = "scalar";
        } else {
          this.type = type;
          yield* this.step();
          switch (type) {
            case "newline":
              this.atNewLine = true;
              this.indent = 0;
              if (this.onNewLine)
                this.onNewLine(this.offset + source.length);
              break;
            case "space":
              if (this.atNewLine && source[0] === " ")
                this.indent += source.length;
              break;
            case "explicit-key-ind":
            case "map-value-ind":
            case "seq-item-ind":
              if (this.atNewLine)
                this.indent += source.length;
              break;
            case "doc-mode":
            case "flow-error-end":
              return;
            default:
              this.atNewLine = false;
          }
          this.offset += source.length;
        }
      }
      /** Call at end of input to push out any remaining constructions */
      *end() {
        while (this.stack.length > 0)
          yield* this.pop();
      }
      get sourceToken() {
        const st = {
          type: this.type,
          offset: this.offset,
          indent: this.indent,
          source: this.source
        };
        return st;
      }
      *step() {
        const top = this.peek(1);
        if (this.type === "doc-end" && top?.type !== "doc-end") {
          while (this.stack.length > 0)
            yield* this.pop();
          this.stack.push({
            type: "doc-end",
            offset: this.offset,
            source: this.source
          });
          return;
        }
        if (!top)
          return yield* this.stream();
        switch (top.type) {
          case "document":
            return yield* this.document(top);
          case "alias":
          case "scalar":
          case "single-quoted-scalar":
          case "double-quoted-scalar":
            return yield* this.scalar(top);
          case "block-scalar":
            return yield* this.blockScalar(top);
          case "block-map":
            return yield* this.blockMap(top);
          case "block-seq":
            return yield* this.blockSequence(top);
          case "flow-collection":
            return yield* this.flowCollection(top);
          case "doc-end":
            return yield* this.documentEnd(top);
        }
        yield* this.pop();
      }
      peek(n) {
        return this.stack[this.stack.length - n];
      }
      *pop(error) {
        const token = error ?? this.stack.pop();
        if (!token) {
          const message = "Tried to pop an empty stack";
          yield { type: "error", offset: this.offset, source: "", message };
        } else if (this.stack.length === 0) {
          yield token;
        } else {
          const top = this.peek(1);
          if (token.type === "block-scalar") {
            token.indent = "indent" in top ? top.indent : 0;
          } else if (token.type === "flow-collection" && top.type === "document") {
            token.indent = 0;
          }
          if (token.type === "flow-collection")
            fixFlowSeqItems(token);
          switch (top.type) {
            case "document":
              top.value = token;
              break;
            case "block-scalar":
              top.props.push(token);
              break;
            case "block-map": {
              const it = top.items[top.items.length - 1];
              if (it.value) {
                top.items.push({ start: [], key: token, sep: [] });
                this.onKeyLine = true;
                return;
              } else if (it.sep) {
                it.value = token;
              } else {
                Object.assign(it, { key: token, sep: [] });
                this.onKeyLine = !it.explicitKey;
                return;
              }
              break;
            }
            case "block-seq": {
              const it = top.items[top.items.length - 1];
              if (it.value)
                top.items.push({ start: [], value: token });
              else
                it.value = token;
              break;
            }
            case "flow-collection": {
              const it = top.items[top.items.length - 1];
              if (!it || it.value)
                top.items.push({ start: [], key: token, sep: [] });
              else if (it.sep)
                it.value = token;
              else
                Object.assign(it, { key: token, sep: [] });
              return;
            }
            /* istanbul ignore next should not happen */
            default:
              yield* this.pop();
              yield* this.pop(token);
          }
          if ((top.type === "document" || top.type === "block-map" || top.type === "block-seq") && (token.type === "block-map" || token.type === "block-seq")) {
            const last = token.items[token.items.length - 1];
            if (last && !last.sep && !last.value && last.start.length > 0 && findNonEmptyIndex(last.start) === -1 && (token.indent === 0 || last.start.every((st) => st.type !== "comment" || st.indent < token.indent))) {
              if (top.type === "document")
                top.end = last.start;
              else
                top.items.push({ start: last.start });
              token.items.splice(-1, 1);
            }
          }
        }
      }
      *stream() {
        switch (this.type) {
          case "directive-line":
            yield { type: "directive", offset: this.offset, source: this.source };
            return;
          case "byte-order-mark":
          case "space":
          case "comment":
          case "newline":
            yield this.sourceToken;
            return;
          case "doc-mode":
          case "doc-start": {
            const doc = {
              type: "document",
              offset: this.offset,
              start: []
            };
            if (this.type === "doc-start")
              doc.start.push(this.sourceToken);
            this.stack.push(doc);
            return;
          }
        }
        yield {
          type: "error",
          offset: this.offset,
          message: `Unexpected ${this.type} token in YAML stream`,
          source: this.source
        };
      }
      *document(doc) {
        if (doc.value)
          return yield* this.lineEnd(doc);
        switch (this.type) {
          case "doc-start": {
            if (findNonEmptyIndex(doc.start) !== -1) {
              yield* this.pop();
              yield* this.step();
            } else
              doc.start.push(this.sourceToken);
            return;
          }
          case "anchor":
          case "tag":
          case "space":
          case "comment":
          case "newline":
            doc.start.push(this.sourceToken);
            return;
        }
        const bv = this.startBlockValue(doc);
        if (bv)
          this.stack.push(bv);
        else {
          yield {
            type: "error",
            offset: this.offset,
            message: `Unexpected ${this.type} token in YAML document`,
            source: this.source
          };
        }
      }
      *scalar(scalar3) {
        if (this.type === "map-value-ind") {
          const prev = getPrevProps(this.peek(2));
          const start = getFirstKeyStartProps(prev);
          let sep;
          if (scalar3.end) {
            sep = scalar3.end;
            sep.push(this.sourceToken);
            delete scalar3.end;
          } else
            sep = [this.sourceToken];
          const map2 = {
            type: "block-map",
            offset: scalar3.offset,
            indent: scalar3.indent,
            items: [{ start, key: scalar3, sep }]
          };
          this.onKeyLine = true;
          this.stack[this.stack.length - 1] = map2;
        } else
          yield* this.lineEnd(scalar3);
      }
      *blockScalar(scalar3) {
        switch (this.type) {
          case "space":
          case "comment":
          case "newline":
            scalar3.props.push(this.sourceToken);
            return;
          case "scalar":
            scalar3.source = this.source;
            this.atNewLine = true;
            this.indent = 0;
            if (this.onNewLine) {
              let nl = this.source.indexOf("\n") + 1;
              while (nl !== 0) {
                this.onNewLine(this.offset + nl);
                nl = this.source.indexOf("\n", nl) + 1;
              }
            }
            yield* this.pop();
            break;
          /* istanbul ignore next should not happen */
          default:
            yield* this.pop();
            yield* this.step();
        }
      }
      *blockMap(map2) {
        const it = map2.items[map2.items.length - 1];
        switch (this.type) {
          case "newline":
            this.onKeyLine = false;
            if (it.value) {
              const end = "end" in it.value ? it.value.end : void 0;
              const last = Array.isArray(end) ? end[end.length - 1] : void 0;
              if (last?.type === "comment")
                end?.push(this.sourceToken);
              else
                map2.items.push({ start: [this.sourceToken] });
            } else if (it.sep) {
              it.sep.push(this.sourceToken);
            } else {
              it.start.push(this.sourceToken);
            }
            return;
          case "space":
          case "comment":
            if (it.value) {
              map2.items.push({ start: [this.sourceToken] });
            } else if (it.sep) {
              it.sep.push(this.sourceToken);
            } else {
              if (this.atIndentedComment(it.start, map2.indent)) {
                const prev = map2.items[map2.items.length - 2];
                const end = prev?.value?.end;
                if (Array.isArray(end)) {
                  arrayPushArray(end, it.start);
                  end.push(this.sourceToken);
                  map2.items.pop();
                  return;
                }
              }
              it.start.push(this.sourceToken);
            }
            return;
        }
        if (this.indent >= map2.indent) {
          const atMapIndent = !this.onKeyLine && this.indent === map2.indent;
          const atNextItem = atMapIndent && (it.sep || it.explicitKey) && this.type !== "seq-item-ind";
          let start = [];
          if (atNextItem && it.sep && !it.value) {
            const nl = [];
            for (let i = 0; i < it.sep.length; ++i) {
              const st = it.sep[i];
              switch (st.type) {
                case "newline":
                  nl.push(i);
                  break;
                case "space":
                  break;
                case "comment":
                  if (st.indent > map2.indent)
                    nl.length = 0;
                  break;
                default:
                  nl.length = 0;
              }
            }
            if (nl.length >= 2)
              start = it.sep.splice(nl[1]);
          }
          switch (this.type) {
            case "anchor":
            case "tag":
              if (atNextItem || it.value) {
                start.push(this.sourceToken);
                map2.items.push({ start });
                this.onKeyLine = true;
              } else if (it.sep) {
                it.sep.push(this.sourceToken);
              } else {
                it.start.push(this.sourceToken);
              }
              return;
            case "explicit-key-ind":
              if (!it.sep && !it.explicitKey) {
                it.start.push(this.sourceToken);
                it.explicitKey = true;
              } else if (atNextItem || it.value) {
                start.push(this.sourceToken);
                map2.items.push({ start, explicitKey: true });
              } else {
                this.stack.push({
                  type: "block-map",
                  offset: this.offset,
                  indent: this.indent,
                  items: [{ start: [this.sourceToken], explicitKey: true }]
                });
              }
              this.onKeyLine = true;
              return;
            case "map-value-ind":
              if (it.explicitKey) {
                if (!it.sep) {
                  if (includesToken(it.start, "newline")) {
                    Object.assign(it, { key: null, sep: [this.sourceToken] });
                  } else {
                    const start2 = getFirstKeyStartProps(it.start);
                    this.stack.push({
                      type: "block-map",
                      offset: this.offset,
                      indent: this.indent,
                      items: [{ start: start2, key: null, sep: [this.sourceToken] }]
                    });
                  }
                } else if (it.value) {
                  map2.items.push({ start: [], key: null, sep: [this.sourceToken] });
                } else if (includesToken(it.sep, "map-value-ind")) {
                  this.stack.push({
                    type: "block-map",
                    offset: this.offset,
                    indent: this.indent,
                    items: [{ start, key: null, sep: [this.sourceToken] }]
                  });
                } else if (isFlowToken(it.key) && !includesToken(it.sep, "newline")) {
                  const start2 = getFirstKeyStartProps(it.start);
                  const key = it.key;
                  const sep = it.sep;
                  sep.push(this.sourceToken);
                  delete it.key;
                  delete it.sep;
                  this.stack.push({
                    type: "block-map",
                    offset: this.offset,
                    indent: this.indent,
                    items: [{ start: start2, key, sep }]
                  });
                } else if (start.length > 0) {
                  it.sep = it.sep.concat(start, this.sourceToken);
                } else {
                  it.sep.push(this.sourceToken);
                }
              } else {
                if (!it.sep) {
                  Object.assign(it, { key: null, sep: [this.sourceToken] });
                } else if (it.value || atNextItem) {
                  map2.items.push({ start, key: null, sep: [this.sourceToken] });
                } else if (includesToken(it.sep, "map-value-ind")) {
                  this.stack.push({
                    type: "block-map",
                    offset: this.offset,
                    indent: this.indent,
                    items: [{ start: [], key: null, sep: [this.sourceToken] }]
                  });
                } else {
                  it.sep.push(this.sourceToken);
                }
              }
              this.onKeyLine = true;
              return;
            case "alias":
            case "scalar":
            case "single-quoted-scalar":
            case "double-quoted-scalar": {
              const fs = this.flowScalar(this.type);
              if (atNextItem || it.value) {
                map2.items.push({ start, key: fs, sep: [] });
                this.onKeyLine = true;
              } else if (it.sep) {
                this.stack.push(fs);
              } else {
                Object.assign(it, { key: fs, sep: [] });
                this.onKeyLine = true;
              }
              return;
            }
            default: {
              const bv = this.startBlockValue(map2);
              if (bv) {
                if (bv.type === "block-seq") {
                  if (!it.explicitKey && it.sep && !includesToken(it.sep, "newline")) {
                    yield* this.pop({
                      type: "error",
                      offset: this.offset,
                      message: "Unexpected block-seq-ind on same line with key",
                      source: this.source
                    });
                    return;
                  }
                } else if (atMapIndent) {
                  map2.items.push({ start });
                }
                this.stack.push(bv);
                return;
              }
            }
          }
        }
        yield* this.pop();
        yield* this.step();
      }
      *blockSequence(seq2) {
        const it = seq2.items[seq2.items.length - 1];
        switch (this.type) {
          case "newline":
            if (it.value) {
              const end = "end" in it.value ? it.value.end : void 0;
              const last = Array.isArray(end) ? end[end.length - 1] : void 0;
              if (last?.type === "comment")
                end?.push(this.sourceToken);
              else
                seq2.items.push({ start: [this.sourceToken] });
            } else
              it.start.push(this.sourceToken);
            return;
          case "space":
          case "comment":
            if (it.value)
              seq2.items.push({ start: [this.sourceToken] });
            else {
              if (this.atIndentedComment(it.start, seq2.indent)) {
                const prev = seq2.items[seq2.items.length - 2];
                const end = prev?.value?.end;
                if (Array.isArray(end)) {
                  arrayPushArray(end, it.start);
                  end.push(this.sourceToken);
                  seq2.items.pop();
                  return;
                }
              }
              it.start.push(this.sourceToken);
            }
            return;
          case "anchor":
          case "tag":
            if (it.value || this.indent <= seq2.indent)
              break;
            it.start.push(this.sourceToken);
            return;
          case "seq-item-ind":
            if (this.indent !== seq2.indent)
              break;
            if (it.value || includesToken(it.start, "seq-item-ind"))
              seq2.items.push({ start: [this.sourceToken] });
            else
              it.start.push(this.sourceToken);
            return;
        }
        if (this.indent > seq2.indent) {
          const bv = this.startBlockValue(seq2);
          if (bv) {
            this.stack.push(bv);
            return;
          }
        }
        yield* this.pop();
        yield* this.step();
      }
      *flowCollection(fc) {
        const it = fc.items[fc.items.length - 1];
        if (this.type === "flow-error-end") {
          let top;
          do {
            yield* this.pop();
            top = this.peek(1);
          } while (top?.type === "flow-collection");
        } else if (fc.end.length === 0) {
          switch (this.type) {
            case "comma":
            case "explicit-key-ind":
              if (!it || it.sep)
                fc.items.push({ start: [this.sourceToken] });
              else
                it.start.push(this.sourceToken);
              return;
            case "map-value-ind":
              if (!it || it.value)
                fc.items.push({ start: [], key: null, sep: [this.sourceToken] });
              else if (it.sep)
                it.sep.push(this.sourceToken);
              else
                Object.assign(it, { key: null, sep: [this.sourceToken] });
              return;
            case "space":
            case "comment":
            case "newline":
            case "anchor":
            case "tag":
              if (!it || it.value)
                fc.items.push({ start: [this.sourceToken] });
              else if (it.sep)
                it.sep.push(this.sourceToken);
              else
                it.start.push(this.sourceToken);
              return;
            case "alias":
            case "scalar":
            case "single-quoted-scalar":
            case "double-quoted-scalar": {
              const fs = this.flowScalar(this.type);
              if (!it || it.value)
                fc.items.push({ start: [], key: fs, sep: [] });
              else if (it.sep)
                this.stack.push(fs);
              else
                Object.assign(it, { key: fs, sep: [] });
              return;
            }
            case "flow-map-end":
            case "flow-seq-end":
              fc.end.push(this.sourceToken);
              return;
          }
          const bv = this.startBlockValue(fc);
          if (bv)
            this.stack.push(bv);
          else {
            yield* this.pop();
            yield* this.step();
          }
        } else {
          const parent = this.peek(2);
          if (parent.type === "block-map" && (this.type === "map-value-ind" && parent.indent === fc.indent || this.type === "newline" && !parent.items[parent.items.length - 1].sep)) {
            yield* this.pop();
            yield* this.step();
          } else if (this.type === "map-value-ind" && parent.type !== "flow-collection") {
            const prev = getPrevProps(parent);
            const start = getFirstKeyStartProps(prev);
            fixFlowSeqItems(fc);
            const sep = fc.end.splice(1, fc.end.length);
            sep.push(this.sourceToken);
            const map2 = {
              type: "block-map",
              offset: fc.offset,
              indent: fc.indent,
              items: [{ start, key: fc, sep }]
            };
            this.onKeyLine = true;
            this.stack[this.stack.length - 1] = map2;
          } else {
            yield* this.lineEnd(fc);
          }
        }
      }
      flowScalar(type) {
        if (this.onNewLine) {
          let nl = this.source.indexOf("\n") + 1;
          while (nl !== 0) {
            this.onNewLine(this.offset + nl);
            nl = this.source.indexOf("\n", nl) + 1;
          }
        }
        return {
          type,
          offset: this.offset,
          indent: this.indent,
          source: this.source
        };
      }
      startBlockValue(parent) {
        switch (this.type) {
          case "alias":
          case "scalar":
          case "single-quoted-scalar":
          case "double-quoted-scalar":
            return this.flowScalar(this.type);
          case "block-scalar-header":
            return {
              type: "block-scalar",
              offset: this.offset,
              indent: this.indent,
              props: [this.sourceToken],
              source: ""
            };
          case "flow-map-start":
          case "flow-seq-start":
            return {
              type: "flow-collection",
              offset: this.offset,
              indent: this.indent,
              start: this.sourceToken,
              items: [],
              end: []
            };
          case "seq-item-ind":
            return {
              type: "block-seq",
              offset: this.offset,
              indent: this.indent,
              items: [{ start: [this.sourceToken] }]
            };
          case "explicit-key-ind": {
            this.onKeyLine = true;
            const prev = getPrevProps(parent);
            const start = getFirstKeyStartProps(prev);
            start.push(this.sourceToken);
            return {
              type: "block-map",
              offset: this.offset,
              indent: this.indent,
              items: [{ start, explicitKey: true }]
            };
          }
          case "map-value-ind": {
            this.onKeyLine = true;
            const prev = getPrevProps(parent);
            const start = getFirstKeyStartProps(prev);
            return {
              type: "block-map",
              offset: this.offset,
              indent: this.indent,
              items: [{ start, key: null, sep: [this.sourceToken] }]
            };
          }
        }
        return null;
      }
      atIndentedComment(start, indent) {
        if (this.type !== "comment")
          return false;
        if (this.indent <= indent)
          return false;
        return start.every((st) => st.type === "newline" || st.type === "space");
      }
      *documentEnd(docEnd) {
        if (this.type !== "doc-mode") {
          if (docEnd.end)
            docEnd.end.push(this.sourceToken);
          else
            docEnd.end = [this.sourceToken];
          if (this.type === "newline")
            yield* this.pop();
        }
      }
      *lineEnd(token) {
        switch (this.type) {
          case "comma":
          case "doc-start":
          case "doc-end":
          case "flow-seq-end":
          case "flow-map-end":
          case "map-value-ind":
            yield* this.pop();
            yield* this.step();
            break;
          case "newline":
            this.onKeyLine = false;
          // fallthrough
          case "space":
          case "comment":
          default:
            if (token.end)
              token.end.push(this.sourceToken);
            else
              token.end = [this.sourceToken];
            if (this.type === "newline")
              yield* this.pop();
        }
      }
    };
  }
});

// node_modules/yaml/browser/dist/public-api.js
function parseOptions(options2) {
  const prettyErrors = options2.prettyErrors !== false;
  const lineCounter = options2.lineCounter || prettyErrors && new LineCounter() || null;
  return { lineCounter, prettyErrors };
}
function parseDocument(source, options2 = {}) {
  const { lineCounter, prettyErrors } = parseOptions(options2);
  const parser2 = new Parser(lineCounter?.addNewLine);
  const composer = new Composer(options2);
  let doc = null;
  for (const _doc of composer.compose(parser2.parse(source), true, source.length)) {
    if (!doc)
      doc = _doc;
    else if (doc.options.logLevel !== "silent") {
      doc.errors.push(new YAMLParseError(_doc.range.slice(0, 2), "MULTIPLE_DOCS", "Source contains multiple documents; please use YAML.parseAllDocuments()"));
      break;
    }
  }
  if (prettyErrors && lineCounter) {
    doc.errors.forEach(prettifyError(source, lineCounter));
    doc.warnings.forEach(prettifyError(source, lineCounter));
  }
  return doc;
}
function parse(src, reviver, options2) {
  let _reviver = void 0;
  if (typeof reviver === "function") {
    _reviver = reviver;
  } else if (options2 === void 0 && reviver && typeof reviver === "object") {
    options2 = reviver;
  }
  const doc = parseDocument(src, options2);
  if (!doc)
    return null;
  doc.warnings.forEach((warning) => warn(doc.options.logLevel, warning));
  if (doc.errors.length > 0) {
    if (doc.options.logLevel !== "silent")
      throw doc.errors[0];
    else
      doc.errors = [];
  }
  return doc.toJS(Object.assign({ reviver: _reviver }, options2));
}
function stringify3(value, replacer, options2) {
  let _replacer = null;
  if (typeof replacer === "function" || Array.isArray(replacer)) {
    _replacer = replacer;
  } else if (options2 === void 0 && replacer) {
    options2 = replacer;
  }
  if (typeof options2 === "string")
    options2 = options2.length;
  if (typeof options2 === "number") {
    const indent = Math.round(options2);
    options2 = indent < 1 ? void 0 : indent > 8 ? { indent: 8 } : { indent };
  }
  if (value === void 0) {
    const { keepUndefined } = options2 ?? replacer ?? {};
    if (!keepUndefined)
      return void 0;
  }
  if (isDocument(value) && !_replacer)
    return value.toString(options2);
  return new Document(value, _replacer, options2).toString(options2);
}
var init_public_api = __esm({
  "node_modules/yaml/browser/dist/public-api.js"() {
    init_composer();
    init_Document();
    init_errors();
    init_log();
    init_identity();
    init_line_counter();
    init_parser();
  }
});

// node_modules/yaml/browser/dist/index.js
var init_dist = __esm({
  "node_modules/yaml/browser/dist/index.js"() {
    init_composer();
    init_Document();
    init_Schema();
    init_errors();
    init_Alias();
    init_identity();
    init_Pair();
    init_Scalar();
    init_YAMLMap();
    init_YAMLSeq();
    init_cst();
    init_lexer();
    init_line_counter();
    init_parser();
    init_public_api();
    init_visit();
  }
});

// node_modules/yaml/browser/index.js
var init_browser = __esm({
  "node_modules/yaml/browser/index.js"() {
    init_dist();
    init_dist();
  }
});

// src/mapping/mapping-config-v2.ts
function parseMappingConfigV2(input) {
  const raw = typeof input === "string" ? parseYaml(input) : input;
  if (!isRecord2(raw)) throw new MappingConfigV2Error("mapping config v2 must be a mapping");
  if (raw.schemaVersion !== 2) {
    throw new MappingConfigV2Error(`schemaVersion must be 2, got ${String(raw.schemaVersion)}`);
  }
  if (!Array.isArray(raw.sites)) throw new MappingConfigV2Error("sites must be a list");
  const sites = raw.sites.map((site, index) => readSite(site, index));
  const validated = validateSites(sites);
  if (!validated.ok) {
    throw new MappingConfigV2Error(validated.issues.map((i) => i.message).join("; "));
  }
  return { schemaVersion: 2, sites };
}
function serializeMappingConfigV2(config) {
  const normalized = parseMappingConfigV2(config);
  return stringify3(normalized).trimEnd() + "\n";
}
function parseYaml(text) {
  try {
    return parse(text);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new MappingConfigV2Error(`YAML parse failed: ${message}`);
  }
}
function readSite(value, index) {
  if (!isRecord2(value)) throw new MappingConfigV2Error(`sites[${index}] must be a mapping`);
  const siteId = requiredString(value.siteId, `sites[${index}].siteId`);
  const name = requiredString(value.name, `sites[${index}].name`);
  const baseUrl = requiredString(value.baseUrl, `sites[${index}].baseUrl`);
  const locale = optionalString(value.locale);
  if (!Array.isArray(value.mappings)) {
    throw new MappingConfigV2Error(`sites[${index}].mappings must be a list`);
  }
  const mappings = value.mappings.map((item, mi) => readMapping(item, siteId, index, mi));
  return {
    siteId,
    name,
    baseUrl,
    ...locale ? { locale } : {},
    mappings
  };
}
function readMapping(value, siteId, siteIndex, mappingIndex) {
  if (!isRecord2(value)) {
    throw new MappingConfigV2Error(`sites[${siteIndex}].mappings[${mappingIndex}] must be a mapping`);
  }
  const mappingId = requiredString(value.mappingId, `mappings[${mappingIndex}].mappingId`);
  const mappedSiteId = optionalString(value.siteId) ?? siteId;
  const localRoot = normalizeLocalPath(requiredString(value.localRoot, `mappings[${mappingIndex}].localRoot`));
  const remoteRoot = normalizeRemotePath(requiredString(value.remoteRoot, `mappings[${mappingIndex}].remoteRoot`));
  const locale = optionalString(value.locale);
  const enabled = value.enabled == null ? true : Boolean(value.enabled);
  return {
    mappingId,
    siteId: mappedSiteId,
    localRoot,
    remoteRoot,
    ...locale ? { locale } : {},
    enabled
  };
}
function requiredString(value, label2) {
  const text = optionalString(value);
  if (!text) throw new MappingConfigV2Error(`${label2} is required`);
  return text;
}
function optionalString(value) {
  if (typeof value !== "string") return void 0;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : void 0;
}
function isRecord2(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
var MappingConfigV2Error;
var init_mapping_config_v2 = __esm({
  "src/mapping/mapping-config-v2.ts"() {
    "use strict";
    init_browser();
    init_mapping_validator();
    init_path_normalizer();
    MappingConfigV2Error = class extends Error {
      constructor(message) {
        super(message);
        this.name = "MappingConfigV2Error";
      }
    };
  }
});

// src/mapping/mapping-migration.ts
function migrateMappingConfigToV2(v1, options2 = {}) {
  const snapshot = options2.originalYaml ? {
    schemaVersion: typeof v1.schemaVersion === "number" ? v1.schemaVersion : 1,
    savedAt: Date.now(),
    rawYaml: options2.originalYaml
  } : void 0;
  try {
    const siteId = (v1.siteId?.trim() || options2.defaultSiteId || "default-site").trim();
    const locale = v1.defaultLocale?.trim();
    const mappings = buildMappingsFromV1(v1, siteId, locale);
    const site = {
      siteId,
      name: options2.siteName?.trim() || siteId,
      baseUrl: options2.baseUrl?.trim() || "https://example.invalid",
      ...locale ? { locale } : {},
      mappings
    };
    const config = parseMappingConfigV2({ schemaVersion: 2, sites: [site] });
    return { ok: true, config, snapshot };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : String(error),
      snapshot
    };
  }
}
function rollbackMappingMigration(snapshot) {
  return snapshot.rawYaml;
}
function ensureMappingConfigV2FromYaml(yamlText, options2) {
  const trimmed = yamlText.trim();
  if (!trimmed) return { ok: false, message: "empty mapping config" };
  if (detectSchemaVersion(yamlText) === 2) {
    try {
      return { ok: true, config: parseMappingConfigV2(yamlText), alreadyV2: true };
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : String(error) };
    }
  }
  try {
    const v1 = options2.parseV1(yamlText);
    return migrateMappingConfigToV2(v1, { ...options2, originalYaml: yamlText });
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
}
function buildMappingsFromV1(v1, defaultSiteId, defaultLocale) {
  const documents = v1.documents ?? [];
  if (documents.length > 0) {
    return documents.map((doc, index) => collectionToMapping(doc, defaultSiteId, index, defaultLocale));
  }
  const fromRules = (v1.rules ?? []).map((rule, index) => ruleToMapping(rule, defaultSiteId, index, defaultLocale, v1.remotePrefix)).filter((item) => item != null);
  if (fromRules.length > 0) return fromRules;
  return [
    {
      mappingId: "default",
      siteId: defaultSiteId,
      localRoot: normalizeLocalPath("vault"),
      remoteRoot: v1.remotePrefix?.trim() ? normalizeRemotePath(v1.remotePrefix) : normalizeRemotePath("/vault"),
      ...defaultLocale ? { locale: defaultLocale } : {},
      enabled: true
    }
  ];
}
function collectionToMapping(document2, defaultSiteId, index, defaultLocale) {
  const siteId = document2.siteId?.trim() || defaultSiteId;
  const localRoot = normalizeLocalPath(document2.localRoot);
  const remoteRoot = normalizeRemotePath(document2.remoteRoot?.trim() || document2.localRoot);
  const locale = document2.locale?.trim() || defaultLocale;
  return {
    mappingId: `docs-${index + 1}`,
    siteId,
    localRoot,
    remoteRoot,
    ...locale ? { locale } : {},
    enabled: true
  };
}
function ruleToMapping(rule, defaultSiteId, index, defaultLocale, configPrefix) {
  const folder = folderPrefixFromGlob(rule.match);
  if (!folder) return null;
  const remote = rule.remotePrefix?.trim() || configPrefix?.trim() || folder;
  const locale = rule.locale?.trim() || defaultLocale;
  return {
    mappingId: `rule-${index + 1}`,
    siteId: rule.siteId?.trim() || defaultSiteId,
    localRoot: normalizeLocalPath(folder),
    remoteRoot: normalizeRemotePath(remote),
    ...locale ? { locale } : {},
    enabled: true
  };
}
function folderPrefixFromGlob(pattern) {
  const normalized = pattern.replace(/\\/g, "/").trim();
  if (!normalized || normalized.startsWith("**")) return null;
  const star = normalized.indexOf("*");
  if (star === -1) {
    return normalized.replace(/\/$/, "") || null;
  }
  const before = normalized.slice(0, star).replace(/\/$/, "");
  if (!before || before.includes("*")) return null;
  return before;
}
function detectSchemaVersion(yamlText) {
  const match = yamlText.match(/^\s*schemaVersion\s*:\s*(\d+)\s*$/m);
  if (!match) return null;
  return Number(match[1]);
}
var init_mapping_migration = __esm({
  "src/mapping/mapping-migration.ts"() {
    "use strict";
    init_mapping_config_v2();
    init_path_normalizer();
  }
});

// src/content/paths.ts
function normalizeWikiPath(input) {
  return input.trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "").replace(/\s+/g, "-").replace(/_+/g, "-").replace(/\/{2,}/g, "/").toLowerCase();
}
function sanitizeFolderPath(input) {
  return input.trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "").replace(/\s+/g, "-").replace(/\/{2,}/g, "/");
}
function headingSlug(heading2) {
  const trimmed = heading2.trim();
  if (!trimmed) return "";
  const slug = trimmed.toLowerCase().replace(/\s+/g, "-").replace(/[^\p{L}\p{N}\p{M}-]+/gu, "").replace(/-+/g, "-").replace(/^-|-$/g, "");
  return encodeURIComponent(slug || trimmed);
}
function publicHref(locale, folderPath, fileName2, heading2) {
  const segments = [locale, ...folderPath.split("/"), fileName2].filter((segment) => segment.length > 0).map((segment) => encodeURIComponent(segment));
  let href = `/${segments.join("/")}`;
  if (heading2?.trim()) {
    href += `#${headingSlug(heading2)}`;
  }
  return href;
}
function pageHref(locale, wikiPath, heading2) {
  const segments = [locale, ...wikiPath.split("/")].filter((segment) => segment.length > 0).map((segment) => encodeURIComponent(segment));
  let href = `/${segments.join("/")}`;
  if (heading2?.trim()) {
    href += `#${headingSlug(heading2)}`;
  }
  return href;
}
function asString(value) {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : void 0;
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return void 0;
}
function readPublishState(value, publishedFlag, fallback) {
  const explicit = asString(value);
  if (explicit && PUBLISH_STATES.includes(explicit)) {
    return explicit;
  }
  if (typeof publishedFlag === "boolean") {
    return publishedFlag ? "published" : "draft";
  }
  return fallback;
}
function readTags(value) {
  if (value == null) return void 0;
  const raw = Array.isArray(value) ? value : [value];
  const tags = [];
  const rejected = [];
  for (const item of raw) {
    const tag2 = asString(item);
    if (!tag2) continue;
    if (!TAG_PATTERN.test(tag2)) {
      rejected.push(tag2);
      continue;
    }
    tags.push(tag2);
  }
  return { tags, rejected };
}
function truncate(value, max) {
  return value.length <= max ? value : value.slice(0, max);
}
function mimeType(fileName2) {
  const extension = fileName2.split(".").pop()?.toLowerCase() ?? "";
  const table = {
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    gif: "image/gif",
    webp: "image/webp",
    svg: "image/svg+xml",
    bmp: "image/bmp",
    avif: "image/avif",
    mp3: "audio/mpeg",
    mp4: "video/mp4",
    webm: "video/webm",
    pdf: "application/pdf",
    txt: "text/plain",
    md: "text/markdown",
    json: "application/json",
    zip: "application/zip"
  };
  return table[extension] ?? "application/octet-stream";
}
async function sha256Text(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return hex(digest);
}
async function sha256Bytes(bytes) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return hex(digest);
}
function hex(buffer) {
  return Array.from(new Uint8Array(buffer)).map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
var MAX_WIKI_PATH_LENGTH, PUBLISH_STATES, TAG_PATTERN;
var init_paths = __esm({
  "src/content/paths.ts"() {
    "use strict";
    MAX_WIKI_PATH_LENGTH = 255;
    PUBLISH_STATES = ["draft", "published", "scheduled"];
    TAG_PATTERN = /^[\p{L}\p{M}\p{N} ._-]+$/u;
  }
});

// src/types/identity.ts
function parseDocumentIdentity(value) {
  if (!isRecord3(value)) return null;
  const documentId = scalarString(value.documentId);
  const version = scalarString(value.version);
  const pageKey = scalarString(value.pageKey);
  if (!documentId || !version || !pageKey || typeof value.locale !== "string") return null;
  return { documentId, version, locale: value.locale, pageKey };
}
function buildDocumentIdentity(meta, fallbackLocale = "") {
  const path = meta.path?.trim();
  const documentId = meta.documentId?.trim() || (path ? `path:${normalizeWikiPath(path)}` : "");
  if (!documentId) return null;
  const version = meta.versionCode?.trim() || meta.version?.trim() || "1";
  const locale = (meta.locale ?? "").trim() || fallbackLocale.trim();
  const pageKey = meta.pageKey?.trim() || `${documentId}/${version}/${locale}`;
  return { documentId, version, locale, pageKey };
}
function legacyDocumentIdentity(localPath, remotePath) {
  const pageKey = remotePath || localPath;
  return {
    documentId: `legacy:${localPath}`,
    version: "1",
    locale: "",
    pageKey
  };
}
function migrateLegacyFrontmatter(frontmatter) {
  const source = frontmatter ?? {};
  const wiki = isRecord3(source.wiki) ? source.wiki : {};
  const meta = {};
  const path = firstScalar(wiki.path, source.wikiPath);
  const locale = firstScalar(wiki.locale, source.wikiLocale);
  const title = firstScalar(wiki.title, source.wikiTitle, source.title);
  const description = firstScalar(wiki.description, source.wikiDescription, source.description);
  const documentId = firstScalar(wiki.documentId);
  const versionCode = firstScalar(wiki.versionCode);
  const version = versionCode ?? firstScalar(wiki.version);
  const pageKey = firstScalar(wiki.pageKey);
  const owner = firstScalar(wiki.owner, wiki.pageOwner, source.wikiOwner);
  const languageOwner = firstScalar(wiki.languageOwner, wiki.localeOwner, source.wikiLanguageOwner);
  const reviewStatus = firstScalar(wiki.reviewStatus, source.wikiReviewStatus);
  const localeOwners = stringMap(wiki.localeOwners);
  const publishState = firstScalar(wiki.publishState, wiki.status, source.wikiPublishState, source.wikiStatus) ?? publishFlag(source.wikiPublished);
  const tags = firstList(wiki.tags) ?? firstList(source.wikiTags) ?? firstList(source.tags);
  if (path) meta.path = path;
  if (locale) meta.locale = locale;
  if (title) meta.title = title;
  if (description) meta.description = description;
  if (documentId) meta.documentId = documentId;
  if (version) meta.version = version;
  if (pageKey) meta.pageKey = pageKey;
  if (publishState) meta.publishState = publishState;
  if (owner) meta.owner = owner;
  if (languageOwner) meta.languageOwner = languageOwner;
  if (localeOwners) meta.localeOwners = localeOwners;
  if (reviewStatus) meta.reviewStatus = reviewStatus;
  if (tags) meta.tags = tags;
  return meta;
}
function publishFlag(value) {
  if (value === true) return "published";
  if (value === false) return "draft";
  return void 0;
}
function firstScalar(...values) {
  for (const value of values) {
    const text = scalarString(value);
    if (text) return text;
  }
  return void 0;
}
function firstList(...values) {
  for (const value of values) {
    const list2 = stringList(value);
    if (list2) return list2;
  }
  return void 0;
}
function stringList(value) {
  if (value == null) return void 0;
  const raw = Array.isArray(value) ? value : [value];
  const items = raw.map(scalarString).filter((item) => Boolean(item));
  return items.length > 0 ? items : void 0;
}
function scalarString(value) {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : void 0;
  }
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return void 0;
}
function stringMap(value) {
  if (!isRecord3(value)) return void 0;
  const result = {};
  for (const [key, entry] of Object.entries(value)) {
    const text = scalarString(entry);
    if (key.trim() && text) result[key.trim()] = text;
  }
  return Object.keys(result).length > 0 ? result : void 0;
}
function isRecord3(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
var init_identity2 = __esm({
  "src/types/identity.ts"() {
    "use strict";
    init_paths();
  }
});

// src/types/mapping.ts
var DEFAULT_MAPPING_CONFIG;
var init_mapping = __esm({
  "src/types/mapping.ts"() {
    "use strict";
    DEFAULT_MAPPING_CONFIG = {
      schemaVersion: 1,
      strategy: "hybrid",
      documents: [],
      rules: []
    };
  }
});

// src/types/sync.ts
function buildSyncReport(startedAt, ignored, items) {
  return {
    startedAt,
    finishedAt: Date.now(),
    created: count(items, "created"),
    updated: count(items, "updated"),
    skipped: count(items, "skipped"),
    ignored,
    failed: count(items, "error"),
    conflicts: count(items, "conflict"),
    remoteChanged: count(items, "remote-changed"),
    adopted: count(items, "adopted"),
    items
  };
}
function count(items, action) {
  return items.filter((item) => item.action === action).length;
}
var init_sync = __esm({
  "src/types/sync.ts"() {
    "use strict";
  }
});

// src/types/stored.ts
var DEFAULT_SETTINGS, SCHEMA_VERSION;
var init_stored = __esm({
  "src/types/stored.ts"() {
    "use strict";
    DEFAULT_SETTINGS = {
      baseUrl: "https://book.selflove.top",
      apiToken: "",
      siteId: "",
      locale: "",
      publishState: "published",
      assetFolder: "attachments",
      queueServerRender: true,
      requireReviewBeforeVersionPublish: false,
      syncCoreMode: "v2"
    };
    SCHEMA_VERSION = 3;
  }
});

// src/types/documents.ts
var VERSION_STATUSES, LOCALE_PUBLISH_STATUSES, DEFAULT_DOCUMENT_SCHEMA_VERSION, ALLOWED_STATUS_TRANSITIONS;
var init_documents = __esm({
  "src/types/documents.ts"() {
    "use strict";
    VERSION_STATUSES = ["draft", "active", "maintenance", "deprecated", "archived"];
    LOCALE_PUBLISH_STATUSES = ["unpublished", "draft", "published", "failed"];
    DEFAULT_DOCUMENT_SCHEMA_VERSION = 1;
    ALLOWED_STATUS_TRANSITIONS = {
      draft: ["active", "archived"],
      active: ["maintenance", "deprecated", "archived"],
      maintenance: ["active", "deprecated", "archived"],
      deprecated: ["maintenance", "archived"],
      archived: ["deprecated"]
    };
  }
});

// src/types/collaboration.ts
var REVIEW_STATUSES;
var init_collaboration = __esm({
  "src/types/collaboration.ts"() {
    "use strict";
    REVIEW_STATUSES = ["draft", "pending-review", "approved", "rejected", "published"];
  }
});

// src/types/mapping-v2.ts
function isMappingError(value) {
  return typeof value === "object" && value !== null && value.ok === false;
}
var init_mapping_v2 = __esm({
  "src/types/mapping-v2.ts"() {
    "use strict";
  }
});

// src/types/error-codes.ts
function mapMappingErrorToSyncErrorCode(code) {
  switch (code) {
    case "ambiguous":
      return "MAPPING_AMBIGUOUS";
    case "path-escape":
    case "invalid-path":
      return "PATH_OUTSIDE_ROOT";
    case "no-match":
    case "disabled":
    case "site-not-found":
      return "MAPPING_NOT_FOUND";
    case "unclaimed":
      return "IDENTITY_UNRESOLVED";
    default:
      return "MAPPING_NOT_FOUND";
  }
}
function mapVersionGateToSyncErrorCode(code) {
  switch (code) {
    case "downgrade-blocked":
      return "VERSION_DOWNGRADE_BLOCKED";
    case "invalid-local":
    case "invalid-remote":
      return "VERSION_INVALID";
    case "needs-version-initialization":
    case "missing-local":
    case "missing-remote":
      return "VERSION_MISSING";
    case "silent-upgrade-blocked":
      return "VERSION_INVALID";
    case "scope-mismatch":
      return "IDENTITY_COLLISION";
    case "claim-required":
      return "IDENTITY_UNRESOLVED";
    default:
      return "VERSION_INVALID";
  }
}
function inferSyncErrorCodeFromMessage(message) {
  if (!message) return void 0;
  const m = message.toLowerCase();
  if (m.includes("legacypathmismatch")) return "LEGACY_PATH_MISMATCH";
  if (m.includes("versioncode") || m.includes("needsversioninitialization")) return "VERSION_MISSING";
  if (m.includes("downgrade")) return "VERSION_DOWNGRADE_BLOCKED";
  if (m.includes("duplicated")) return "METADATA_BLOCK_DUPLICATED";
  if (m.includes("unsupported") && m.includes("metadata")) return "METADATA_SCHEMA_UNSUPPORTED";
  if (m.includes("metadata") && (m.includes("invalid") || m.includes("parse"))) return "METADATA_PARSE_ERROR";
  if (m.includes("metadata") && m.includes("missing")) return "METADATA_BLOCK_MISSING";
  if (m.includes("ambiguous")) return "MAPPING_AMBIGUOUS";
  if (m.includes("collision") && m.includes("mapping")) return "MAPPING_COLLISION";
  if (m.includes("pathmapper") && m.includes("no-match")) return "MAPPING_NOT_FOUND";
  if (m.includes("conflict") || m.includes("requires resolution")) return "CONFLICT_REQUIRES_RESOLUTION";
  if (m.includes("partial")) return "SYNC_COMMIT_PARTIAL";
  if (m.includes("base") && m.includes("missing")) return "BASE_SNAPSHOT_MISSING";
  if (m.includes("wiki") && m.includes("\u51B2\u7A81")) return "FRONTMATTER_INVALID";
  if (m.includes("frontmatter")) return "FRONTMATTER_INVALID";
  return void 0;
}
var init_error_codes = __esm({
  "src/types/error-codes.ts"() {
    "use strict";
  }
});

// src/types/index.ts
var init_types = __esm({
  "src/types/index.ts"() {
    "use strict";
    init_identity2();
    init_mapping();
    init_sync();
    init_stored();
    init_documents();
    init_collaboration();
    init_mapping_v2();
    init_error_codes();
  }
});

// src/mapping/config.ts
function parseMappingConfig(text) {
  let raw;
  try {
    raw = parse(text);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`wiki-sync config YAML \u65E0\u6CD5\u89E3\u6790\uFF1A${message}`);
  }
  if (raw == null) return { ...DEFAULT_MAPPING_CONFIG, strategy: "same" };
  if (!isRecord4(raw)) throw new Error("wiki-sync config \u5FC5\u987B\u662F\u6620\u5C04");
  const siteId = optionalString2(raw.siteId) ?? optionalString2(raw.site);
  const defaultLocale = optionalString2(raw.defaultLocale) ?? optionalString2(raw.locale);
  const defaultVersion = optionalScalar(raw.defaultVersion) ?? optionalScalar(raw.version);
  const remotePrefix = optionalString2(raw.remotePrefix);
  return {
    schemaVersion: readSchemaVersion(raw.schemaVersion),
    strategy: readStrategy(raw.strategy, "same"),
    ...siteId ? { siteId } : {},
    ...defaultLocale ? { defaultLocale } : {},
    ...defaultVersion ? { defaultVersion } : {},
    ...remotePrefix ? { remotePrefix } : {},
    documents: readDocuments(raw.documents),
    rules: readRules(raw.rules)
  };
}
function readDocuments(value) {
  if (value == null) return [];
  if (!Array.isArray(value)) throw new Error("wiki-sync config \u7684 documents \u5FC5\u987B\u662F\u5217\u8868");
  return value.map((item, index) => readDocument(item, index));
}
function readDocument(value, index) {
  if (!isRecord4(value)) throw new Error(`wiki-sync config \u7B2C ${index + 1} \u4E2A documents \u9879\u4E0D\u662F\u6620\u5C04`);
  const localRoot = optionalString2(value.localRoot);
  if (!localRoot) throw new Error(`wiki-sync config \u7B2C ${index + 1} \u4E2A documents \u9879\u7F3A\u5C11 localRoot`);
  const document2 = { localRoot };
  if (value.strategy != null && value.strategy !== "") {
    document2.strategy = readStrategy(value.strategy);
  }
  const siteId = optionalString2(value.siteId) ?? optionalString2(value.site);
  const locale = optionalString2(value.locale);
  const version = optionalScalar(value.version);
  const remoteRoot = optionalString2(value.remoteRoot);
  if (siteId) document2.siteId = siteId;
  if (locale) document2.locale = locale;
  if (version) document2.version = version;
  if (remoteRoot) document2.remoteRoot = remoteRoot;
  return document2;
}
function readRules(value) {
  if (value == null) return [];
  if (!Array.isArray(value)) throw new Error("wiki-sync config \u7684 rules \u5FC5\u987B\u662F\u5217\u8868");
  return value.map((item, index) => readRule(item, index));
}
function readRule(value, index) {
  if (!isRecord4(value)) throw new Error(`wiki-sync config \u7B2C ${index + 1} \u6761\u89C4\u5219\u4E0D\u662F\u6620\u5C04`);
  const match = optionalString2(value.match);
  if (!match) throw new Error(`wiki-sync config \u7B2C ${index + 1} \u6761\u89C4\u5219\u7F3A\u5C11 match`);
  if (value.strategy == null) throw new Error(`wiki-sync config \u7B2C ${index + 1} \u6761\u89C4\u5219\u7F3A\u5C11 strategy`);
  const rule = { match, strategy: readStrategy(value.strategy) };
  const siteId = optionalString2(value.siteId) ?? optionalString2(value.site);
  const locale = optionalString2(value.locale);
  const version = optionalScalar(value.version);
  const remotePrefix = optionalString2(value.remotePrefix);
  if (siteId) rule.siteId = siteId;
  if (locale) rule.locale = locale;
  if (version) rule.version = version;
  if (remotePrefix) rule.remotePrefix = remotePrefix;
  return rule;
}
function readStrategy(value, fallback) {
  if ((value == null || value === "") && fallback) return fallback;
  const text = typeof value === "string" ? value.trim() : "";
  if (STRATEGIES.has(text)) return text;
  throw new Error(`wiki-sync config \u7684 strategy \u53EA\u80FD\u662F same\u3001separate \u6216 hybrid`);
}
function readSchemaVersion(value) {
  if (value == null || value === "") return 1;
  if (typeof value === "number" && Number.isInteger(value) && value > 0) return value;
  if (typeof value === "string" && /^\d+$/.test(value.trim())) {
    const parsed = Number(value.trim());
    if (parsed > 0) return parsed;
  }
  throw new Error("wiki-sync config \u7684 schemaVersion \u5FC5\u987B\u662F\u6B63\u6574\u6570");
}
function optionalString2(value) {
  if (typeof value !== "string") return void 0;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : void 0;
}
function optionalScalar(value) {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return optionalString2(value);
}
function isRecord4(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
var STRATEGIES;
var init_config = __esm({
  "src/mapping/config.ts"() {
    "use strict";
    init_browser();
    init_types();
    STRATEGIES = /* @__PURE__ */ new Set(["same", "separate", "hybrid"]);
  }
});

// src/mapping/vault.ts
async function loadVaultMappingConfig(adapter) {
  for (const path of MAPPING_CONFIG_PATHS) {
    try {
      if (!await adapter.exists(path)) continue;
    } catch {
      continue;
    }
    try {
      const text = await adapter.read(path);
      return { config: parseMappingConfig(text), path, found: true };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { config: { ...DEFAULT_MAPPING_CONFIG }, path, found: true, error: message };
    }
  }
  return { config: { ...DEFAULT_MAPPING_CONFIG }, path: null, found: false };
}
function applyMappingDefaults(config, defaults) {
  return {
    ...config,
    siteId: config.siteId || defaults.siteId?.trim() || void 0,
    defaultLocale: config.defaultLocale || defaults.locale?.trim() || void 0,
    defaultVersion: config.defaultVersion || defaults.version?.trim() || void 0
  };
}
var MAPPING_CONFIG_PATHS;
var init_vault = __esm({
  "src/mapping/vault.ts"() {
    "use strict";
    init_types();
    init_config();
    MAPPING_CONFIG_PATHS = [".wiki-sync/config.yaml", ".wiki-sync/config.yml"];
  }
});

// src/storage/mapping-config-store.ts
var MAPPING_SNAPSHOT_PATH, MappingConfigStore;
var init_mapping_config_store = __esm({
  "src/storage/mapping-config-store.ts"() {
    "use strict";
    init_mapping_migration();
    init_config();
    init_mapping_config_v2();
    init_vault();
    MAPPING_SNAPSHOT_PATH = ".wiki-sync/mapping-migration-snapshot.json";
    MappingConfigStore = class {
      constructor(adapter, defaults) {
        this.adapter = adapter;
        this.defaults = defaults;
        this.lastGoodYaml = null;
        this.lastGoodConfig = null;
        this.path = MAPPING_CONFIG_PATHS[0];
      }
      getLastGood() {
        return this.lastGoodConfig;
      }
      getSnapshot() {
        return this.snapshot;
      }
      async load() {
        let text = "";
        let foundPath = this.path;
        for (const candidate of MAPPING_CONFIG_PATHS) {
          if (await this.adapter.exists(candidate)) {
            text = await this.adapter.read(candidate);
            foundPath = candidate;
            break;
          }
        }
        this.path = foundPath;
        if (await this.adapter.exists(MAPPING_SNAPSHOT_PATH)) {
          try {
            const raw = JSON.parse(await this.adapter.read(MAPPING_SNAPSHOT_PATH));
            if (raw && typeof raw.rawYaml === "string") this.snapshot = raw;
          } catch {
          }
        }
        if (!text.trim()) {
          return { config: null, path: this.path, lastGoodYaml: this.lastGoodYaml, snapshot: this.snapshot };
        }
        const ensured = ensureMappingConfigV2FromYaml(text, {
          ...this.defaults,
          parseV1: parseMappingConfig
        });
        if (!ensured.ok || !ensured.config) {
          return {
            config: this.lastGoodConfig,
            path: this.path,
            lastGoodYaml: this.lastGoodYaml,
            lastError: ensured.message,
            snapshot: this.snapshot
          };
        }
        this.lastGoodYaml = text;
        this.lastGoodConfig = ensured.config;
        if (!ensured.alreadyV2 && ensured.snapshot) {
          this.snapshot = ensured.snapshot;
          await this.persistSnapshot(ensured.snapshot);
        }
        return {
          config: ensured.config,
          path: this.path,
          lastGoodYaml: this.lastGoodYaml,
          snapshot: this.snapshot
        };
      }
      /**
       * Validate then write. Illegal config does not overwrite lastGood on disk.
       */
      async save(config) {
        try {
          const yaml = serializeMappingConfigV2(config);
          parseMappingConfigV2(yaml);
          await this.adapter.write(this.path, yaml);
          this.lastGoodYaml = yaml;
          this.lastGoodConfig = config;
          return { ok: true, yaml };
        } catch (error) {
          return { ok: false, error: error instanceof Error ? error.message : String(error) };
        }
      }
      async saveMigratedFromYaml(yamlText) {
        const ensured = ensureMappingConfigV2FromYaml(yamlText, {
          ...this.defaults,
          parseV1: parseMappingConfig
        });
        if (!ensured.ok || !ensured.config) {
          return { ok: false, error: ensured.message || "migration failed" };
        }
        if (ensured.snapshot) {
          this.snapshot = ensured.snapshot;
          await this.persistSnapshot(ensured.snapshot);
        }
        const saved = await this.save(ensured.config);
        if (!saved.ok) return { ok: false, error: saved.error };
        return { ok: true, config: ensured.config };
      }
      async rollback() {
        if (!this.snapshot) return { ok: false, error: "no migration snapshot to rollback" };
        const yaml = rollbackMappingMigration(this.snapshot);
        await this.adapter.write(this.path, yaml);
        this.lastGoodYaml = yaml;
        const ensured = ensureMappingConfigV2FromYaml(yaml, {
          ...this.defaults,
          parseV1: parseMappingConfig
        });
        this.lastGoodConfig = ensured.ok && ensured.config ? ensured.config : null;
        return { ok: true, yaml };
      }
      async persistSnapshot(snapshot) {
        await this.adapter.write(MAPPING_SNAPSHOT_PATH, JSON.stringify(snapshot, null, 2) + "\n");
      }
    };
  }
});

// src/metadata/wiki-properties.ts
function isRecord5(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function scalarString2(value) {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : void 0;
  }
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return void 0;
}
function normalizePublishState(value) {
  if (typeof value !== "string") return void 0;
  const text = value.trim().toLowerCase();
  if (PUBLISH_STATES2.has(text)) return text;
  return void 0;
}
function parseWikiPluginProperties(wiki) {
  const diagnostics = [];
  const unknown = {};
  const properties = {};
  const documentId = scalarString2(wiki.documentId);
  const versionCode = scalarString2(wiki.versionCode) ?? void 0;
  const legacyVersion = scalarString2(wiki.version);
  const locale = scalarString2(wiki.locale);
  const publishState = normalizePublishState(wiki.publishState) ?? normalizePublishState(wiki.status);
  if (documentId) properties.documentId = documentId;
  if (versionCode) properties.versionCode = versionCode;
  else if (legacyVersion) {
    properties.versionCode = legacyVersion;
  }
  if (locale) properties.locale = locale;
  if (publishState) properties.publishState = publishState;
  const path = scalarString2(wiki.path);
  const title = scalarString2(wiki.title);
  if (path) properties.legacyPath = path;
  if (title) properties.legacyTitle = title;
  for (const [key, value] of Object.entries(wiki)) {
    if (PLUGIN_WIKI_KEYS.includes(key)) continue;
    unknown[key] = value;
  }
  const nestedPublish = normalizePublishState(wiki.publishState);
  const nestedStatus = normalizePublishState(wiki.status);
  if (nestedPublish && nestedStatus && nestedPublish !== nestedStatus) {
    diagnostics.push({
      code: "wiki-field-conflict",
      message: `wiki.publishState=${nestedPublish} conflicts with wiki.status=${nestedStatus}`,
      path: "wiki.publishState"
    });
  }
  return { properties, unknown, diagnostics };
}
function extractLegacyFields(frontmatter) {
  const legacy = {};
  for (const key of LEGACY_FRONTMATTER_KEYS) {
    if (key in frontmatter) legacy[key] = frontmatter[key];
  }
  return legacy;
}
function applyLegacyReads(properties, legacy) {
  const diagnostics = [];
  const next = { ...properties };
  const legacyPath = scalarString2(legacy.wikiPath);
  const legacyTitle = scalarString2(legacy.wikiTitle);
  const legacyLocale = scalarString2(legacy.wikiLocale);
  const legacyPublish = normalizePublishState(legacy.wikiPublishState) ?? normalizePublishState(legacy.wikiStatus) ?? (legacy.wikiPublished === true ? "published" : legacy.wikiPublished === false ? "draft" : void 0);
  if (legacyPath || legacyTitle || legacyLocale || legacyPublish) {
    diagnostics.push({
      code: "legacy-field-present",
      message: "legacy wikiPath/wikiTitle/wikiLocale/wikiPublishState fields detected; compatibility read only"
    });
  }
  if (legacyPath) {
    if (next.legacyPath && next.legacyPath !== legacyPath) {
      diagnostics.push({
        code: "wiki-field-conflict",
        message: `wiki.path=${next.legacyPath} conflicts with wikiPath=${legacyPath}`,
        path: "wikiPath"
      });
    } else if (!next.legacyPath) {
      next.legacyPath = legacyPath;
    }
  }
  if (legacyTitle) {
    if (next.legacyTitle && next.legacyTitle !== legacyTitle) {
      diagnostics.push({
        code: "wiki-field-conflict",
        message: `wiki.title=${next.legacyTitle} conflicts with wikiTitle=${legacyTitle}`,
        path: "wikiTitle"
      });
    } else if (!next.legacyTitle) {
      next.legacyTitle = legacyTitle;
    }
  }
  if (legacyLocale && !next.locale) next.locale = legacyLocale;
  if (legacyPublish && !next.publishState) next.publishState = legacyPublish;
  if (legacyLocale && next.locale && legacyLocale !== next.locale) {
    diagnostics.push({
      code: "wiki-field-conflict",
      message: `wiki.locale=${next.locale} conflicts with wikiLocale=${legacyLocale}`,
      path: "wikiLocale"
    });
  }
  if (legacyPublish && next.publishState && legacyPublish !== next.publishState) {
    diagnostics.push({
      code: "wiki-field-conflict",
      message: `wiki.publishState=${next.publishState} conflicts with legacy=${legacyPublish}`,
      path: "wikiPublishState"
    });
  }
  return { properties: next, diagnostics };
}
function toWritableWikiObject(properties, unknown = {}, options2 = {}) {
  const wiki = { ...unknown };
  if (properties.documentId) wiki.documentId = properties.documentId;
  if (properties.versionCode) wiki.versionCode = properties.versionCode;
  if (properties.locale) wiki.locale = properties.locale;
  if (properties.publishState) wiki.publishState = properties.publishState;
  if (options2.includeLegacyPathTitle) {
    if (properties.legacyPath) wiki.path = properties.legacyPath;
    if (properties.legacyTitle) wiki.title = properties.legacyTitle;
  }
  return wiki;
}
var PUBLISH_STATES2, LEGACY_FRONTMATTER_KEYS, PLUGIN_WIKI_KEYS;
var init_wiki_properties = __esm({
  "src/metadata/wiki-properties.ts"() {
    "use strict";
    PUBLISH_STATES2 = /* @__PURE__ */ new Set(["published", "drop", "draft", "scheduled"]);
    LEGACY_FRONTMATTER_KEYS = [
      "wikiPath",
      "wikiTitle",
      "wikiLocale",
      "wikiDescription",
      "wikiPublishState",
      "wikiStatus",
      "wikiPublished",
      "wikiTags",
      "wikiOwner",
      "wikiLanguageOwner",
      "wikiReviewStatus"
    ];
    PLUGIN_WIKI_KEYS = [
      "documentId",
      "versionCode",
      "locale",
      "publishState",
      // retained for read/compat; new docs should not require path/title
      "path",
      "title",
      "version",
      "pageKey",
      "status",
      "description",
      "tags",
      "owner",
      "languageOwner",
      "localeOwner",
      "localeOwners",
      "reviewStatus",
      "pageOwner"
    ];
  }
});

// src/metadata/frontmatter-parser.ts
function splitFrontmatter(markdown) {
  const match = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n)?/);
  if (!match) return { data: void 0, body: markdown, fenceMatched: false };
  try {
    const parsed = parse(match[1]);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return {
        data: parsed,
        body: markdown.slice(match[0].length),
        fenceMatched: true
      };
    }
    return {
      data: void 0,
      body: markdown.slice(match[0].length),
      fenceMatched: true,
      yamlError: "frontmatter YAML root must be a mapping"
    };
  } catch (error) {
    return {
      data: void 0,
      body: markdown.slice(match[0].length),
      fenceMatched: true,
      yamlError: error instanceof Error ? error.message : String(error)
    };
  }
}
function classifyFrontmatter(markdown) {
  const diagnostics = [];
  const split = splitFrontmatter(markdown);
  if (!split.fenceMatched) {
    diagnostics.push({ code: "missing-frontmatter", message: "no YAML frontmatter fence" });
    return {
      hasFrontmatter: false,
      wiki: {},
      wikiUnknown: {},
      obsidian: {},
      legacy: {},
      body: split.body,
      diagnostics,
      wikiConflict: false
    };
  }
  if (split.yamlError || !split.data) {
    diagnostics.push({
      code: "invalid-frontmatter-yaml",
      message: split.yamlError || "frontmatter could not be parsed"
    });
    return {
      hasFrontmatter: true,
      wiki: {},
      wikiUnknown: {},
      obsidian: {},
      legacy: {},
      body: split.body,
      diagnostics,
      wikiConflict: true
    };
  }
  const raw = split.data;
  const legacy = extractLegacyFields(raw);
  let wikiConflict = false;
  let wiki = {};
  let wikiUnknown = {};
  if (raw.wiki === void 0 || raw.wiki === null) {
  } else if (!isRecord5(raw.wiki)) {
    wikiConflict = true;
    diagnostics.push({
      code: "wiki-not-object",
      message: "wiki frontmatter field is not an object; refusing to overwrite",
      path: "wiki"
    });
  } else {
    const parsed = parseWikiPluginProperties(raw.wiki);
    wiki = parsed.properties;
    wikiUnknown = parsed.unknown;
    diagnostics.push(...parsed.diagnostics);
    if (parsed.diagnostics.some((d) => d.code === "wiki-field-conflict")) {
      wikiConflict = true;
    }
  }
  const legacyApplied = applyLegacyReads(wiki, legacy);
  wiki = legacyApplied.properties;
  diagnostics.push(...legacyApplied.diagnostics);
  if (legacyApplied.diagnostics.some((d) => d.code === "wiki-field-conflict")) {
    wikiConflict = true;
  }
  const obsidian = {};
  const legacyKeySet = new Set(LEGACY_FRONTMATTER_KEYS);
  for (const [key, value] of Object.entries(raw)) {
    if (key === "wiki") continue;
    if (legacyKeySet.has(key)) continue;
    obsidian[key] = value;
  }
  return {
    hasFrontmatter: true,
    wiki,
    wikiUnknown,
    obsidian,
    legacy,
    body: split.body,
    rawFrontmatter: raw,
    diagnostics,
    wikiConflict
  };
}
var init_frontmatter_parser = __esm({
  "src/metadata/frontmatter-parser.ts"() {
    "use strict";
    init_browser();
    init_wiki_properties();
  }
});

// src/metadata/metadata-migration.ts
function planPluginPropertyFill(classified, input = { remote: {} }) {
  const diagnostics = [...classified.diagnostics];
  const flags = {
    needsVersionInitialization: false,
    needsDocumentId: false,
    legacyPathMismatch: false,
    wikiNamespaceConflict: classified.wikiConflict,
    requiresConfirmation: false
  };
  if (classified.wikiConflict) {
    flags.requiresConfirmation = true;
    diagnostics.push({
      code: "wiki-namespace-conflict",
      message: "wiki namespace is conflicted or invalid; manual confirmation required"
    });
    return {
      wiki: { ...classified.wiki },
      wikiUnknown: { ...classified.wikiUnknown },
      diagnostics,
      flags,
      canAutoWrite: false
    };
  }
  const wiki = { ...classified.wiki };
  const remote = input.remote;
  if (!wiki.documentId) {
    const fromRemote = scalarString2(remote.documentId);
    const fromDefault = scalarString2(input.defaults?.documentId);
    if (fromRemote) wiki.documentId = fromRemote;
    else if (fromDefault) wiki.documentId = fromDefault;
    else {
      flags.needsDocumentId = true;
      diagnostics.push({
        code: "needs-document-id",
        message: "documentId is missing; page needs claim/initialization"
      });
    }
  }
  if (!wiki.versionCode) {
    const fromRemote = scalarString2(remote.versionCode);
    if (fromRemote) {
      wiki.versionCode = fromRemote;
    } else {
      flags.needsVersionInitialization = true;
      diagnostics.push({
        code: "needs-version-initialization",
        message: "versionCode is missing; refusing to forge a default version"
      });
    }
  }
  if (!wiki.locale) {
    wiki.locale = scalarString2(remote.locale) || scalarString2(input.defaults?.locale) || void 0;
  }
  if (!wiki.publishState) {
    wiki.publishState = remote.publishState || input.defaults?.publishState || "published";
  }
  const legacyPath = wiki.legacyPath;
  const mapped = input.mappedRemotePath?.trim();
  if (legacyPath && mapped) {
    const a = normalizePathCompare(legacyPath);
    const b = normalizePathCompare(mapped);
    if (a !== b) {
      flags.legacyPathMismatch = true;
      flags.requiresConfirmation = true;
      diagnostics.push({
        code: "legacy-path-mismatch",
        message: `legacy path ${legacyPath} does not match mapped path ${mapped}`,
        path: "wikiPath"
      });
    }
  }
  if (flags.needsDocumentId || flags.needsVersionInitialization) {
  }
  const canAutoWrite = !flags.wikiNamespaceConflict && !flags.requiresConfirmation;
  return {
    wiki,
    wikiUnknown: { ...classified.wikiUnknown },
    diagnostics,
    flags: {
      ...flags,
      // confirmation also when version/document missing for first-time remote claim UIs
      requiresConfirmation: flags.requiresConfirmation || flags.legacyPathMismatch || flags.wikiNamespaceConflict
    },
    canAutoWrite
  };
}
function planPluginPropertyFillFromMarkdown(markdown, input) {
  return planPluginPropertyFill(classifyFrontmatter(markdown), input);
}
function applyPluginPropertyFill(markdown, fill) {
  if (!fill.canAutoWrite || fill.flags.wikiNamespaceConflict) {
    return { ok: false, reason: "fill requires confirmation or wiki conflict" };
  }
  const classified = classifyFrontmatter(markdown);
  if (classified.wikiConflict || !classified.rawFrontmatter) {
    if (classified.wikiConflict) {
      return { ok: false, reason: "wiki conflict" };
    }
  }
  const writable = { ...fill.wiki };
  if (fill.flags.needsVersionInitialization) {
    delete writable.versionCode;
  }
  const data = {
    ...classified.rawFrontmatter ?? {}
  };
  for (const [key, value] of Object.entries(classified.obsidian)) {
    data[key] = value;
  }
  for (const [key, value] of Object.entries(classified.legacy)) {
    data[key] = value;
  }
  data.wiki = toWritableWikiObject(writable, fill.wikiUnknown, {
    includeLegacyPathTitle: false
  });
  const body = classified.body.replace(/^\r?\n/, "");
  return { ok: true, markdown: `---
${stringify3(data).trim()}
---
${body}` };
}
function normalizePathCompare(path) {
  return path.trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "").replace(/\/{2,}/g, "/");
}
var init_metadata_migration = __esm({
  "src/metadata/metadata-migration.ts"() {
    "use strict";
    init_frontmatter_parser();
    init_wiki_properties();
    init_browser();
  }
});

// src/mapping/page-key.ts
function buildPageKey(siteId, remotePath, locale) {
  const site = siteId.trim();
  const path = remotePath.trim() || "/";
  const loc = locale.trim();
  return `${site}:${path}:${loc}`;
}
var init_page_key = __esm({
  "src/mapping/page-key.ts"() {
    "use strict";
  }
});

// src/mapping/path-mapper.ts
function pickLongest(candidates, keyFn) {
  let bestLen = -1;
  const winners = [];
  for (const mapping of candidates) {
    let key;
    try {
      key = keyFn(mapping);
    } catch {
      continue;
    }
    const len = key.length;
    if (len > bestLen) {
      bestLen = len;
      winners.length = 0;
      winners.push(mapping);
    } else if (len === bestLen) {
      winners.push(mapping);
    }
  }
  if (winners.length === 0) {
    return { ok: false, code: "no-match", message: "no valid mapping candidate" };
  }
  if (winners.length > 1) {
    return {
      ok: false,
      code: "ambiguous",
      message: `ambiguous mapping among: ${winners.map((w) => w.mappingId).join(", ")}`,
      candidates: winners.map((w) => w.mappingId)
    };
  }
  return { ok: true, mapping: winners[0] };
}
function pathError(code, error) {
  const message = error instanceof PathNormalizeError || error instanceof Error ? error.message : String(error);
  if (message.includes("..")) return { ok: false, code: "path-escape", message };
  return { ok: false, code, message };
}
var ConfigPathMapper;
var init_path_mapper = __esm({
  "src/mapping/path-mapper.ts"() {
    "use strict";
    init_page_key();
    init_path_normalizer();
    init_mapping_validator();
    init_mapping_v2();
    ConfigPathMapper = class {
      constructor(mappings) {
        this.mappings = mappings.slice();
      }
      validateMappings(mappings) {
        return validateMappingDefinitions(mappings);
      }
      resolveLocal(localPath, siteId) {
        let normalizedLocal;
        try {
          normalizedLocal = normalizeLocalPath(localPath);
        } catch (error) {
          return pathError("invalid-path", error);
        }
        const candidates = this.enabledMappings(siteId).filter((mapping2) => {
          try {
            const root = normalizeLocalPath(mapping2.localRoot);
            return normalizedLocal === root || normalizedLocal.startsWith(`${root}/`);
          } catch {
            return false;
          }
        });
        if (candidates.length === 0) {
          return { ok: false, code: "no-match", message: `no mapping for local path: ${normalizedLocal}` };
        }
        const best = pickLongest(candidates, (m) => normalizeLocalPath(m.localRoot));
        if (!best.ok) return best;
        const mapping = best.mapping;
        const localRoot = normalizeLocalPath(mapping.localRoot);
        const relative = normalizedLocal === localRoot ? "" : normalizedLocal.slice(localRoot.length + 1);
        if (!relative.toLowerCase().endsWith(".md")) {
          return { ok: false, code: "invalid-path", message: `local path must be a markdown file: ${normalizedLocal}` };
        }
        let remoteRoot;
        let relativeRemote;
        try {
          remoteRoot = normalizeRemotePath(mapping.remoteRoot);
          relativeRemote = toRemotePagePath(relative);
        } catch (error) {
          return pathError("invalid-path", error);
        }
        const remotePath = remoteRoot === "/" ? `/${relativeRemote}` : `${remoteRoot}/${relativeRemote}`;
        const locale = mapping.locale?.trim() || "";
        return {
          siteId: mapping.siteId,
          mappingId: mapping.mappingId,
          localPath: normalizedLocal,
          remotePath: normalizeRemotePath(remotePath),
          relativePath: relative,
          pageKey: buildPageKey(mapping.siteId, normalizeRemotePath(remotePath), locale),
          locale
        };
      }
      resolveRemote(remotePath, siteId) {
        if (!siteId?.trim()) {
          return { ok: false, code: "site-not-found", message: "siteId is required for remote resolve" };
        }
        let normalizedRemote;
        try {
          normalizedRemote = normalizeRemotePath(remotePath);
        } catch (error) {
          return pathError("invalid-path", error);
        }
        const candidates = this.enabledMappings(siteId).filter((mapping2) => {
          try {
            const root = normalizeRemotePath(mapping2.remoteRoot);
            if (root === "/") return normalizedRemote !== "/";
            return normalizedRemote === root || normalizedRemote.startsWith(`${root}/`);
          } catch {
            return false;
          }
        });
        if (candidates.length === 0) {
          return {
            ok: false,
            code: "no-match",
            message: `no mapping for remote path: ${normalizedRemote} on site ${siteId}`
          };
        }
        const best = pickLongest(candidates, (m) => {
          const root = normalizeRemotePath(m.remoteRoot);
          return root === "/" ? "" : root.slice(1);
        });
        if (!best.ok) return best;
        const mapping = best.mapping;
        const remoteRoot = normalizeRemotePath(mapping.remoteRoot);
        const relativeRemote = remoteRoot === "/" ? normalizedRemote.replace(/^\//, "") : normalizedRemote.slice(remoteRoot.length).replace(/^\//, "");
        if (!relativeRemote) {
          return { ok: false, code: "invalid-path", message: "remote path equals mapping root; need a page path" };
        }
        let relativeLocal;
        let localRoot;
        try {
          relativeLocal = toLocalMarkdownPath(relativeRemote);
          localRoot = normalizeLocalPath(mapping.localRoot);
        } catch (error) {
          return pathError("invalid-path", error);
        }
        const localPath = `${localRoot}/${relativeLocal}`;
        const locale = mapping.locale?.trim() || "";
        return {
          siteId: mapping.siteId,
          mappingId: mapping.mappingId,
          localPath,
          remotePath: normalizedRemote,
          relativePath: relativeLocal,
          pageKey: buildPageKey(mapping.siteId, normalizedRemote, locale),
          locale
        };
      }
      enabledMappings(siteId) {
        return this.mappings.filter((m) => {
          if (!m.enabled) return false;
          if (siteId && m.siteId !== siteId) return false;
          return true;
        });
      }
    };
  }
});

// src/metadata/frontmatter-migration-preview.ts
function previewFrontmatterMigration(input) {
  const items = [];
  for (const file of input.files) {
    items.push(previewOne(file.localPath, file.markdown, input.pathMapper, input.siteId, input.defaults));
  }
  return {
    items,
    migratable: items.filter((i) => i.action === "migrate").length,
    confirmRequired: items.filter((i) => i.action === "confirm-required").length,
    blocked: items.filter((i) => i.action === "blocked").length
  };
}
function previewOne(localPath, markdown, pathMapper, siteId, defaults) {
  const classified = classifyFrontmatter(markdown);
  let mappedRemotePath;
  if (pathMapper) {
    const resolved = pathMapper.resolveLocal(localPath, siteId);
    if (!isMappingError(resolved)) mappedRemotePath = resolved.remotePath;
  }
  const fill = planPluginPropertyFill(classified, {
    mappedRemotePath,
    remote: {},
    defaults
  });
  const changes = [];
  if (!classified.wiki.documentId && fill.wiki.documentId) {
    changes.push({ field: "wiki.documentId", to: fill.wiki.documentId });
  }
  if (!classified.wiki.locale && fill.wiki.locale) {
    changes.push({ field: "wiki.locale", from: classified.wiki.locale, to: fill.wiki.locale });
  }
  if (!classified.wiki.publishState && fill.wiki.publishState) {
    changes.push({ field: "wiki.publishState", to: fill.wiki.publishState });
  }
  if (fill.flags.legacyPathMismatch) {
    changes.push({
      field: "path",
      from: fill.wiki.legacyPath,
      to: mappedRemotePath
    });
  }
  const diagnostics = fill.diagnostics.map((d) => d.message);
  if (classified.wikiConflict || fill.flags.wikiNamespaceConflict) {
    return {
      localPath,
      action: "blocked",
      mappedRemotePath,
      legacyPath: fill.wiki.legacyPath,
      legacyTitle: fill.wiki.legacyTitle,
      suggestedWiki: fill.wiki,
      diagnostics,
      requiresConfirmation: true,
      changes
    };
  }
  if (fill.flags.requiresConfirmation || fill.flags.legacyPathMismatch) {
    return {
      localPath,
      action: "confirm-required",
      mappedRemotePath,
      legacyPath: fill.wiki.legacyPath,
      legacyTitle: fill.wiki.legacyTitle,
      suggestedWiki: fill.wiki,
      diagnostics,
      requiresConfirmation: true,
      changes
    };
  }
  if (changes.length === 0 && !fill.flags.needsVersionInitialization && classified.wiki.documentId) {
    return {
      localPath,
      action: "skip",
      mappedRemotePath,
      legacyPath: fill.wiki.legacyPath,
      legacyTitle: fill.wiki.legacyTitle,
      suggestedWiki: fill.wiki,
      diagnostics,
      requiresConfirmation: false,
      changes
    };
  }
  return {
    localPath,
    action: "migrate",
    mappedRemotePath,
    legacyPath: fill.wiki.legacyPath,
    legacyTitle: fill.wiki.legacyTitle,
    suggestedWiki: fill.wiki,
    diagnostics,
    requiresConfirmation: false,
    changes
  };
}
function applyFrontmatterMigration(input) {
  const classified = classifyFrontmatter(input.markdown);
  if (classified.wikiConflict) {
    return { ok: false, reason: "wiki namespace conflict; refusing migration write" };
  }
  const fill = planPluginPropertyFill(classified, {
    mappedRemotePath: input.mappedRemotePath,
    remote: {},
    defaults: input.defaults
  });
  if (fill.flags.wikiNamespaceConflict) {
    return { ok: false, reason: "wiki namespace conflict" };
  }
  if (fill.flags.requiresConfirmation && !input.confirm) {
    return { ok: false, reason: "confirmation required before applying migration" };
  }
  const writable = { ...fill.wiki };
  if (fill.flags.needsVersionInitialization) {
    delete writable.versionCode;
  }
  const data = { ...classified.rawFrontmatter ?? {} };
  for (const [key, value] of Object.entries(classified.obsidian)) {
    data[key] = value;
  }
  if (input.deleteLegacyFields) {
    for (const key of Object.keys(classified.legacy)) {
      delete data[key];
    }
  } else {
    for (const [key, value] of Object.entries(classified.legacy)) {
      data[key] = value;
    }
  }
  data.wiki = toWritableWikiObject(writable, fill.wikiUnknown, { includeLegacyPathTitle: false });
  const body = classified.body.replace(/^\r?\n/, "");
  return {
    ok: true,
    markdown: `---
${stringify3(data).trim()}
---
${body}`,
    classified
  };
}
var init_frontmatter_migration_preview = __esm({
  "src/metadata/frontmatter-migration-preview.ts"() {
    "use strict";
    init_browser();
    init_frontmatter_parser();
    init_metadata_migration();
    init_wiki_properties();
    init_path_mapper();
  }
});

// src/ui/migration/frontmatter-migration-modal.ts
var import_obsidian4, FrontmatterMigrationModal;
var init_frontmatter_migration_modal = __esm({
  "src/ui/migration/frontmatter-migration-modal.ts"() {
    "use strict";
    import_obsidian4 = require("obsidian");
    init_frontmatter_migration_preview();
    FrontmatterMigrationModal = class extends import_obsidian4.Modal {
      constructor(host) {
        super(host.app);
        this.host = host;
        this.items = [];
        this.selected = /* @__PURE__ */ new Set();
      }
      async onOpen() {
        this.titleEl.setText("Frontmatter \u8FC1\u79FB\u9884\u89C8");
        this.contentEl.empty();
        this.contentEl.createEl("p", {
          cls: "wiki-sync-muted",
          text: "\u5C55\u793A\u65E7\u5B57\u6BB5\u3001\u6620\u5C04\u8DEF\u5F84\u5DEE\u5F02\u4E0E\u51B2\u7A81\u3002\u4E0D\u4F1A\u9ED8\u8BA4\u5220\u9664\u65E7\u5B57\u6BB5\uFF1B\u51B2\u7A81\u9879\u9700\u52FE\u9009\u5E76\u786E\u8BA4\u540E\u624D\u5199\u5165\u3002"
        });
        const status = this.contentEl.createEl("p", { text: "\u626B\u63CF\u4E2D\u2026" });
        try {
          await this.scan();
          status.setText(
            `\u5171 ${this.items.length} \u7BC7 \xB7 \u53EF\u8FC1\u79FB ${this.items.filter((i) => i.action === "migrate").length} \xB7 \u9700\u786E\u8BA4 ${this.items.filter((i) => i.action === "confirm-required").length} \xB7 \u963B\u585E ${this.items.filter((i) => i.action === "blocked").length}`
          );
          this.renderList();
          this.renderActions(status);
        } catch (error) {
          status.setText(error instanceof Error ? error.message : String(error));
        }
      }
      async scan() {
        const files = this.host.app.vault.getMarkdownFiles();
        const payloads = [];
        for (const file of files) {
          payloads.push({ localPath: file.path, markdown: await this.host.app.vault.read(file) });
        }
        const preview = previewFrontmatterMigration({
          files: payloads,
          pathMapper: this.host.pathMapper,
          siteId: this.host.siteId,
          defaults: { publishState: "published", locale: void 0 }
        });
        this.items = preview.items.filter((i) => i.action !== "skip");
        this.selected.clear();
        for (const item of this.items) {
          if (item.action === "migrate" || item.action === "confirm-required") {
            this.selected.add(item.localPath);
          }
        }
      }
      renderList() {
        const wrap = this.contentEl.createDiv({ cls: "wiki-sync-migration-list" });
        if (!this.items.length) {
          wrap.createEl("p", { text: "\u6CA1\u6709\u9700\u8981\u8FC1\u79FB\u786E\u8BA4\u7684\u65E7\u5B57\u6BB5\u3002" });
          return;
        }
        for (const item of this.items) {
          const row = wrap.createDiv({ cls: "wiki-sync-migration-row" });
          const changeText = item.changes.map((c) => `${c.field}: ${JSON.stringify(c.from)} \u2192 ${JSON.stringify(c.to)}`).join("; ");
          new import_obsidian4.Setting(row).setName(`${item.localPath} [${item.action}]`).setDesc(
            [
              item.legacyPath ? `\u65E7\u8DEF\u5F84 ${item.legacyPath}` : "",
              item.mappedRemotePath ? `\u6620\u5C04 ${item.mappedRemotePath}` : "",
              changeText,
              item.diagnostics.join("; ")
            ].filter(Boolean).join(" \xB7 ")
          ).addToggle(
            (t) => t.setValue(this.selected.has(item.localPath)).setDisabled(item.action === "blocked").onChange((v) => {
              if (v) this.selected.add(item.localPath);
              else this.selected.delete(item.localPath);
            })
          );
        }
      }
      renderActions(status) {
        new import_obsidian4.Setting(this.contentEl).addButton(
          (b) => b.setButtonText("\u5BF9\u9009\u4E2D\u9879\u6267\u884C\uFF08\u542B\u786E\u8BA4\u51B2\u7A81\uFF09").setCta().onClick(() => void this.applySelected(status))
        ).addButton((b) => b.setButtonText("\u5173\u95ED").onClick(() => this.close()));
      }
      async applySelected(status) {
        let ok = 0;
        let fail = 0;
        for (const item of this.items) {
          if (!this.selected.has(item.localPath)) continue;
          if (item.action === "blocked") {
            fail += 1;
            continue;
          }
          const file = this.host.app.vault.getAbstractFileByPath(item.localPath);
          if (!(file instanceof import_obsidian4.TFile)) {
            fail += 1;
            continue;
          }
          const markdown = await this.host.app.vault.read(file);
          const applied = applyFrontmatterMigration({
            markdown,
            mappedRemotePath: item.mappedRemotePath,
            confirm: item.requiresConfirmation || item.action === "confirm-required",
            deleteLegacyFields: false
          });
          if (!applied.ok) {
            fail += 1;
            continue;
          }
          await this.host.app.vault.modify(file, applied.markdown);
          ok += 1;
        }
        status.setText(`\u5B8C\u6210\uFF1A\u6210\u529F ${ok}\uFF0C\u5931\u8D25/\u8DF3\u8FC7 ${fail}`);
        new import_obsidian4.Notice(`Frontmatter \u8FC1\u79FB\uFF1A\u6210\u529F ${ok}\uFF0C\u5931\u8D25 ${fail}`);
      }
    };
  }
});

// node_modules/marked/lib/marked.esm.js
function _getDefaults() {
  return {
    async: false,
    breaks: false,
    extensions: null,
    gfm: true,
    hooks: null,
    pedantic: false,
    renderer: null,
    silent: false,
    tokenizer: null,
    walkTokens: null
  };
}
function changeDefaults(newDefaults) {
  _defaults = newDefaults;
}
function edit(regex, opt = "") {
  let source = typeof regex === "string" ? regex : regex.source;
  const obj = {
    replace: (name, val) => {
      let valSource = typeof val === "string" ? val : val.source;
      valSource = valSource.replace(other.caret, "$1");
      source = source.replace(name, valSource);
      return obj;
    },
    getRegex: () => {
      return new RegExp(source, opt);
    }
  };
  return obj;
}
function escape2(html2, encode) {
  if (encode) {
    if (other.escapeTest.test(html2)) {
      return html2.replace(other.escapeReplace, getEscapeReplacement);
    }
  } else {
    if (other.escapeTestNoEncode.test(html2)) {
      return html2.replace(other.escapeReplaceNoEncode, getEscapeReplacement);
    }
  }
  return html2;
}
function cleanUrl(href) {
  try {
    href = encodeURI(href).replace(other.percentDecode, "%");
  } catch {
    return null;
  }
  return href;
}
function splitCells(tableRow, count3) {
  const row = tableRow.replace(other.findPipe, (match, offset, str) => {
    let escaped = false;
    let curr = offset;
    while (--curr >= 0 && str[curr] === "\\") escaped = !escaped;
    if (escaped) {
      return "|";
    } else {
      return " |";
    }
  }), cells = row.split(other.splitPipe);
  let i = 0;
  if (!cells[0].trim()) {
    cells.shift();
  }
  if (cells.length > 0 && !cells.at(-1)?.trim()) {
    cells.pop();
  }
  if (count3) {
    if (cells.length > count3) {
      cells.splice(count3);
    } else {
      while (cells.length < count3) cells.push("");
    }
  }
  for (; i < cells.length; i++) {
    cells[i] = cells[i].trim().replace(other.slashPipe, "|");
  }
  return cells;
}
function rtrim(str, c, invert) {
  const l = str.length;
  if (l === 0) {
    return "";
  }
  let suffLen = 0;
  while (suffLen < l) {
    const currChar = str.charAt(l - suffLen - 1);
    if (currChar === c && !invert) {
      suffLen++;
    } else if (currChar !== c && invert) {
      suffLen++;
    } else {
      break;
    }
  }
  return str.slice(0, l - suffLen);
}
function findClosingBracket(str, b) {
  if (str.indexOf(b[1]) === -1) {
    return -1;
  }
  let level = 0;
  for (let i = 0; i < str.length; i++) {
    if (str[i] === "\\") {
      i++;
    } else if (str[i] === b[0]) {
      level++;
    } else if (str[i] === b[1]) {
      level--;
      if (level < 0) {
        return i;
      }
    }
  }
  if (level > 0) {
    return -2;
  }
  return -1;
}
function outputLink(cap, link2, raw, lexer2, rules) {
  const href = link2.href;
  const title = link2.title || null;
  const text = cap[1].replace(rules.other.outputLinkReplace, "$1");
  lexer2.state.inLink = true;
  const token = {
    type: cap[0].charAt(0) === "!" ? "image" : "link",
    raw,
    href,
    title,
    text,
    tokens: lexer2.inlineTokens(text)
  };
  lexer2.state.inLink = false;
  return token;
}
function indentCodeCompensation(raw, text, rules) {
  const matchIndentToCode = raw.match(rules.other.indentCodeCompensation);
  if (matchIndentToCode === null) {
    return text;
  }
  const indentToCode = matchIndentToCode[1];
  return text.split("\n").map((node) => {
    const matchIndentInNode = node.match(rules.other.beginningSpace);
    if (matchIndentInNode === null) {
      return node;
    }
    const [indentInNode] = matchIndentInNode;
    if (indentInNode.length >= indentToCode.length) {
      return node.slice(indentToCode.length);
    }
    return node;
  }).join("\n");
}
function marked(src, opt) {
  return markedInstance.parse(src, opt);
}
var _defaults, noopTest, other, newline, blockCode, fences, hr, heading, bullet, lheadingCore, lheading, lheadingGfm, _paragraph, blockText, _blockLabel, def, list, _tag, _comment, html, paragraph, blockquote, blockNormal, gfmTable, blockGfm, blockPedantic, escape, inlineCode, br, inlineText, _punctuation, _punctuationOrSpace, _notPunctuationOrSpace, punctuation, _punctuationGfmStrongEm, _punctuationOrSpaceGfmStrongEm, _notPunctuationOrSpaceGfmStrongEm, blockSkip, emStrongLDelimCore, emStrongLDelim, emStrongLDelimGfm, emStrongRDelimAstCore, emStrongRDelimAst, emStrongRDelimAstGfm, emStrongRDelimUnd, anyPunctuation, autolink, _inlineComment, tag, _inlineLabel, link, reflink, nolink, reflinkSearch, inlineNormal, inlinePedantic, inlineGfm, inlineBreaks, block, inline, escapeReplacements, getEscapeReplacement, _Tokenizer, _Lexer, _Renderer, _TextRenderer, _Parser, _a, _Hooks, Marked, markedInstance, options, setOptions, use, walkTokens, parseInline, parser, lexer;
var init_marked_esm = __esm({
  "node_modules/marked/lib/marked.esm.js"() {
    _defaults = _getDefaults();
    noopTest = { exec: () => null };
    other = {
      codeRemoveIndent: /^(?: {1,4}| {0,3}\t)/gm,
      outputLinkReplace: /\\([\[\]])/g,
      indentCodeCompensation: /^(\s+)(?:```)/,
      beginningSpace: /^\s+/,
      endingHash: /#$/,
      startingSpaceChar: /^ /,
      endingSpaceChar: / $/,
      nonSpaceChar: /[^ ]/,
      newLineCharGlobal: /\n/g,
      tabCharGlobal: /\t/g,
      multipleSpaceGlobal: /\s+/g,
      blankLine: /^[ \t]*$/,
      doubleBlankLine: /\n[ \t]*\n[ \t]*$/,
      blockquoteStart: /^ {0,3}>/,
      blockquoteSetextReplace: /\n {0,3}((?:=+|-+) *)(?=\n|$)/g,
      blockquoteSetextReplace2: /^ {0,3}>[ \t]?/gm,
      listReplaceTabs: /^\t+/,
      listReplaceNesting: /^ {1,4}(?=( {4})*[^ ])/g,
      listIsTask: /^\[[ xX]\] /,
      listReplaceTask: /^\[[ xX]\] +/,
      anyLine: /\n.*\n/,
      hrefBrackets: /^<(.*)>$/,
      tableDelimiter: /[:|]/,
      tableAlignChars: /^\||\| *$/g,
      tableRowBlankLine: /\n[ \t]*$/,
      tableAlignRight: /^ *-+: *$/,
      tableAlignCenter: /^ *:-+: *$/,
      tableAlignLeft: /^ *:-+ *$/,
      startATag: /^<a /i,
      endATag: /^<\/a>/i,
      startPreScriptTag: /^<(pre|code|kbd|script)(\s|>)/i,
      endPreScriptTag: /^<\/(pre|code|kbd|script)(\s|>)/i,
      startAngleBracket: /^</,
      endAngleBracket: />$/,
      pedanticHrefTitle: /^([^'"]*[^\s])\s+(['"])(.*)\2/,
      unicodeAlphaNumeric: /[\p{L}\p{N}]/u,
      escapeTest: /[&<>"']/,
      escapeReplace: /[&<>"']/g,
      escapeTestNoEncode: /[<>"']|&(?!(#\d{1,7}|#[Xx][a-fA-F0-9]{1,6}|\w+);)/,
      escapeReplaceNoEncode: /[<>"']|&(?!(#\d{1,7}|#[Xx][a-fA-F0-9]{1,6}|\w+);)/g,
      unescapeTest: /&(#(?:\d+)|(?:#x[0-9A-Fa-f]+)|(?:\w+));?/ig,
      caret: /(^|[^\[])\^/g,
      percentDecode: /%25/g,
      findPipe: /\|/g,
      splitPipe: / \|/,
      slashPipe: /\\\|/g,
      carriageReturn: /\r\n|\r/g,
      spaceLine: /^ +$/gm,
      notSpaceStart: /^\S*/,
      endingNewline: /\n$/,
      listItemRegex: (bull) => new RegExp(`^( {0,3}${bull})((?:[	 ][^\\n]*)?(?:\\n|$))`),
      nextBulletRegex: (indent) => new RegExp(`^ {0,${Math.min(3, indent - 1)}}(?:[*+-]|\\d{1,9}[.)])((?:[ 	][^\\n]*)?(?:\\n|$))`),
      hrRegex: (indent) => new RegExp(`^ {0,${Math.min(3, indent - 1)}}((?:- *){3,}|(?:_ *){3,}|(?:\\* *){3,})(?:\\n+|$)`),
      fencesBeginRegex: (indent) => new RegExp(`^ {0,${Math.min(3, indent - 1)}}(?:\`\`\`|~~~)`),
      headingBeginRegex: (indent) => new RegExp(`^ {0,${Math.min(3, indent - 1)}}#`),
      htmlBeginRegex: (indent) => new RegExp(`^ {0,${Math.min(3, indent - 1)}}<(?:[a-z].*>|!--)`, "i")
    };
    newline = /^(?:[ \t]*(?:\n|$))+/;
    blockCode = /^((?: {4}| {0,3}\t)[^\n]+(?:\n(?:[ \t]*(?:\n|$))*)?)+/;
    fences = /^ {0,3}(`{3,}(?=[^`\n]*(?:\n|$))|~{3,})([^\n]*)(?:\n|$)(?:|([\s\S]*?)(?:\n|$))(?: {0,3}\1[~`]* *(?=\n|$)|$)/;
    hr = /^ {0,3}((?:-[\t ]*){3,}|(?:_[ \t]*){3,}|(?:\*[ \t]*){3,})(?:\n+|$)/;
    heading = /^ {0,3}(#{1,6})(?=\s|$)(.*)(?:\n+|$)/;
    bullet = /(?:[*+-]|\d{1,9}[.)])/;
    lheadingCore = /^(?!bull |blockCode|fences|blockquote|heading|html|table)((?:.|\n(?!\s*?\n|bull |blockCode|fences|blockquote|heading|html|table))+?)\n {0,3}(=+|-+) *(?:\n+|$)/;
    lheading = edit(lheadingCore).replace(/bull/g, bullet).replace(/blockCode/g, /(?: {4}| {0,3}\t)/).replace(/fences/g, / {0,3}(?:`{3,}|~{3,})/).replace(/blockquote/g, / {0,3}>/).replace(/heading/g, / {0,3}#{1,6}/).replace(/html/g, / {0,3}<[^\n>]+>\n/).replace(/\|table/g, "").getRegex();
    lheadingGfm = edit(lheadingCore).replace(/bull/g, bullet).replace(/blockCode/g, /(?: {4}| {0,3}\t)/).replace(/fences/g, / {0,3}(?:`{3,}|~{3,})/).replace(/blockquote/g, / {0,3}>/).replace(/heading/g, / {0,3}#{1,6}/).replace(/html/g, / {0,3}<[^\n>]+>\n/).replace(/table/g, / {0,3}\|?(?:[:\- ]*\|)+[\:\- ]*\n/).getRegex();
    _paragraph = /^([^\n]+(?:\n(?!hr|heading|lheading|blockquote|fences|list|html|table| +\n)[^\n]+)*)/;
    blockText = /^[^\n]+/;
    _blockLabel = /(?!\s*\])(?:\\.|[^\[\]\\])+/;
    def = edit(/^ {0,3}\[(label)\]: *(?:\n[ \t]*)?([^<\s][^\s]*|<.*?>)(?:(?: +(?:\n[ \t]*)?| *\n[ \t]*)(title))? *(?:\n+|$)/).replace("label", _blockLabel).replace("title", /(?:"(?:\\"?|[^"\\])*"|'[^'\n]*(?:\n[^'\n]+)*\n?'|\([^()]*\))/).getRegex();
    list = edit(/^( {0,3}bull)([ \t][^\n]+?)?(?:\n|$)/).replace(/bull/g, bullet).getRegex();
    _tag = "address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|meta|nav|noframes|ol|optgroup|option|p|param|search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul";
    _comment = /<!--(?:-?>|[\s\S]*?(?:-->|$))/;
    html = edit(
      "^ {0,3}(?:<(script|pre|style|textarea)[\\s>][\\s\\S]*?(?:</\\1>[^\\n]*\\n+|$)|comment[^\\n]*(\\n+|$)|<\\?[\\s\\S]*?(?:\\?>\\n*|$)|<![A-Z][\\s\\S]*?(?:>\\n*|$)|<!\\[CDATA\\[[\\s\\S]*?(?:\\]\\]>\\n*|$)|</?(tag)(?: +|\\n|/?>)[\\s\\S]*?(?:(?:\\n[ 	]*)+\\n|$)|<(?!script|pre|style|textarea)([a-z][\\w-]*)(?:attribute)*? */?>(?=[ \\t]*(?:\\n|$))[\\s\\S]*?(?:(?:\\n[ 	]*)+\\n|$)|</(?!script|pre|style|textarea)[a-z][\\w-]*\\s*>(?=[ \\t]*(?:\\n|$))[\\s\\S]*?(?:(?:\\n[ 	]*)+\\n|$))",
      "i"
    ).replace("comment", _comment).replace("tag", _tag).replace("attribute", / +[a-zA-Z:_][\w.:-]*(?: *= *"[^"\n]*"| *= *'[^'\n]*'| *= *[^\s"'=<>`]+)?/).getRegex();
    paragraph = edit(_paragraph).replace("hr", hr).replace("heading", " {0,3}#{1,6}(?:\\s|$)").replace("|lheading", "").replace("|table", "").replace("blockquote", " {0,3}>").replace("fences", " {0,3}(?:`{3,}(?=[^`\\n]*\\n)|~{3,})[^\\n]*\\n").replace("list", " {0,3}(?:[*+-]|1[.)]) ").replace("html", "</?(?:tag)(?: +|\\n|/?>)|<(?:script|pre|style|textarea|!--)").replace("tag", _tag).getRegex();
    blockquote = edit(/^( {0,3}> ?(paragraph|[^\n]*)(?:\n|$))+/).replace("paragraph", paragraph).getRegex();
    blockNormal = {
      blockquote,
      code: blockCode,
      def,
      fences,
      heading,
      hr,
      html,
      lheading,
      list,
      newline,
      paragraph,
      table: noopTest,
      text: blockText
    };
    gfmTable = edit(
      "^ *([^\\n ].*)\\n {0,3}((?:\\| *)?:?-+:? *(?:\\| *:?-+:? *)*(?:\\| *)?)(?:\\n((?:(?! *\\n|hr|heading|blockquote|code|fences|list|html).*(?:\\n|$))*)\\n*|$)"
    ).replace("hr", hr).replace("heading", " {0,3}#{1,6}(?:\\s|$)").replace("blockquote", " {0,3}>").replace("code", "(?: {4}| {0,3}	)[^\\n]").replace("fences", " {0,3}(?:`{3,}(?=[^`\\n]*\\n)|~{3,})[^\\n]*\\n").replace("list", " {0,3}(?:[*+-]|1[.)]) ").replace("html", "</?(?:tag)(?: +|\\n|/?>)|<(?:script|pre|style|textarea|!--)").replace("tag", _tag).getRegex();
    blockGfm = {
      ...blockNormal,
      lheading: lheadingGfm,
      table: gfmTable,
      paragraph: edit(_paragraph).replace("hr", hr).replace("heading", " {0,3}#{1,6}(?:\\s|$)").replace("|lheading", "").replace("table", gfmTable).replace("blockquote", " {0,3}>").replace("fences", " {0,3}(?:`{3,}(?=[^`\\n]*\\n)|~{3,})[^\\n]*\\n").replace("list", " {0,3}(?:[*+-]|1[.)]) ").replace("html", "</?(?:tag)(?: +|\\n|/?>)|<(?:script|pre|style|textarea|!--)").replace("tag", _tag).getRegex()
    };
    blockPedantic = {
      ...blockNormal,
      html: edit(
        `^ *(?:comment *(?:\\n|\\s*$)|<(tag)[\\s\\S]+?</\\1> *(?:\\n{2,}|\\s*$)|<tag(?:"[^"]*"|'[^']*'|\\s[^'"/>\\s]*)*?/?> *(?:\\n{2,}|\\s*$))`
      ).replace("comment", _comment).replace(/tag/g, "(?!(?:a|em|strong|small|s|cite|q|dfn|abbr|data|time|code|var|samp|kbd|sub|sup|i|b|u|mark|ruby|rt|rp|bdi|bdo|span|br|wbr|ins|del|img)\\b)\\w+(?!:|[^\\w\\s@]*@)\\b").getRegex(),
      def: /^ *\[([^\]]+)\]: *<?([^\s>]+)>?(?: +(["(][^\n]+[")]))? *(?:\n+|$)/,
      heading: /^(#{1,6})(.*)(?:\n+|$)/,
      fences: noopTest,
      // fences not supported
      lheading: /^(.+?)\n {0,3}(=+|-+) *(?:\n+|$)/,
      paragraph: edit(_paragraph).replace("hr", hr).replace("heading", " *#{1,6} *[^\n]").replace("lheading", lheading).replace("|table", "").replace("blockquote", " {0,3}>").replace("|fences", "").replace("|list", "").replace("|html", "").replace("|tag", "").getRegex()
    };
    escape = /^\\([!"#$%&'()*+,\-./:;<=>?@\[\]\\^_`{|}~])/;
    inlineCode = /^(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)/;
    br = /^( {2,}|\\)\n(?!\s*$)/;
    inlineText = /^(`+|[^`])(?:(?= {2,}\n)|[\s\S]*?(?:(?=[\\<!\[`*_]|\b_|$)|[^ ](?= {2,}\n)))/;
    _punctuation = /[\p{P}\p{S}]/u;
    _punctuationOrSpace = /[\s\p{P}\p{S}]/u;
    _notPunctuationOrSpace = /[^\s\p{P}\p{S}]/u;
    punctuation = edit(/^((?![*_])punctSpace)/, "u").replace(/punctSpace/g, _punctuationOrSpace).getRegex();
    _punctuationGfmStrongEm = /(?!~)[\p{P}\p{S}]/u;
    _punctuationOrSpaceGfmStrongEm = /(?!~)[\s\p{P}\p{S}]/u;
    _notPunctuationOrSpaceGfmStrongEm = /(?:[^\s\p{P}\p{S}]|~)/u;
    blockSkip = /\[[^[\]]*?\]\((?:\\.|[^\\\(\)]|\((?:\\.|[^\\\(\)])*\))*\)|`[^`]*?`|<[^<>]*?>/g;
    emStrongLDelimCore = /^(?:\*+(?:((?!\*)punct)|[^\s*]))|^_+(?:((?!_)punct)|([^\s_]))/;
    emStrongLDelim = edit(emStrongLDelimCore, "u").replace(/punct/g, _punctuation).getRegex();
    emStrongLDelimGfm = edit(emStrongLDelimCore, "u").replace(/punct/g, _punctuationGfmStrongEm).getRegex();
    emStrongRDelimAstCore = "^[^_*]*?__[^_*]*?\\*[^_*]*?(?=__)|[^*]+(?=[^*])|(?!\\*)punct(\\*+)(?=[\\s]|$)|notPunctSpace(\\*+)(?!\\*)(?=punctSpace|$)|(?!\\*)punctSpace(\\*+)(?=notPunctSpace)|[\\s](\\*+)(?!\\*)(?=punct)|(?!\\*)punct(\\*+)(?!\\*)(?=punct)|notPunctSpace(\\*+)(?=notPunctSpace)";
    emStrongRDelimAst = edit(emStrongRDelimAstCore, "gu").replace(/notPunctSpace/g, _notPunctuationOrSpace).replace(/punctSpace/g, _punctuationOrSpace).replace(/punct/g, _punctuation).getRegex();
    emStrongRDelimAstGfm = edit(emStrongRDelimAstCore, "gu").replace(/notPunctSpace/g, _notPunctuationOrSpaceGfmStrongEm).replace(/punctSpace/g, _punctuationOrSpaceGfmStrongEm).replace(/punct/g, _punctuationGfmStrongEm).getRegex();
    emStrongRDelimUnd = edit(
      "^[^_*]*?\\*\\*[^_*]*?_[^_*]*?(?=\\*\\*)|[^_]+(?=[^_])|(?!_)punct(_+)(?=[\\s]|$)|notPunctSpace(_+)(?!_)(?=punctSpace|$)|(?!_)punctSpace(_+)(?=notPunctSpace)|[\\s](_+)(?!_)(?=punct)|(?!_)punct(_+)(?!_)(?=punct)",
      "gu"
    ).replace(/notPunctSpace/g, _notPunctuationOrSpace).replace(/punctSpace/g, _punctuationOrSpace).replace(/punct/g, _punctuation).getRegex();
    anyPunctuation = edit(/\\(punct)/, "gu").replace(/punct/g, _punctuation).getRegex();
    autolink = edit(/^<(scheme:[^\s\x00-\x1f<>]*|email)>/).replace("scheme", /[a-zA-Z][a-zA-Z0-9+.-]{1,31}/).replace("email", /[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+(@)[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+(?![-_])/).getRegex();
    _inlineComment = edit(_comment).replace("(?:-->|$)", "-->").getRegex();
    tag = edit(
      "^comment|^</[a-zA-Z][\\w:-]*\\s*>|^<[a-zA-Z][\\w-]*(?:attribute)*?\\s*/?>|^<\\?[\\s\\S]*?\\?>|^<![a-zA-Z]+\\s[\\s\\S]*?>|^<!\\[CDATA\\[[\\s\\S]*?\\]\\]>"
    ).replace("comment", _inlineComment).replace("attribute", /\s+[a-zA-Z:_][\w.:-]*(?:\s*=\s*"[^"]*"|\s*=\s*'[^']*'|\s*=\s*[^\s"'=<>`]+)?/).getRegex();
    _inlineLabel = /(?:\[(?:\\.|[^\[\]\\])*\]|\\.|`[^`]*`|[^\[\]\\`])*?/;
    link = edit(/^!?\[(label)\]\(\s*(href)(?:(?:[ \t]*(?:\n[ \t]*)?)(title))?\s*\)/).replace("label", _inlineLabel).replace("href", /<(?:\\.|[^\n<>\\])+>|[^ \t\n\x00-\x1f]*/).replace("title", /"(?:\\"?|[^"\\])*"|'(?:\\'?|[^'\\])*'|\((?:\\\)?|[^)\\])*\)/).getRegex();
    reflink = edit(/^!?\[(label)\]\[(ref)\]/).replace("label", _inlineLabel).replace("ref", _blockLabel).getRegex();
    nolink = edit(/^!?\[(ref)\](?:\[\])?/).replace("ref", _blockLabel).getRegex();
    reflinkSearch = edit("reflink|nolink(?!\\()", "g").replace("reflink", reflink).replace("nolink", nolink).getRegex();
    inlineNormal = {
      _backpedal: noopTest,
      // only used for GFM url
      anyPunctuation,
      autolink,
      blockSkip,
      br,
      code: inlineCode,
      del: noopTest,
      emStrongLDelim,
      emStrongRDelimAst,
      emStrongRDelimUnd,
      escape,
      link,
      nolink,
      punctuation,
      reflink,
      reflinkSearch,
      tag,
      text: inlineText,
      url: noopTest
    };
    inlinePedantic = {
      ...inlineNormal,
      link: edit(/^!?\[(label)\]\((.*?)\)/).replace("label", _inlineLabel).getRegex(),
      reflink: edit(/^!?\[(label)\]\s*\[([^\]]*)\]/).replace("label", _inlineLabel).getRegex()
    };
    inlineGfm = {
      ...inlineNormal,
      emStrongRDelimAst: emStrongRDelimAstGfm,
      emStrongLDelim: emStrongLDelimGfm,
      url: edit(/^((?:ftp|https?):\/\/|www\.)(?:[a-zA-Z0-9\-]+\.?)+[^\s<]*|^email/, "i").replace("email", /[A-Za-z0-9._+-]+(@)[a-zA-Z0-9-_]+(?:\.[a-zA-Z0-9-_]*[a-zA-Z0-9])+(?![-_])/).getRegex(),
      _backpedal: /(?:[^?!.,:;*_'"~()&]+|\([^)]*\)|&(?![a-zA-Z0-9]+;$)|[?!.,:;*_'"~)]+(?!$))+/,
      del: /^(~~?)(?=[^\s~])((?:\\.|[^\\])*?(?:\\.|[^\s~\\]))\1(?=[^~]|$)/,
      text: /^([`~]+|[^`~])(?:(?= {2,}\n)|(?=[a-zA-Z0-9.!#$%&'*+\/=?_`{\|}~-]+@)|[\s\S]*?(?:(?=[\\<!\[`*~_]|\b_|https?:\/\/|ftp:\/\/|www\.|$)|[^ ](?= {2,}\n)|[^a-zA-Z0-9.!#$%&'*+\/=?_`{\|}~-](?=[a-zA-Z0-9.!#$%&'*+\/=?_`{\|}~-]+@)))/
    };
    inlineBreaks = {
      ...inlineGfm,
      br: edit(br).replace("{2,}", "*").getRegex(),
      text: edit(inlineGfm.text).replace("\\b_", "\\b_| {2,}\\n").replace(/\{2,\}/g, "*").getRegex()
    };
    block = {
      normal: blockNormal,
      gfm: blockGfm,
      pedantic: blockPedantic
    };
    inline = {
      normal: inlineNormal,
      gfm: inlineGfm,
      breaks: inlineBreaks,
      pedantic: inlinePedantic
    };
    escapeReplacements = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    };
    getEscapeReplacement = (ch) => escapeReplacements[ch];
    _Tokenizer = class {
      // set by the lexer
      constructor(options2) {
        __publicField(this, "options");
        __publicField(this, "rules");
        // set by the lexer
        __publicField(this, "lexer");
        this.options = options2 || _defaults;
      }
      space(src) {
        const cap = this.rules.block.newline.exec(src);
        if (cap && cap[0].length > 0) {
          return {
            type: "space",
            raw: cap[0]
          };
        }
      }
      code(src) {
        const cap = this.rules.block.code.exec(src);
        if (cap) {
          const text = cap[0].replace(this.rules.other.codeRemoveIndent, "");
          return {
            type: "code",
            raw: cap[0],
            codeBlockStyle: "indented",
            text: !this.options.pedantic ? rtrim(text, "\n") : text
          };
        }
      }
      fences(src) {
        const cap = this.rules.block.fences.exec(src);
        if (cap) {
          const raw = cap[0];
          const text = indentCodeCompensation(raw, cap[3] || "", this.rules);
          return {
            type: "code",
            raw,
            lang: cap[2] ? cap[2].trim().replace(this.rules.inline.anyPunctuation, "$1") : cap[2],
            text
          };
        }
      }
      heading(src) {
        const cap = this.rules.block.heading.exec(src);
        if (cap) {
          let text = cap[2].trim();
          if (this.rules.other.endingHash.test(text)) {
            const trimmed = rtrim(text, "#");
            if (this.options.pedantic) {
              text = trimmed.trim();
            } else if (!trimmed || this.rules.other.endingSpaceChar.test(trimmed)) {
              text = trimmed.trim();
            }
          }
          return {
            type: "heading",
            raw: cap[0],
            depth: cap[1].length,
            text,
            tokens: this.lexer.inline(text)
          };
        }
      }
      hr(src) {
        const cap = this.rules.block.hr.exec(src);
        if (cap) {
          return {
            type: "hr",
            raw: rtrim(cap[0], "\n")
          };
        }
      }
      blockquote(src) {
        const cap = this.rules.block.blockquote.exec(src);
        if (cap) {
          let lines = rtrim(cap[0], "\n").split("\n");
          let raw = "";
          let text = "";
          const tokens = [];
          while (lines.length > 0) {
            let inBlockquote = false;
            const currentLines = [];
            let i;
            for (i = 0; i < lines.length; i++) {
              if (this.rules.other.blockquoteStart.test(lines[i])) {
                currentLines.push(lines[i]);
                inBlockquote = true;
              } else if (!inBlockquote) {
                currentLines.push(lines[i]);
              } else {
                break;
              }
            }
            lines = lines.slice(i);
            const currentRaw = currentLines.join("\n");
            const currentText = currentRaw.replace(this.rules.other.blockquoteSetextReplace, "\n    $1").replace(this.rules.other.blockquoteSetextReplace2, "");
            raw = raw ? `${raw}
${currentRaw}` : currentRaw;
            text = text ? `${text}
${currentText}` : currentText;
            const top = this.lexer.state.top;
            this.lexer.state.top = true;
            this.lexer.blockTokens(currentText, tokens, true);
            this.lexer.state.top = top;
            if (lines.length === 0) {
              break;
            }
            const lastToken = tokens.at(-1);
            if (lastToken?.type === "code") {
              break;
            } else if (lastToken?.type === "blockquote") {
              const oldToken = lastToken;
              const newText = oldToken.raw + "\n" + lines.join("\n");
              const newToken = this.blockquote(newText);
              tokens[tokens.length - 1] = newToken;
              raw = raw.substring(0, raw.length - oldToken.raw.length) + newToken.raw;
              text = text.substring(0, text.length - oldToken.text.length) + newToken.text;
              break;
            } else if (lastToken?.type === "list") {
              const oldToken = lastToken;
              const newText = oldToken.raw + "\n" + lines.join("\n");
              const newToken = this.list(newText);
              tokens[tokens.length - 1] = newToken;
              raw = raw.substring(0, raw.length - lastToken.raw.length) + newToken.raw;
              text = text.substring(0, text.length - oldToken.raw.length) + newToken.raw;
              lines = newText.substring(tokens.at(-1).raw.length).split("\n");
              continue;
            }
          }
          return {
            type: "blockquote",
            raw,
            tokens,
            text
          };
        }
      }
      list(src) {
        let cap = this.rules.block.list.exec(src);
        if (cap) {
          let bull = cap[1].trim();
          const isordered = bull.length > 1;
          const list2 = {
            type: "list",
            raw: "",
            ordered: isordered,
            start: isordered ? +bull.slice(0, -1) : "",
            loose: false,
            items: []
          };
          bull = isordered ? `\\d{1,9}\\${bull.slice(-1)}` : `\\${bull}`;
          if (this.options.pedantic) {
            bull = isordered ? bull : "[*+-]";
          }
          const itemRegex = this.rules.other.listItemRegex(bull);
          let endsWithBlankLine = false;
          while (src) {
            let endEarly = false;
            let raw = "";
            let itemContents = "";
            if (!(cap = itemRegex.exec(src))) {
              break;
            }
            if (this.rules.block.hr.test(src)) {
              break;
            }
            raw = cap[0];
            src = src.substring(raw.length);
            let line = cap[2].split("\n", 1)[0].replace(this.rules.other.listReplaceTabs, (t) => " ".repeat(3 * t.length));
            let nextLine = src.split("\n", 1)[0];
            let blankLine = !line.trim();
            let indent = 0;
            if (this.options.pedantic) {
              indent = 2;
              itemContents = line.trimStart();
            } else if (blankLine) {
              indent = cap[1].length + 1;
            } else {
              indent = cap[2].search(this.rules.other.nonSpaceChar);
              indent = indent > 4 ? 1 : indent;
              itemContents = line.slice(indent);
              indent += cap[1].length;
            }
            if (blankLine && this.rules.other.blankLine.test(nextLine)) {
              raw += nextLine + "\n";
              src = src.substring(nextLine.length + 1);
              endEarly = true;
            }
            if (!endEarly) {
              const nextBulletRegex = this.rules.other.nextBulletRegex(indent);
              const hrRegex = this.rules.other.hrRegex(indent);
              const fencesBeginRegex = this.rules.other.fencesBeginRegex(indent);
              const headingBeginRegex = this.rules.other.headingBeginRegex(indent);
              const htmlBeginRegex = this.rules.other.htmlBeginRegex(indent);
              while (src) {
                const rawLine = src.split("\n", 1)[0];
                let nextLineWithoutTabs;
                nextLine = rawLine;
                if (this.options.pedantic) {
                  nextLine = nextLine.replace(this.rules.other.listReplaceNesting, "  ");
                  nextLineWithoutTabs = nextLine;
                } else {
                  nextLineWithoutTabs = nextLine.replace(this.rules.other.tabCharGlobal, "    ");
                }
                if (fencesBeginRegex.test(nextLine)) {
                  break;
                }
                if (headingBeginRegex.test(nextLine)) {
                  break;
                }
                if (htmlBeginRegex.test(nextLine)) {
                  break;
                }
                if (nextBulletRegex.test(nextLine)) {
                  break;
                }
                if (hrRegex.test(nextLine)) {
                  break;
                }
                if (nextLineWithoutTabs.search(this.rules.other.nonSpaceChar) >= indent || !nextLine.trim()) {
                  itemContents += "\n" + nextLineWithoutTabs.slice(indent);
                } else {
                  if (blankLine) {
                    break;
                  }
                  if (line.replace(this.rules.other.tabCharGlobal, "    ").search(this.rules.other.nonSpaceChar) >= 4) {
                    break;
                  }
                  if (fencesBeginRegex.test(line)) {
                    break;
                  }
                  if (headingBeginRegex.test(line)) {
                    break;
                  }
                  if (hrRegex.test(line)) {
                    break;
                  }
                  itemContents += "\n" + nextLine;
                }
                if (!blankLine && !nextLine.trim()) {
                  blankLine = true;
                }
                raw += rawLine + "\n";
                src = src.substring(rawLine.length + 1);
                line = nextLineWithoutTabs.slice(indent);
              }
            }
            if (!list2.loose) {
              if (endsWithBlankLine) {
                list2.loose = true;
              } else if (this.rules.other.doubleBlankLine.test(raw)) {
                endsWithBlankLine = true;
              }
            }
            let istask = null;
            let ischecked;
            if (this.options.gfm) {
              istask = this.rules.other.listIsTask.exec(itemContents);
              if (istask) {
                ischecked = istask[0] !== "[ ] ";
                itemContents = itemContents.replace(this.rules.other.listReplaceTask, "");
              }
            }
            list2.items.push({
              type: "list_item",
              raw,
              task: !!istask,
              checked: ischecked,
              loose: false,
              text: itemContents,
              tokens: []
            });
            list2.raw += raw;
          }
          const lastItem = list2.items.at(-1);
          if (lastItem) {
            lastItem.raw = lastItem.raw.trimEnd();
            lastItem.text = lastItem.text.trimEnd();
          } else {
            return;
          }
          list2.raw = list2.raw.trimEnd();
          for (let i = 0; i < list2.items.length; i++) {
            this.lexer.state.top = false;
            list2.items[i].tokens = this.lexer.blockTokens(list2.items[i].text, []);
            if (!list2.loose) {
              const spacers = list2.items[i].tokens.filter((t) => t.type === "space");
              const hasMultipleLineBreaks = spacers.length > 0 && spacers.some((t) => this.rules.other.anyLine.test(t.raw));
              list2.loose = hasMultipleLineBreaks;
            }
          }
          if (list2.loose) {
            for (let i = 0; i < list2.items.length; i++) {
              list2.items[i].loose = true;
            }
          }
          return list2;
        }
      }
      html(src) {
        const cap = this.rules.block.html.exec(src);
        if (cap) {
          const token = {
            type: "html",
            block: true,
            raw: cap[0],
            pre: cap[1] === "pre" || cap[1] === "script" || cap[1] === "style",
            text: cap[0]
          };
          return token;
        }
      }
      def(src) {
        const cap = this.rules.block.def.exec(src);
        if (cap) {
          const tag2 = cap[1].toLowerCase().replace(this.rules.other.multipleSpaceGlobal, " ");
          const href = cap[2] ? cap[2].replace(this.rules.other.hrefBrackets, "$1").replace(this.rules.inline.anyPunctuation, "$1") : "";
          const title = cap[3] ? cap[3].substring(1, cap[3].length - 1).replace(this.rules.inline.anyPunctuation, "$1") : cap[3];
          return {
            type: "def",
            tag: tag2,
            raw: cap[0],
            href,
            title
          };
        }
      }
      table(src) {
        const cap = this.rules.block.table.exec(src);
        if (!cap) {
          return;
        }
        if (!this.rules.other.tableDelimiter.test(cap[2])) {
          return;
        }
        const headers = splitCells(cap[1]);
        const aligns = cap[2].replace(this.rules.other.tableAlignChars, "").split("|");
        const rows = cap[3]?.trim() ? cap[3].replace(this.rules.other.tableRowBlankLine, "").split("\n") : [];
        const item = {
          type: "table",
          raw: cap[0],
          header: [],
          align: [],
          rows: []
        };
        if (headers.length !== aligns.length) {
          return;
        }
        for (const align of aligns) {
          if (this.rules.other.tableAlignRight.test(align)) {
            item.align.push("right");
          } else if (this.rules.other.tableAlignCenter.test(align)) {
            item.align.push("center");
          } else if (this.rules.other.tableAlignLeft.test(align)) {
            item.align.push("left");
          } else {
            item.align.push(null);
          }
        }
        for (let i = 0; i < headers.length; i++) {
          item.header.push({
            text: headers[i],
            tokens: this.lexer.inline(headers[i]),
            header: true,
            align: item.align[i]
          });
        }
        for (const row of rows) {
          item.rows.push(splitCells(row, item.header.length).map((cell, i) => {
            return {
              text: cell,
              tokens: this.lexer.inline(cell),
              header: false,
              align: item.align[i]
            };
          }));
        }
        return item;
      }
      lheading(src) {
        const cap = this.rules.block.lheading.exec(src);
        if (cap) {
          return {
            type: "heading",
            raw: cap[0],
            depth: cap[2].charAt(0) === "=" ? 1 : 2,
            text: cap[1],
            tokens: this.lexer.inline(cap[1])
          };
        }
      }
      paragraph(src) {
        const cap = this.rules.block.paragraph.exec(src);
        if (cap) {
          const text = cap[1].charAt(cap[1].length - 1) === "\n" ? cap[1].slice(0, -1) : cap[1];
          return {
            type: "paragraph",
            raw: cap[0],
            text,
            tokens: this.lexer.inline(text)
          };
        }
      }
      text(src) {
        const cap = this.rules.block.text.exec(src);
        if (cap) {
          return {
            type: "text",
            raw: cap[0],
            text: cap[0],
            tokens: this.lexer.inline(cap[0])
          };
        }
      }
      escape(src) {
        const cap = this.rules.inline.escape.exec(src);
        if (cap) {
          return {
            type: "escape",
            raw: cap[0],
            text: cap[1]
          };
        }
      }
      tag(src) {
        const cap = this.rules.inline.tag.exec(src);
        if (cap) {
          if (!this.lexer.state.inLink && this.rules.other.startATag.test(cap[0])) {
            this.lexer.state.inLink = true;
          } else if (this.lexer.state.inLink && this.rules.other.endATag.test(cap[0])) {
            this.lexer.state.inLink = false;
          }
          if (!this.lexer.state.inRawBlock && this.rules.other.startPreScriptTag.test(cap[0])) {
            this.lexer.state.inRawBlock = true;
          } else if (this.lexer.state.inRawBlock && this.rules.other.endPreScriptTag.test(cap[0])) {
            this.lexer.state.inRawBlock = false;
          }
          return {
            type: "html",
            raw: cap[0],
            inLink: this.lexer.state.inLink,
            inRawBlock: this.lexer.state.inRawBlock,
            block: false,
            text: cap[0]
          };
        }
      }
      link(src) {
        const cap = this.rules.inline.link.exec(src);
        if (cap) {
          const trimmedUrl = cap[2].trim();
          if (!this.options.pedantic && this.rules.other.startAngleBracket.test(trimmedUrl)) {
            if (!this.rules.other.endAngleBracket.test(trimmedUrl)) {
              return;
            }
            const rtrimSlash = rtrim(trimmedUrl.slice(0, -1), "\\");
            if ((trimmedUrl.length - rtrimSlash.length) % 2 === 0) {
              return;
            }
          } else {
            const lastParenIndex = findClosingBracket(cap[2], "()");
            if (lastParenIndex === -2) {
              return;
            }
            if (lastParenIndex > -1) {
              const start = cap[0].indexOf("!") === 0 ? 5 : 4;
              const linkLen = start + cap[1].length + lastParenIndex;
              cap[2] = cap[2].substring(0, lastParenIndex);
              cap[0] = cap[0].substring(0, linkLen).trim();
              cap[3] = "";
            }
          }
          let href = cap[2];
          let title = "";
          if (this.options.pedantic) {
            const link2 = this.rules.other.pedanticHrefTitle.exec(href);
            if (link2) {
              href = link2[1];
              title = link2[3];
            }
          } else {
            title = cap[3] ? cap[3].slice(1, -1) : "";
          }
          href = href.trim();
          if (this.rules.other.startAngleBracket.test(href)) {
            if (this.options.pedantic && !this.rules.other.endAngleBracket.test(trimmedUrl)) {
              href = href.slice(1);
            } else {
              href = href.slice(1, -1);
            }
          }
          return outputLink(cap, {
            href: href ? href.replace(this.rules.inline.anyPunctuation, "$1") : href,
            title: title ? title.replace(this.rules.inline.anyPunctuation, "$1") : title
          }, cap[0], this.lexer, this.rules);
        }
      }
      reflink(src, links) {
        let cap;
        if ((cap = this.rules.inline.reflink.exec(src)) || (cap = this.rules.inline.nolink.exec(src))) {
          const linkString = (cap[2] || cap[1]).replace(this.rules.other.multipleSpaceGlobal, " ");
          const link2 = links[linkString.toLowerCase()];
          if (!link2) {
            const text = cap[0].charAt(0);
            return {
              type: "text",
              raw: text,
              text
            };
          }
          return outputLink(cap, link2, cap[0], this.lexer, this.rules);
        }
      }
      emStrong(src, maskedSrc, prevChar = "") {
        let match = this.rules.inline.emStrongLDelim.exec(src);
        if (!match) return;
        if (match[3] && prevChar.match(this.rules.other.unicodeAlphaNumeric)) return;
        const nextChar = match[1] || match[2] || "";
        if (!nextChar || !prevChar || this.rules.inline.punctuation.exec(prevChar)) {
          const lLength = [...match[0]].length - 1;
          let rDelim, rLength, delimTotal = lLength, midDelimTotal = 0;
          const endReg = match[0][0] === "*" ? this.rules.inline.emStrongRDelimAst : this.rules.inline.emStrongRDelimUnd;
          endReg.lastIndex = 0;
          maskedSrc = maskedSrc.slice(-1 * src.length + lLength);
          while ((match = endReg.exec(maskedSrc)) != null) {
            rDelim = match[1] || match[2] || match[3] || match[4] || match[5] || match[6];
            if (!rDelim) continue;
            rLength = [...rDelim].length;
            if (match[3] || match[4]) {
              delimTotal += rLength;
              continue;
            } else if (match[5] || match[6]) {
              if (lLength % 3 && !((lLength + rLength) % 3)) {
                midDelimTotal += rLength;
                continue;
              }
            }
            delimTotal -= rLength;
            if (delimTotal > 0) continue;
            rLength = Math.min(rLength, rLength + delimTotal + midDelimTotal);
            const lastCharLength = [...match[0]][0].length;
            const raw = src.slice(0, lLength + match.index + lastCharLength + rLength);
            if (Math.min(lLength, rLength) % 2) {
              const text2 = raw.slice(1, -1);
              return {
                type: "em",
                raw,
                text: text2,
                tokens: this.lexer.inlineTokens(text2)
              };
            }
            const text = raw.slice(2, -2);
            return {
              type: "strong",
              raw,
              text,
              tokens: this.lexer.inlineTokens(text)
            };
          }
        }
      }
      codespan(src) {
        const cap = this.rules.inline.code.exec(src);
        if (cap) {
          let text = cap[2].replace(this.rules.other.newLineCharGlobal, " ");
          const hasNonSpaceChars = this.rules.other.nonSpaceChar.test(text);
          const hasSpaceCharsOnBothEnds = this.rules.other.startingSpaceChar.test(text) && this.rules.other.endingSpaceChar.test(text);
          if (hasNonSpaceChars && hasSpaceCharsOnBothEnds) {
            text = text.substring(1, text.length - 1);
          }
          return {
            type: "codespan",
            raw: cap[0],
            text
          };
        }
      }
      br(src) {
        const cap = this.rules.inline.br.exec(src);
        if (cap) {
          return {
            type: "br",
            raw: cap[0]
          };
        }
      }
      del(src) {
        const cap = this.rules.inline.del.exec(src);
        if (cap) {
          return {
            type: "del",
            raw: cap[0],
            text: cap[2],
            tokens: this.lexer.inlineTokens(cap[2])
          };
        }
      }
      autolink(src) {
        const cap = this.rules.inline.autolink.exec(src);
        if (cap) {
          let text, href;
          if (cap[2] === "@") {
            text = cap[1];
            href = "mailto:" + text;
          } else {
            text = cap[1];
            href = text;
          }
          return {
            type: "link",
            raw: cap[0],
            text,
            href,
            tokens: [
              {
                type: "text",
                raw: text,
                text
              }
            ]
          };
        }
      }
      url(src) {
        let cap;
        if (cap = this.rules.inline.url.exec(src)) {
          let text, href;
          if (cap[2] === "@") {
            text = cap[0];
            href = "mailto:" + text;
          } else {
            let prevCapZero;
            do {
              prevCapZero = cap[0];
              cap[0] = this.rules.inline._backpedal.exec(cap[0])?.[0] ?? "";
            } while (prevCapZero !== cap[0]);
            text = cap[0];
            if (cap[1] === "www.") {
              href = "http://" + cap[0];
            } else {
              href = cap[0];
            }
          }
          return {
            type: "link",
            raw: cap[0],
            text,
            href,
            tokens: [
              {
                type: "text",
                raw: text,
                text
              }
            ]
          };
        }
      }
      inlineText(src) {
        const cap = this.rules.inline.text.exec(src);
        if (cap) {
          const escaped = this.lexer.state.inRawBlock;
          return {
            type: "text",
            raw: cap[0],
            text: cap[0],
            escaped
          };
        }
      }
    };
    _Lexer = class __Lexer {
      constructor(options2) {
        __publicField(this, "tokens");
        __publicField(this, "options");
        __publicField(this, "state");
        __publicField(this, "tokenizer");
        __publicField(this, "inlineQueue");
        this.tokens = [];
        this.tokens.links = /* @__PURE__ */ Object.create(null);
        this.options = options2 || _defaults;
        this.options.tokenizer = this.options.tokenizer || new _Tokenizer();
        this.tokenizer = this.options.tokenizer;
        this.tokenizer.options = this.options;
        this.tokenizer.lexer = this;
        this.inlineQueue = [];
        this.state = {
          inLink: false,
          inRawBlock: false,
          top: true
        };
        const rules = {
          other,
          block: block.normal,
          inline: inline.normal
        };
        if (this.options.pedantic) {
          rules.block = block.pedantic;
          rules.inline = inline.pedantic;
        } else if (this.options.gfm) {
          rules.block = block.gfm;
          if (this.options.breaks) {
            rules.inline = inline.breaks;
          } else {
            rules.inline = inline.gfm;
          }
        }
        this.tokenizer.rules = rules;
      }
      /**
       * Expose Rules
       */
      static get rules() {
        return {
          block,
          inline
        };
      }
      /**
       * Static Lex Method
       */
      static lex(src, options2) {
        const lexer2 = new __Lexer(options2);
        return lexer2.lex(src);
      }
      /**
       * Static Lex Inline Method
       */
      static lexInline(src, options2) {
        const lexer2 = new __Lexer(options2);
        return lexer2.inlineTokens(src);
      }
      /**
       * Preprocessing
       */
      lex(src) {
        src = src.replace(other.carriageReturn, "\n");
        this.blockTokens(src, this.tokens);
        for (let i = 0; i < this.inlineQueue.length; i++) {
          const next = this.inlineQueue[i];
          this.inlineTokens(next.src, next.tokens);
        }
        this.inlineQueue = [];
        return this.tokens;
      }
      blockTokens(src, tokens = [], lastParagraphClipped = false) {
        if (this.options.pedantic) {
          src = src.replace(other.tabCharGlobal, "    ").replace(other.spaceLine, "");
        }
        while (src) {
          let token;
          if (this.options.extensions?.block?.some((extTokenizer) => {
            if (token = extTokenizer.call({ lexer: this }, src, tokens)) {
              src = src.substring(token.raw.length);
              tokens.push(token);
              return true;
            }
            return false;
          })) {
            continue;
          }
          if (token = this.tokenizer.space(src)) {
            src = src.substring(token.raw.length);
            const lastToken = tokens.at(-1);
            if (token.raw.length === 1 && lastToken !== void 0) {
              lastToken.raw += "\n";
            } else {
              tokens.push(token);
            }
            continue;
          }
          if (token = this.tokenizer.code(src)) {
            src = src.substring(token.raw.length);
            const lastToken = tokens.at(-1);
            if (lastToken?.type === "paragraph" || lastToken?.type === "text") {
              lastToken.raw += "\n" + token.raw;
              lastToken.text += "\n" + token.text;
              this.inlineQueue.at(-1).src = lastToken.text;
            } else {
              tokens.push(token);
            }
            continue;
          }
          if (token = this.tokenizer.fences(src)) {
            src = src.substring(token.raw.length);
            tokens.push(token);
            continue;
          }
          if (token = this.tokenizer.heading(src)) {
            src = src.substring(token.raw.length);
            tokens.push(token);
            continue;
          }
          if (token = this.tokenizer.hr(src)) {
            src = src.substring(token.raw.length);
            tokens.push(token);
            continue;
          }
          if (token = this.tokenizer.blockquote(src)) {
            src = src.substring(token.raw.length);
            tokens.push(token);
            continue;
          }
          if (token = this.tokenizer.list(src)) {
            src = src.substring(token.raw.length);
            tokens.push(token);
            continue;
          }
          if (token = this.tokenizer.html(src)) {
            src = src.substring(token.raw.length);
            tokens.push(token);
            continue;
          }
          if (token = this.tokenizer.def(src)) {
            src = src.substring(token.raw.length);
            const lastToken = tokens.at(-1);
            if (lastToken?.type === "paragraph" || lastToken?.type === "text") {
              lastToken.raw += "\n" + token.raw;
              lastToken.text += "\n" + token.raw;
              this.inlineQueue.at(-1).src = lastToken.text;
            } else if (!this.tokens.links[token.tag]) {
              this.tokens.links[token.tag] = {
                href: token.href,
                title: token.title
              };
            }
            continue;
          }
          if (token = this.tokenizer.table(src)) {
            src = src.substring(token.raw.length);
            tokens.push(token);
            continue;
          }
          if (token = this.tokenizer.lheading(src)) {
            src = src.substring(token.raw.length);
            tokens.push(token);
            continue;
          }
          let cutSrc = src;
          if (this.options.extensions?.startBlock) {
            let startIndex = Infinity;
            const tempSrc = src.slice(1);
            let tempStart;
            this.options.extensions.startBlock.forEach((getStartIndex) => {
              tempStart = getStartIndex.call({ lexer: this }, tempSrc);
              if (typeof tempStart === "number" && tempStart >= 0) {
                startIndex = Math.min(startIndex, tempStart);
              }
            });
            if (startIndex < Infinity && startIndex >= 0) {
              cutSrc = src.substring(0, startIndex + 1);
            }
          }
          if (this.state.top && (token = this.tokenizer.paragraph(cutSrc))) {
            const lastToken = tokens.at(-1);
            if (lastParagraphClipped && lastToken?.type === "paragraph") {
              lastToken.raw += "\n" + token.raw;
              lastToken.text += "\n" + token.text;
              this.inlineQueue.pop();
              this.inlineQueue.at(-1).src = lastToken.text;
            } else {
              tokens.push(token);
            }
            lastParagraphClipped = cutSrc.length !== src.length;
            src = src.substring(token.raw.length);
            continue;
          }
          if (token = this.tokenizer.text(src)) {
            src = src.substring(token.raw.length);
            const lastToken = tokens.at(-1);
            if (lastToken?.type === "text") {
              lastToken.raw += "\n" + token.raw;
              lastToken.text += "\n" + token.text;
              this.inlineQueue.pop();
              this.inlineQueue.at(-1).src = lastToken.text;
            } else {
              tokens.push(token);
            }
            continue;
          }
          if (src) {
            const errMsg = "Infinite loop on byte: " + src.charCodeAt(0);
            if (this.options.silent) {
              console.error(errMsg);
              break;
            } else {
              throw new Error(errMsg);
            }
          }
        }
        this.state.top = true;
        return tokens;
      }
      inline(src, tokens = []) {
        this.inlineQueue.push({ src, tokens });
        return tokens;
      }
      /**
       * Lexing/Compiling
       */
      inlineTokens(src, tokens = []) {
        let maskedSrc = src;
        let match = null;
        if (this.tokens.links) {
          const links = Object.keys(this.tokens.links);
          if (links.length > 0) {
            while ((match = this.tokenizer.rules.inline.reflinkSearch.exec(maskedSrc)) != null) {
              if (links.includes(match[0].slice(match[0].lastIndexOf("[") + 1, -1))) {
                maskedSrc = maskedSrc.slice(0, match.index) + "[" + "a".repeat(match[0].length - 2) + "]" + maskedSrc.slice(this.tokenizer.rules.inline.reflinkSearch.lastIndex);
              }
            }
          }
        }
        while ((match = this.tokenizer.rules.inline.anyPunctuation.exec(maskedSrc)) != null) {
          maskedSrc = maskedSrc.slice(0, match.index) + "++" + maskedSrc.slice(this.tokenizer.rules.inline.anyPunctuation.lastIndex);
        }
        while ((match = this.tokenizer.rules.inline.blockSkip.exec(maskedSrc)) != null) {
          maskedSrc = maskedSrc.slice(0, match.index) + "[" + "a".repeat(match[0].length - 2) + "]" + maskedSrc.slice(this.tokenizer.rules.inline.blockSkip.lastIndex);
        }
        let keepPrevChar = false;
        let prevChar = "";
        while (src) {
          if (!keepPrevChar) {
            prevChar = "";
          }
          keepPrevChar = false;
          let token;
          if (this.options.extensions?.inline?.some((extTokenizer) => {
            if (token = extTokenizer.call({ lexer: this }, src, tokens)) {
              src = src.substring(token.raw.length);
              tokens.push(token);
              return true;
            }
            return false;
          })) {
            continue;
          }
          if (token = this.tokenizer.escape(src)) {
            src = src.substring(token.raw.length);
            tokens.push(token);
            continue;
          }
          if (token = this.tokenizer.tag(src)) {
            src = src.substring(token.raw.length);
            tokens.push(token);
            continue;
          }
          if (token = this.tokenizer.link(src)) {
            src = src.substring(token.raw.length);
            tokens.push(token);
            continue;
          }
          if (token = this.tokenizer.reflink(src, this.tokens.links)) {
            src = src.substring(token.raw.length);
            const lastToken = tokens.at(-1);
            if (token.type === "text" && lastToken?.type === "text") {
              lastToken.raw += token.raw;
              lastToken.text += token.text;
            } else {
              tokens.push(token);
            }
            continue;
          }
          if (token = this.tokenizer.emStrong(src, maskedSrc, prevChar)) {
            src = src.substring(token.raw.length);
            tokens.push(token);
            continue;
          }
          if (token = this.tokenizer.codespan(src)) {
            src = src.substring(token.raw.length);
            tokens.push(token);
            continue;
          }
          if (token = this.tokenizer.br(src)) {
            src = src.substring(token.raw.length);
            tokens.push(token);
            continue;
          }
          if (token = this.tokenizer.del(src)) {
            src = src.substring(token.raw.length);
            tokens.push(token);
            continue;
          }
          if (token = this.tokenizer.autolink(src)) {
            src = src.substring(token.raw.length);
            tokens.push(token);
            continue;
          }
          if (!this.state.inLink && (token = this.tokenizer.url(src))) {
            src = src.substring(token.raw.length);
            tokens.push(token);
            continue;
          }
          let cutSrc = src;
          if (this.options.extensions?.startInline) {
            let startIndex = Infinity;
            const tempSrc = src.slice(1);
            let tempStart;
            this.options.extensions.startInline.forEach((getStartIndex) => {
              tempStart = getStartIndex.call({ lexer: this }, tempSrc);
              if (typeof tempStart === "number" && tempStart >= 0) {
                startIndex = Math.min(startIndex, tempStart);
              }
            });
            if (startIndex < Infinity && startIndex >= 0) {
              cutSrc = src.substring(0, startIndex + 1);
            }
          }
          if (token = this.tokenizer.inlineText(cutSrc)) {
            src = src.substring(token.raw.length);
            if (token.raw.slice(-1) !== "_") {
              prevChar = token.raw.slice(-1);
            }
            keepPrevChar = true;
            const lastToken = tokens.at(-1);
            if (lastToken?.type === "text") {
              lastToken.raw += token.raw;
              lastToken.text += token.text;
            } else {
              tokens.push(token);
            }
            continue;
          }
          if (src) {
            const errMsg = "Infinite loop on byte: " + src.charCodeAt(0);
            if (this.options.silent) {
              console.error(errMsg);
              break;
            } else {
              throw new Error(errMsg);
            }
          }
        }
        return tokens;
      }
    };
    _Renderer = class {
      // set by the parser
      constructor(options2) {
        __publicField(this, "options");
        __publicField(this, "parser");
        this.options = options2 || _defaults;
      }
      space(token) {
        return "";
      }
      code({ text, lang, escaped }) {
        const langString = (lang || "").match(other.notSpaceStart)?.[0];
        const code = text.replace(other.endingNewline, "") + "\n";
        if (!langString) {
          return "<pre><code>" + (escaped ? code : escape2(code, true)) + "</code></pre>\n";
        }
        return '<pre><code class="language-' + escape2(langString) + '">' + (escaped ? code : escape2(code, true)) + "</code></pre>\n";
      }
      blockquote({ tokens }) {
        const body = this.parser.parse(tokens);
        return `<blockquote>
${body}</blockquote>
`;
      }
      html({ text }) {
        return text;
      }
      heading({ tokens, depth }) {
        return `<h${depth}>${this.parser.parseInline(tokens)}</h${depth}>
`;
      }
      hr(token) {
        return "<hr>\n";
      }
      list(token) {
        const ordered = token.ordered;
        const start = token.start;
        let body = "";
        for (let j = 0; j < token.items.length; j++) {
          const item = token.items[j];
          body += this.listitem(item);
        }
        const type = ordered ? "ol" : "ul";
        const startAttr = ordered && start !== 1 ? ' start="' + start + '"' : "";
        return "<" + type + startAttr + ">\n" + body + "</" + type + ">\n";
      }
      listitem(item) {
        let itemBody = "";
        if (item.task) {
          const checkbox = this.checkbox({ checked: !!item.checked });
          if (item.loose) {
            if (item.tokens[0]?.type === "paragraph") {
              item.tokens[0].text = checkbox + " " + item.tokens[0].text;
              if (item.tokens[0].tokens && item.tokens[0].tokens.length > 0 && item.tokens[0].tokens[0].type === "text") {
                item.tokens[0].tokens[0].text = checkbox + " " + escape2(item.tokens[0].tokens[0].text);
                item.tokens[0].tokens[0].escaped = true;
              }
            } else {
              item.tokens.unshift({
                type: "text",
                raw: checkbox + " ",
                text: checkbox + " ",
                escaped: true
              });
            }
          } else {
            itemBody += checkbox + " ";
          }
        }
        itemBody += this.parser.parse(item.tokens, !!item.loose);
        return `<li>${itemBody}</li>
`;
      }
      checkbox({ checked }) {
        return "<input " + (checked ? 'checked="" ' : "") + 'disabled="" type="checkbox">';
      }
      paragraph({ tokens }) {
        return `<p>${this.parser.parseInline(tokens)}</p>
`;
      }
      table(token) {
        let header = "";
        let cell = "";
        for (let j = 0; j < token.header.length; j++) {
          cell += this.tablecell(token.header[j]);
        }
        header += this.tablerow({ text: cell });
        let body = "";
        for (let j = 0; j < token.rows.length; j++) {
          const row = token.rows[j];
          cell = "";
          for (let k = 0; k < row.length; k++) {
            cell += this.tablecell(row[k]);
          }
          body += this.tablerow({ text: cell });
        }
        if (body) body = `<tbody>${body}</tbody>`;
        return "<table>\n<thead>\n" + header + "</thead>\n" + body + "</table>\n";
      }
      tablerow({ text }) {
        return `<tr>
${text}</tr>
`;
      }
      tablecell(token) {
        const content = this.parser.parseInline(token.tokens);
        const type = token.header ? "th" : "td";
        const tag2 = token.align ? `<${type} align="${token.align}">` : `<${type}>`;
        return tag2 + content + `</${type}>
`;
      }
      /**
       * span level renderer
       */
      strong({ tokens }) {
        return `<strong>${this.parser.parseInline(tokens)}</strong>`;
      }
      em({ tokens }) {
        return `<em>${this.parser.parseInline(tokens)}</em>`;
      }
      codespan({ text }) {
        return `<code>${escape2(text, true)}</code>`;
      }
      br(token) {
        return "<br>";
      }
      del({ tokens }) {
        return `<del>${this.parser.parseInline(tokens)}</del>`;
      }
      link({ href, title, tokens }) {
        const text = this.parser.parseInline(tokens);
        const cleanHref = cleanUrl(href);
        if (cleanHref === null) {
          return text;
        }
        href = cleanHref;
        let out = '<a href="' + href + '"';
        if (title) {
          out += ' title="' + escape2(title) + '"';
        }
        out += ">" + text + "</a>";
        return out;
      }
      image({ href, title, text, tokens }) {
        if (tokens) {
          text = this.parser.parseInline(tokens, this.parser.textRenderer);
        }
        const cleanHref = cleanUrl(href);
        if (cleanHref === null) {
          return escape2(text);
        }
        href = cleanHref;
        let out = `<img src="${href}" alt="${text}"`;
        if (title) {
          out += ` title="${escape2(title)}"`;
        }
        out += ">";
        return out;
      }
      text(token) {
        return "tokens" in token && token.tokens ? this.parser.parseInline(token.tokens) : "escaped" in token && token.escaped ? token.text : escape2(token.text);
      }
    };
    _TextRenderer = class {
      // no need for block level renderers
      strong({ text }) {
        return text;
      }
      em({ text }) {
        return text;
      }
      codespan({ text }) {
        return text;
      }
      del({ text }) {
        return text;
      }
      html({ text }) {
        return text;
      }
      text({ text }) {
        return text;
      }
      link({ text }) {
        return "" + text;
      }
      image({ text }) {
        return "" + text;
      }
      br() {
        return "";
      }
    };
    _Parser = class __Parser {
      constructor(options2) {
        __publicField(this, "options");
        __publicField(this, "renderer");
        __publicField(this, "textRenderer");
        this.options = options2 || _defaults;
        this.options.renderer = this.options.renderer || new _Renderer();
        this.renderer = this.options.renderer;
        this.renderer.options = this.options;
        this.renderer.parser = this;
        this.textRenderer = new _TextRenderer();
      }
      /**
       * Static Parse Method
       */
      static parse(tokens, options2) {
        const parser2 = new __Parser(options2);
        return parser2.parse(tokens);
      }
      /**
       * Static Parse Inline Method
       */
      static parseInline(tokens, options2) {
        const parser2 = new __Parser(options2);
        return parser2.parseInline(tokens);
      }
      /**
       * Parse Loop
       */
      parse(tokens, top = true) {
        let out = "";
        for (let i = 0; i < tokens.length; i++) {
          const anyToken = tokens[i];
          if (this.options.extensions?.renderers?.[anyToken.type]) {
            const genericToken = anyToken;
            const ret = this.options.extensions.renderers[genericToken.type].call({ parser: this }, genericToken);
            if (ret !== false || !["space", "hr", "heading", "code", "table", "blockquote", "list", "html", "paragraph", "text"].includes(genericToken.type)) {
              out += ret || "";
              continue;
            }
          }
          const token = anyToken;
          switch (token.type) {
            case "space": {
              out += this.renderer.space(token);
              continue;
            }
            case "hr": {
              out += this.renderer.hr(token);
              continue;
            }
            case "heading": {
              out += this.renderer.heading(token);
              continue;
            }
            case "code": {
              out += this.renderer.code(token);
              continue;
            }
            case "table": {
              out += this.renderer.table(token);
              continue;
            }
            case "blockquote": {
              out += this.renderer.blockquote(token);
              continue;
            }
            case "list": {
              out += this.renderer.list(token);
              continue;
            }
            case "html": {
              out += this.renderer.html(token);
              continue;
            }
            case "paragraph": {
              out += this.renderer.paragraph(token);
              continue;
            }
            case "text": {
              let textToken = token;
              let body = this.renderer.text(textToken);
              while (i + 1 < tokens.length && tokens[i + 1].type === "text") {
                textToken = tokens[++i];
                body += "\n" + this.renderer.text(textToken);
              }
              if (top) {
                out += this.renderer.paragraph({
                  type: "paragraph",
                  raw: body,
                  text: body,
                  tokens: [{ type: "text", raw: body, text: body, escaped: true }]
                });
              } else {
                out += body;
              }
              continue;
            }
            default: {
              const errMsg = 'Token with "' + token.type + '" type was not found.';
              if (this.options.silent) {
                console.error(errMsg);
                return "";
              } else {
                throw new Error(errMsg);
              }
            }
          }
        }
        return out;
      }
      /**
       * Parse Inline Tokens
       */
      parseInline(tokens, renderer = this.renderer) {
        let out = "";
        for (let i = 0; i < tokens.length; i++) {
          const anyToken = tokens[i];
          if (this.options.extensions?.renderers?.[anyToken.type]) {
            const ret = this.options.extensions.renderers[anyToken.type].call({ parser: this }, anyToken);
            if (ret !== false || !["escape", "html", "link", "image", "strong", "em", "codespan", "br", "del", "text"].includes(anyToken.type)) {
              out += ret || "";
              continue;
            }
          }
          const token = anyToken;
          switch (token.type) {
            case "escape": {
              out += renderer.text(token);
              break;
            }
            case "html": {
              out += renderer.html(token);
              break;
            }
            case "link": {
              out += renderer.link(token);
              break;
            }
            case "image": {
              out += renderer.image(token);
              break;
            }
            case "strong": {
              out += renderer.strong(token);
              break;
            }
            case "em": {
              out += renderer.em(token);
              break;
            }
            case "codespan": {
              out += renderer.codespan(token);
              break;
            }
            case "br": {
              out += renderer.br(token);
              break;
            }
            case "del": {
              out += renderer.del(token);
              break;
            }
            case "text": {
              out += renderer.text(token);
              break;
            }
            default: {
              const errMsg = 'Token with "' + token.type + '" type was not found.';
              if (this.options.silent) {
                console.error(errMsg);
                return "";
              } else {
                throw new Error(errMsg);
              }
            }
          }
        }
        return out;
      }
    };
    _Hooks = (_a = class {
      constructor(options2) {
        __publicField(this, "options");
        __publicField(this, "block");
        this.options = options2 || _defaults;
      }
      /**
       * Process markdown before marked
       */
      preprocess(markdown) {
        return markdown;
      }
      /**
       * Process HTML after marked is finished
       */
      postprocess(html2) {
        return html2;
      }
      /**
       * Process all tokens before walk tokens
       */
      processAllTokens(tokens) {
        return tokens;
      }
      /**
       * Provide function to tokenize markdown
       */
      provideLexer() {
        return this.block ? _Lexer.lex : _Lexer.lexInline;
      }
      /**
       * Provide function to parse tokens
       */
      provideParser() {
        return this.block ? _Parser.parse : _Parser.parseInline;
      }
    }, __publicField(_a, "passThroughHooks", /* @__PURE__ */ new Set([
      "preprocess",
      "postprocess",
      "processAllTokens"
    ])), _a);
    Marked = class {
      constructor(...args) {
        __publicField(this, "defaults", _getDefaults());
        __publicField(this, "options", this.setOptions);
        __publicField(this, "parse", this.parseMarkdown(true));
        __publicField(this, "parseInline", this.parseMarkdown(false));
        __publicField(this, "Parser", _Parser);
        __publicField(this, "Renderer", _Renderer);
        __publicField(this, "TextRenderer", _TextRenderer);
        __publicField(this, "Lexer", _Lexer);
        __publicField(this, "Tokenizer", _Tokenizer);
        __publicField(this, "Hooks", _Hooks);
        this.use(...args);
      }
      /**
       * Run callback for every token
       */
      walkTokens(tokens, callback) {
        let values = [];
        for (const token of tokens) {
          values = values.concat(callback.call(this, token));
          switch (token.type) {
            case "table": {
              const tableToken = token;
              for (const cell of tableToken.header) {
                values = values.concat(this.walkTokens(cell.tokens, callback));
              }
              for (const row of tableToken.rows) {
                for (const cell of row) {
                  values = values.concat(this.walkTokens(cell.tokens, callback));
                }
              }
              break;
            }
            case "list": {
              const listToken = token;
              values = values.concat(this.walkTokens(listToken.items, callback));
              break;
            }
            default: {
              const genericToken = token;
              if (this.defaults.extensions?.childTokens?.[genericToken.type]) {
                this.defaults.extensions.childTokens[genericToken.type].forEach((childTokens) => {
                  const tokens2 = genericToken[childTokens].flat(Infinity);
                  values = values.concat(this.walkTokens(tokens2, callback));
                });
              } else if (genericToken.tokens) {
                values = values.concat(this.walkTokens(genericToken.tokens, callback));
              }
            }
          }
        }
        return values;
      }
      use(...args) {
        const extensions = this.defaults.extensions || { renderers: {}, childTokens: {} };
        args.forEach((pack) => {
          const opts = { ...pack };
          opts.async = this.defaults.async || opts.async || false;
          if (pack.extensions) {
            pack.extensions.forEach((ext) => {
              if (!ext.name) {
                throw new Error("extension name required");
              }
              if ("renderer" in ext) {
                const prevRenderer = extensions.renderers[ext.name];
                if (prevRenderer) {
                  extensions.renderers[ext.name] = function(...args2) {
                    let ret = ext.renderer.apply(this, args2);
                    if (ret === false) {
                      ret = prevRenderer.apply(this, args2);
                    }
                    return ret;
                  };
                } else {
                  extensions.renderers[ext.name] = ext.renderer;
                }
              }
              if ("tokenizer" in ext) {
                if (!ext.level || ext.level !== "block" && ext.level !== "inline") {
                  throw new Error("extension level must be 'block' or 'inline'");
                }
                const extLevel = extensions[ext.level];
                if (extLevel) {
                  extLevel.unshift(ext.tokenizer);
                } else {
                  extensions[ext.level] = [ext.tokenizer];
                }
                if (ext.start) {
                  if (ext.level === "block") {
                    if (extensions.startBlock) {
                      extensions.startBlock.push(ext.start);
                    } else {
                      extensions.startBlock = [ext.start];
                    }
                  } else if (ext.level === "inline") {
                    if (extensions.startInline) {
                      extensions.startInline.push(ext.start);
                    } else {
                      extensions.startInline = [ext.start];
                    }
                  }
                }
              }
              if ("childTokens" in ext && ext.childTokens) {
                extensions.childTokens[ext.name] = ext.childTokens;
              }
            });
            opts.extensions = extensions;
          }
          if (pack.renderer) {
            const renderer = this.defaults.renderer || new _Renderer(this.defaults);
            for (const prop in pack.renderer) {
              if (!(prop in renderer)) {
                throw new Error(`renderer '${prop}' does not exist`);
              }
              if (["options", "parser"].includes(prop)) {
                continue;
              }
              const rendererProp = prop;
              const rendererFunc = pack.renderer[rendererProp];
              const prevRenderer = renderer[rendererProp];
              renderer[rendererProp] = (...args2) => {
                let ret = rendererFunc.apply(renderer, args2);
                if (ret === false) {
                  ret = prevRenderer.apply(renderer, args2);
                }
                return ret || "";
              };
            }
            opts.renderer = renderer;
          }
          if (pack.tokenizer) {
            const tokenizer = this.defaults.tokenizer || new _Tokenizer(this.defaults);
            for (const prop in pack.tokenizer) {
              if (!(prop in tokenizer)) {
                throw new Error(`tokenizer '${prop}' does not exist`);
              }
              if (["options", "rules", "lexer"].includes(prop)) {
                continue;
              }
              const tokenizerProp = prop;
              const tokenizerFunc = pack.tokenizer[tokenizerProp];
              const prevTokenizer = tokenizer[tokenizerProp];
              tokenizer[tokenizerProp] = (...args2) => {
                let ret = tokenizerFunc.apply(tokenizer, args2);
                if (ret === false) {
                  ret = prevTokenizer.apply(tokenizer, args2);
                }
                return ret;
              };
            }
            opts.tokenizer = tokenizer;
          }
          if (pack.hooks) {
            const hooks = this.defaults.hooks || new _Hooks();
            for (const prop in pack.hooks) {
              if (!(prop in hooks)) {
                throw new Error(`hook '${prop}' does not exist`);
              }
              if (["options", "block"].includes(prop)) {
                continue;
              }
              const hooksProp = prop;
              const hooksFunc = pack.hooks[hooksProp];
              const prevHook = hooks[hooksProp];
              if (_Hooks.passThroughHooks.has(prop)) {
                hooks[hooksProp] = (arg) => {
                  if (this.defaults.async) {
                    return Promise.resolve(hooksFunc.call(hooks, arg)).then((ret2) => {
                      return prevHook.call(hooks, ret2);
                    });
                  }
                  const ret = hooksFunc.call(hooks, arg);
                  return prevHook.call(hooks, ret);
                };
              } else {
                hooks[hooksProp] = (...args2) => {
                  let ret = hooksFunc.apply(hooks, args2);
                  if (ret === false) {
                    ret = prevHook.apply(hooks, args2);
                  }
                  return ret;
                };
              }
            }
            opts.hooks = hooks;
          }
          if (pack.walkTokens) {
            const walkTokens2 = this.defaults.walkTokens;
            const packWalktokens = pack.walkTokens;
            opts.walkTokens = function(token) {
              let values = [];
              values.push(packWalktokens.call(this, token));
              if (walkTokens2) {
                values = values.concat(walkTokens2.call(this, token));
              }
              return values;
            };
          }
          this.defaults = { ...this.defaults, ...opts };
        });
        return this;
      }
      setOptions(opt) {
        this.defaults = { ...this.defaults, ...opt };
        return this;
      }
      lexer(src, options2) {
        return _Lexer.lex(src, options2 ?? this.defaults);
      }
      parser(tokens, options2) {
        return _Parser.parse(tokens, options2 ?? this.defaults);
      }
      parseMarkdown(blockType) {
        const parse2 = (src, options2) => {
          const origOpt = { ...options2 };
          const opt = { ...this.defaults, ...origOpt };
          const throwError = this.onError(!!opt.silent, !!opt.async);
          if (this.defaults.async === true && origOpt.async === false) {
            return throwError(new Error("marked(): The async option was set to true by an extension. Remove async: false from the parse options object to return a Promise."));
          }
          if (typeof src === "undefined" || src === null) {
            return throwError(new Error("marked(): input parameter is undefined or null"));
          }
          if (typeof src !== "string") {
            return throwError(new Error("marked(): input parameter is of type " + Object.prototype.toString.call(src) + ", string expected"));
          }
          if (opt.hooks) {
            opt.hooks.options = opt;
            opt.hooks.block = blockType;
          }
          const lexer2 = opt.hooks ? opt.hooks.provideLexer() : blockType ? _Lexer.lex : _Lexer.lexInline;
          const parser2 = opt.hooks ? opt.hooks.provideParser() : blockType ? _Parser.parse : _Parser.parseInline;
          if (opt.async) {
            return Promise.resolve(opt.hooks ? opt.hooks.preprocess(src) : src).then((src2) => lexer2(src2, opt)).then((tokens) => opt.hooks ? opt.hooks.processAllTokens(tokens) : tokens).then((tokens) => opt.walkTokens ? Promise.all(this.walkTokens(tokens, opt.walkTokens)).then(() => tokens) : tokens).then((tokens) => parser2(tokens, opt)).then((html2) => opt.hooks ? opt.hooks.postprocess(html2) : html2).catch(throwError);
          }
          try {
            if (opt.hooks) {
              src = opt.hooks.preprocess(src);
            }
            let tokens = lexer2(src, opt);
            if (opt.hooks) {
              tokens = opt.hooks.processAllTokens(tokens);
            }
            if (opt.walkTokens) {
              this.walkTokens(tokens, opt.walkTokens);
            }
            let html2 = parser2(tokens, opt);
            if (opt.hooks) {
              html2 = opt.hooks.postprocess(html2);
            }
            return html2;
          } catch (e) {
            return throwError(e);
          }
        };
        return parse2;
      }
      onError(silent, async) {
        return (e) => {
          e.message += "\nPlease report this to https://github.com/markedjs/marked.";
          if (silent) {
            const msg = "<p>An error occurred:</p><pre>" + escape2(e.message + "", true) + "</pre>";
            if (async) {
              return Promise.resolve(msg);
            }
            return msg;
          }
          if (async) {
            return Promise.reject(e);
          }
          throw e;
        };
      }
    };
    markedInstance = new Marked();
    marked.options = marked.setOptions = function(options2) {
      markedInstance.setOptions(options2);
      marked.defaults = markedInstance.defaults;
      changeDefaults(marked.defaults);
      return marked;
    };
    marked.getDefaults = _getDefaults;
    marked.defaults = _defaults;
    marked.use = function(...args) {
      markedInstance.use(...args);
      marked.defaults = markedInstance.defaults;
      changeDefaults(marked.defaults);
      return marked;
    };
    marked.walkTokens = function(tokens, callback) {
      return markedInstance.walkTokens(tokens, callback);
    };
    marked.parseInline = markedInstance.parseInline;
    marked.Parser = _Parser;
    marked.parser = _Parser.parse;
    marked.Renderer = _Renderer;
    marked.TextRenderer = _TextRenderer;
    marked.Lexer = _Lexer;
    marked.lexer = _Lexer.lex;
    marked.Tokenizer = _Tokenizer;
    marked.Hooks = _Hooks;
    marked.parse = marked;
    options = marked.options;
    setOptions = marked.setOptions;
    use = marked.use;
    walkTokens = marked.walkTokens;
    parseInline = marked.parseInline;
    parser = _Parser.parse;
    lexer = _Lexer.lex;
  }
});

// src/metadata/metadata-schema.ts
function isSupportedMetadataSchema(version) {
  return typeof version === "number" && Number.isInteger(version) && SUPPORTED_METADATA_SCHEMA_VERSIONS.has(version);
}
var METADATA_BLOCK_ID, METADATA_COMMENT_START, METADATA_COMMENT_END, METADATA_SCHEMA_VERSION, SUPPORTED_METADATA_SCHEMA_VERSIONS;
var init_metadata_schema = __esm({
  "src/metadata/metadata-schema.ts"() {
    "use strict";
    METADATA_BLOCK_ID = "obsidian-wiki-sync-metadata";
    METADATA_COMMENT_START = "<!-- obsidian-wiki-sync:metadata:start -->";
    METADATA_COMMENT_END = "<!-- obsidian-wiki-sync:metadata:end -->";
    METADATA_SCHEMA_VERSION = 1;
    SUPPORTED_METADATA_SCHEMA_VERSIONS = /* @__PURE__ */ new Set([1]);
  }
});

// src/metadata/metadata-block.ts
function findMetadataBlocks(markdown) {
  const blocks = [];
  const fenceRe = /(?:<!--\s*obsidian-wiki-sync:metadata:start\s*-->\s*)?(`{3,}|~{3,})(ya?ml)[ \t]*\r?\n([\s\S]*?)\r?\n\1[ \t]*(?:\r?\n)?(?:<!--\s*obsidian-wiki-sync:metadata:end\s*-->)?/gi;
  let match;
  while ((match = fenceRe.exec(markdown)) !== null) {
    const yamlBody = match[3] ?? "";
    if (!yamlBody.includes(METADATA_BLOCK_ID)) continue;
    blocks.push({
      raw: match[0],
      start: match.index,
      end: match.index + match[0].length,
      yamlBody,
      fenceChar: match[1][0],
      fenceLen: match[1].length
    });
  }
  return blocks;
}
function parseMetadataYaml(yamlBody, rawBlock) {
  const diagnostics = [];
  let parsed;
  try {
    parsed = parse(yamlBody);
  } catch (error) {
    diagnostics.push({
      code: "metadata-block-invalid",
      message: error instanceof Error ? error.message : String(error)
    });
    return { status: "invalid", rawBlock, diagnostics };
  }
  if (!isRecord5(parsed) || !(METADATA_BLOCK_ID in parsed)) {
    diagnostics.push({
      code: "metadata-block-invalid",
      message: `missing root key ${METADATA_BLOCK_ID}`
    });
    return { status: "invalid", rawBlock, diagnostics };
  }
  const root = parsed[METADATA_BLOCK_ID];
  if (!isRecord5(root)) {
    diagnostics.push({
      code: "metadata-block-invalid",
      message: `${METADATA_BLOCK_ID} must be a mapping`
    });
    return { status: "invalid", rawBlock, diagnostics };
  }
  const schemaVersion = root.schemaVersion;
  if (!isSupportedMetadataSchema(schemaVersion)) {
    diagnostics.push({
      code: "metadata-schema-unsupported",
      message: `unsupported metadata schemaVersion: ${String(schemaVersion)}`
    });
    return {
      status: "unsupported",
      schemaVersion: typeof schemaVersion === "number" ? schemaVersion : void 0,
      rawBlock,
      diagnostics
    };
  }
  const properties = isRecord5(root.properties) ? root.properties : {};
  for (const key of Object.keys(root)) {
    if (key === "schemaVersion" || key === "properties") continue;
  }
  return {
    status: "ok",
    properties: { ...properties },
    schemaVersion,
    rawBlock,
    diagnostics
  };
}
function chooseFence(content, char = "`") {
  let max = 2;
  const re = char === "`" ? /`+/g : /~+/g;
  let m;
  while ((m = re.exec(content)) !== null) {
    if (m[0].length > max) max = m[0].length;
  }
  return char.repeat(max + 1);
}
function wrapMetadataBlock(yamlInner) {
  const fence = chooseFence(yamlInner, "`");
  return [
    METADATA_COMMENT_START,
    `${fence}yaml`,
    yamlInner.trimEnd(),
    fence,
    METADATA_COMMENT_END
  ].join("\n");
}
var init_metadata_block = __esm({
  "src/metadata/metadata-block.ts"() {
    "use strict";
    init_browser();
    init_metadata_schema();
    init_wiki_properties();
  }
});

// src/metadata/metadata-codec.ts
function decodeMetadataBlock(markdown) {
  return defaultMetadataCodec.decode(markdown);
}
var MetadataCodecError, YamlMetadataCodec, defaultMetadataCodec;
var init_metadata_codec = __esm({
  "src/metadata/metadata-codec.ts"() {
    "use strict";
    init_browser();
    init_metadata_block();
    init_metadata_schema();
    init_frontmatter_parser();
    MetadataCodecError = class extends Error {
      constructor(message, result) {
        super(message);
        this.name = "MetadataCodecError";
        this.result = result;
      }
    };
    YamlMetadataCodec = class {
      encode(properties) {
        const payload = {
          [METADATA_BLOCK_ID]: {
            schemaVersion: METADATA_SCHEMA_VERSION,
            properties: properties ?? {}
          }
        };
        const yamlInner = stringify3(payload).trimEnd();
        return wrapMetadataBlock(yamlInner);
      }
      decode(markdown) {
        const blocks = findMetadataBlocks(markdown);
        if (blocks.length === 0) {
          const diagnostics = [
            { code: "metadata-block-missing", message: "metadata block not found" }
          ];
          return { status: "missing", diagnostics };
        }
        if (blocks.length > 1) {
          const diagnostics = [
            {
              code: "metadata-block-duplicated",
              message: `found ${blocks.length} metadata blocks; refusing automatic write`
            }
          ];
          return {
            status: "duplicated",
            rawBlock: blocks.map((b) => b.raw).join("\n\n"),
            diagnostics
          };
        }
        return parseMetadataYaml(blocks[0].yamlBody, blocks[0].raw);
      }
      /**
       * Replace or insert the machine metadata block.
       * Throws MetadataCodecError when existing block is duplicated/invalid/unsupported
       * so callers cannot silently clear local attributes.
       */
      replace(markdown, properties) {
        const decoded = this.decode(markdown);
        if (decoded.status === "duplicated" || decoded.status === "invalid" || decoded.status === "unsupported") {
          throw new MetadataCodecError(
            `refusing to replace metadata block in status=${decoded.status}`,
            decoded
          );
        }
        const encoded = this.encode(properties);
        const blocks = findMetadataBlocks(markdown);
        if (blocks.length === 1) {
          return `${markdown.slice(0, blocks[0].start)}${encoded}${markdown.slice(blocks[0].end)}`;
        }
        const split = splitFrontmatter(markdown);
        if (split.fenceMatched) {
          const fmEnd = markdown.length - split.body.length;
          const head = markdown.slice(0, fmEnd).replace(/\s*$/, "\n");
          const body = split.body.replace(/^\r?\n/, "");
          return `${head}
${encoded}
${body}`;
        }
        return `${encoded}
${markdown}`;
      }
    };
    defaultMetadataCodec = new YamlMetadataCodec();
  }
});

// src/metadata/metadata-display.ts
function escapeHtml(text) {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function formatScalar(value) {
  if (value === null) return "null";
  if (value === void 0) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}
function renderPropertyRows(properties) {
  const keys = Object.keys(properties);
  if (keys.length === 0) {
    return "_\uFF08\u65E0\u7528\u6237\u5C5E\u6027\uFF09_";
  }
  const lines = ["| \u5C5E\u6027 | \u503C |", "| --- | --- |"];
  for (const key of keys) {
    const raw = properties[key];
    let cell;
    if (Array.isArray(raw)) {
      cell = raw.map((item) => formatScalar(item)).join(", ");
    } else if (raw !== null && typeof raw === "object") {
      cell = "`" + formatScalar(raw).replace(/\|/g, "\\|") + "`";
    } else {
      cell = formatScalar(raw).replace(/\|/g, "\\|");
    }
    const safeKey = key.replace(/\|/g, "\\|");
    lines.push("| " + safeKey + " | " + cell + " |");
  }
  return lines.join("\n");
}
function renderMetadataDisplay(properties, options2) {
  const mode = options2?.mode ?? "details";
  const table = renderPropertyRows(properties ?? {});
  const inner = mode === "details" ? [
    "<details>",
    "<summary>" + escapeHtml("\u6587\u6863\u5C5E\u6027\uFF08\u7531\u540C\u6B65\u63D2\u4EF6\u751F\u6210\uFF0C\u8BF7\u52FF\u5F53\u4F5C\u6570\u636E\u6E90\u7F16\u8F91\uFF09") + "</summary>",
    "",
    table,
    "",
    "</details>"
  ].join("\n") : ["### \u6587\u6863\u5C5E\u6027\uFF08\u6458\u8981\uFF09", "", table].join("\n");
  return [DISPLAY_COMMENT_START, inner, DISPLAY_COMMENT_END].join("\n");
}
function findMetadataDisplayBlocks(markdown) {
  const blocks = [];
  const re = new RegExp(DISPLAY_RE.source, "gi");
  let match;
  while ((match = re.exec(markdown)) !== null) {
    blocks.push({
      raw: match[0],
      start: match.index,
      end: match.index + match[0].length
    });
  }
  return blocks;
}
function stripMetadataDisplay(markdown) {
  const blocks = findMetadataDisplayBlocks(markdown);
  if (blocks.length === 0) return { content: markdown, hadDisplay: false };
  let content = markdown;
  for (let i = blocks.length - 1; i >= 0; i--) {
    const b = blocks[i];
    content = content.slice(0, b.start) + content.slice(b.end);
  }
  content = content.replace(/\n{3,}/g, "\n\n");
  return { content, hadDisplay: true };
}
function upsertMetadataDisplay(markdown, properties, options2) {
  const stripped = stripMetadataDisplay(markdown).content;
  const display = renderMetadataDisplay(properties, options2);
  const fenceRe = /(?:<!--\s*obsidian-wiki-sync:metadata:start\s*-->\s*)?(?:`{3,}|~{3,})ya?ml[ \t]*\r?\n[\s\S]*?\r?\n(?:`{3,}|~{3,})[ \t]*(?:\r?\n)?(?:<!--\s*obsidian-wiki-sync:metadata:end\s*-->)?/gi;
  let lastEnd = -1;
  let match;
  while ((match = fenceRe.exec(stripped)) !== null) {
    if ((match[0] ?? "").includes("obsidian-wiki-sync-metadata")) {
      lastEnd = match.index + match[0].length;
    }
  }
  if (lastEnd >= 0) {
    const before = stripped.slice(0, lastEnd).replace(/\s*$/, "\n");
    const after = stripped.slice(lastEnd).replace(/^\r?\n*/, "\n");
    return before + "\n" + display + "\n" + after;
  }
  return display + "\n" + stripped.replace(/^\r?\n*/, "");
}
var DISPLAY_COMMENT_START, DISPLAY_COMMENT_END, DISPLAY_RE;
var init_metadata_display = __esm({
  "src/metadata/metadata-display.ts"() {
    "use strict";
    DISPLAY_COMMENT_START = "<!-- obsidian-wiki-sync:display:start -->";
    DISPLAY_COMMENT_END = "<!-- obsidian-wiki-sync:display:end -->";
    DISPLAY_RE = /<!--\s*obsidian-wiki-sync:display:start\s*-->[\s\S]*?<!--\s*obsidian-wiki-sync:display:end\s*-->/gi;
  }
});

// src/storage/identity-index.ts
function identityIndexKey(input) {
  const siteId = input.siteId?.trim();
  if (!siteId) return void 0;
  if (input.remotePageId?.trim()) return `${siteId}::page:${input.remotePageId.trim()}`;
  const pageKey = input.pageKey?.trim();
  const documentId = input.documentId?.trim();
  const locale = input.locale?.trim();
  if (pageKey) return `${siteId}::key:${pageKey}`;
  if (documentId && locale) return `${siteId}::doc:${documentId}::${locale}`;
  return void 0;
}
function buildIdentityIndex(records) {
  const index = {};
  for (const [localPath, record] of Object.entries(records)) {
    const keys = [
      identityIndexKey({
        siteId: record.siteId,
        remotePageId: record.remotePageId
      }),
      identityIndexKey({
        siteId: record.siteId,
        pageKey: record.identity?.pageKey,
        documentId: record.identity?.documentId,
        locale: record.identity?.locale
      })
    ];
    for (const key of keys) {
      if (key) index[key] = localPath;
    }
  }
  return index;
}
var init_identity_index = __esm({
  "src/storage/identity-index.ts"() {
    "use strict";
  }
});

// src/transformer/unified-markdown.ts
function emptyUnifiedFlags() {
  return {
    needsVersionInitialization: false,
    needsDocumentId: false,
    legacyPathMismatch: false,
    wikiConflict: false,
    mappingFailed: false,
    identityConflict: false
  };
}
function createUnifiedMarkdown(input) {
  const flags = { ...emptyUnifiedFlags(), ...input.flags };
  if (!input.wiki.versionCode) flags.needsVersionInitialization = true;
  if (!input.wiki.documentId) flags.needsDocumentId = true;
  return {
    frontmatter: {
      wiki: { ...input.wiki },
      ...input.wikiUnknown ? { wikiUnknown: { ...input.wikiUnknown } } : {},
      obsidian: { ...input.obsidian },
      ...input.legacy && Object.keys(input.legacy).length > 0 ? { legacy: { ...input.legacy } } : {}
    },
    body: input.body,
    wikiPage: { ...input.wikiPage, ...input.wikiPage.tags ? { tags: [...input.wikiPage.tags] } : {} },
    resolvedPath: { ...input.resolvedPath },
    sourceFormat: input.sourceFormat,
    diagnostics: [...input.diagnostics ?? []],
    flags
  };
}
function derivePageTitle(obsidian, localPath, legacyTitle) {
  if (typeof obsidian.title === "string" && obsidian.title.trim()) return obsidian.title.trim();
  if (legacyTitle?.trim()) return legacyTitle.trim();
  const base = localPath.replace(/\\/g, "/").split("/").pop() || localPath;
  return base.replace(/\.md$/i, "") || base;
}
function stripLeadingNoise(body) {
  return body.replace(/^\uFEFF/, "").replace(/^\s+/, "");
}
var init_unified_markdown = __esm({
  "src/transformer/unified-markdown.ts"() {
    "use strict";
  }
});

// src/transformer/obsidian-to-unified.ts
function obsidianToUnified(input) {
  const classified = classifyFrontmatter(input.markdown);
  const mapped = input.pathMapper.resolveLocal(input.localPath, input.siteId);
  if (isMappingError(mapped)) {
    const code = mapped.code === "ambiguous" ? "mapping-ambiguous" : "mapping-failed";
    return {
      ok: false,
      code,
      message: mapped.message,
      diagnostics: [
        ...classified.diagnostics,
        { code, message: mapped.message }
      ],
      partial: void 0
    };
  }
  const fill = planPluginPropertyFill(classified, {
    mappedRemotePath: mapped.remotePath,
    remote: {},
    defaults: {
      locale: input.locale || mapped.locale || classified.wiki.locale,
      publishState: classified.wiki.publishState ?? "published"
    }
  });
  const locale = fill.wiki.locale || input.locale || mapped.locale || "";
  const title = derivePageTitle(
    classified.obsidian,
    mapped.localPath,
    fill.wiki.legacyTitle
  );
  const wikiPageTags = Array.isArray(classified.obsidian.tags) ? classified.obsidian.tags.filter((t) => typeof t === "string") : void 0;
  const diagnostics = [
    ...classified.diagnostics,
    ...fill.diagnostics
  ];
  const unified = createUnifiedMarkdown({
    wiki: fill.wiki,
    wikiUnknown: fill.wikiUnknown,
    obsidian: classified.obsidian,
    legacy: classified.legacy,
    body: classified.body.replace(/^\r?\n/, ""),
    wikiPage: {
      title,
      path: mapped.remotePath,
      locale,
      ...wikiPageTags && wikiPageTags.length > 0 ? { tags: wikiPageTags } : {}
    },
    resolvedPath: { ...mapped, locale: locale || mapped.locale },
    sourceFormat: "obsidian",
    diagnostics,
    flags: {
      needsVersionInitialization: fill.flags.needsVersionInitialization,
      needsDocumentId: fill.flags.needsDocumentId,
      legacyPathMismatch: fill.flags.legacyPathMismatch,
      wikiConflict: fill.flags.wikiNamespaceConflict || classified.wikiConflict,
      mappingFailed: false,
      identityConflict: false
    }
  });
  if (unified.flags.wikiConflict) {
    return {
      ok: false,
      code: "wiki-conflict",
      message: "wiki namespace conflict; refusing to prepare push",
      diagnostics: unified.diagnostics,
      partial: unified
    };
  }
  if (unified.flags.legacyPathMismatch) {
    return {
      ok: false,
      code: "write-blocked",
      message: "legacy path does not match mapped path; confirmation required",
      diagnostics: unified.diagnostics,
      partial: unified
    };
  }
  return { ok: true, value: unified, diagnostics: unified.diagnostics };
}
var init_obsidian_to_unified = __esm({
  "src/transformer/obsidian-to-unified.ts"() {
    "use strict";
    init_frontmatter_parser();
    init_metadata_migration();
    init_path_mapper();
    init_unified_markdown();
  }
});

// src/transformer/markdown-links.ts
function parseWikiLinkBody(body) {
  let text = body.trim();
  let alias;
  let sizeHint;
  const pipe = text.indexOf("|");
  if (pipe !== -1) {
    const right = text.slice(pipe + 1).trim();
    text = text.slice(0, pipe).trim();
    if (/^\d+(px|%)?$/.test(right) || /^\d+x\d+$/i.test(right)) sizeHint = right;
    else alias = right;
  }
  let heading2;
  const hash = text.indexOf("#");
  if (hash !== -1) {
    heading2 = text.slice(hash + 1).trim() || void 0;
    text = text.slice(0, hash).trim();
  }
  return { target: text, heading: heading2, alias, sizeHint };
}
function isAttachmentTarget(target) {
  return /\.(png|jpe?g|gif|webp|svg|pdf|mp[34]|wav|m4a|zip|canvas)$/i.test(target);
}
function defaultRemoteHref(target, heading2) {
  const cleaned = target.replace(/\\/g, "/").replace(/\.md$/i, "").replace(/^\/+/, "");
  const base = cleaned ? `/${cleaned}` : "/";
  if (!heading2) return base;
  const slug = heading2.trim().toLowerCase().replace(/\s+/g, "-");
  return `${base}#${encodeURIComponent(slug)}`;
}
var init_markdown_links = __esm({
  "src/transformer/markdown-links.ts"() {
    "use strict";
  }
});

// src/transformer/obsidian-syntax.ts
function convertObsidianSyntaxForWikiJs(content, options2 = {}) {
  const diagnostics = [];
  let transformed = false;
  const assetFolder = (options2.assetFolder ?? "attachments").replace(/^\/+|\/+$/g, "");
  const parts = splitFences(content);
  const out = [];
  for (const part of parts) {
    if (part.code) {
      out.push(part.text);
      continue;
    }
    out.push(
      part.text.replace(/(!)?\[\[([^\]]+)\]\]/g, (raw, embedMark, body) => {
        const embed = Boolean(embedMark);
        const link2 = { embed, raw, ...parseWikiLinkBody(body) };
        if (link2.sizeHint) {
          diagnostics.push({
            code: "syntax-passthrough",
            message: `unsupported sized embed kept as-is: ${raw}`
          });
          return raw;
        }
        if (!link2.target) {
          diagnostics.push({ code: "syntax-passthrough", message: `empty wiki-link kept as-is: ${raw}` });
          return raw;
        }
        if (embed && isAttachmentTarget(link2.target)) {
          const href2 = attachmentHref(link2.target, assetFolder);
          const label3 = link2.alias || fileBase(link2.target);
          transformed = true;
          return `![${escapeLabel(label3)}](${href2})`;
        }
        if (embed && !isAttachmentTarget(link2.target)) {
          diagnostics.push({
            code: "syntax-passthrough",
            message: `page embed converted to link (no transclusion): ${raw}`
          });
        }
        const resolved = options2.resolvePage?.(link2);
        const href = resolved?.href || defaultRemoteHref(link2.target, link2.heading);
        const label2 = resolved?.label || link2.alias || fileBase(link2.target);
        transformed = true;
        return `[${escapeLabel(label2)}](${href})`;
      })
    );
  }
  return { content: out.join(""), diagnostics, transformed };
}
function attachmentHref(target, assetFolder) {
  const cleaned = target.replace(/\\/g, "/").replace(/^\/+/, "");
  if (cleaned.includes("/")) return cleaned;
  return `${assetFolder}/${cleaned}`;
}
function fileBase(target) {
  const base = target.replace(/\\/g, "/").split("/").pop() || target;
  return base.replace(/\.md$/i, "");
}
function escapeLabel(label2) {
  return label2.replace(/\\/g, "\\\\").replace(/\[/g, "\\[").replace(/\]/g, "\\]");
}
function splitFences(content) {
  const parts = [];
  const re = /```[\s\S]*?```|~~~[\s\S]*?~~~/g;
  let last = 0;
  let match;
  while ((match = re.exec(content)) !== null) {
    if (match.index > last) parts.push({ text: content.slice(last, match.index), code: false });
    parts.push({ text: match[0], code: true });
    last = match.index + match[0].length;
  }
  if (last < content.length) parts.push({ text: content.slice(last), code: false });
  if (parts.length === 0) parts.push({ text: content, code: false });
  return parts;
}
var init_obsidian_syntax = __esm({
  "src/transformer/obsidian-syntax.ts"() {
    "use strict";
    init_markdown_links();
  }
});

// src/transformer/unified-to-wikijs.ts
function unifiedToWikiJs(unified) {
  if (unified.flags.mappingFailed) {
    return {
      ok: false,
      code: "mapping-failed",
      message: "cannot convert to Wiki.js without a resolved mapping",
      diagnostics: unified.diagnostics,
      partial: unified
    };
  }
  if (unified.flags.wikiConflict) {
    return {
      ok: false,
      code: "wiki-conflict",
      message: "wiki conflict blocks Wiki.js conversion",
      diagnostics: unified.diagnostics,
      partial: unified
    };
  }
  const userProperties = { ...unified.frontmatter.obsidian };
  const body = unified.body.replace(/^\r?\n/, "");
  const syntax = convertObsidianSyntaxForWikiJs(body);
  const withBlock = defaultMetadataCodec.replace(syntax.content, userProperties);
  const withDisplay = upsertMetadataDisplay(withBlock, userProperties);
  const decoded = defaultMetadataCodec.decode(withDisplay);
  if (decoded.status === "duplicated" || decoded.status === "invalid" || decoded.status === "unsupported") {
    return {
      ok: false,
      code: "metadata-block-error",
      message: `metadata block status=${decoded.status}`,
      diagnostics: [
        ...unified.diagnostics,
        ...syntax.diagnostics,
        ...decoded.diagnostics,
        { code: "metadata-block-error", message: `status=${decoded.status}` }
      ],
      partial: unified
    };
  }
  const payload = {
    title: unified.wikiPage.title,
    path: unified.wikiPage.path || unified.resolvedPath.remotePath,
    locale: unified.wikiPage.locale || unified.resolvedPath.locale,
    ...unified.wikiPage.tags ? { tags: [...unified.wikiPage.tags] } : {},
    content: withDisplay,
    siteId: unified.resolvedPath.siteId,
    mappingId: unified.resolvedPath.mappingId,
    pageKey: unified.resolvedPath.pageKey,
    ...unified.wikiPage.pageId ? { pageId: unified.wikiPage.pageId } : {}
  };
  return {
    ok: true,
    value: payload,
    diagnostics: [...unified.diagnostics, ...syntax.diagnostics]
  };
}
var init_unified_to_wikijs = __esm({
  "src/transformer/unified-to-wikijs.ts"() {
    "use strict";
    init_metadata_codec();
    init_metadata_display();
    init_obsidian_syntax();
  }
});

// src/transformer/wikijs-to-unified.ts
function wikiJsToUnified(input) {
  const mapped = input.pathMapper.resolveRemote(input.remotePath, input.siteId);
  if (isMappingError(mapped)) {
    const code = mapped.code === "ambiguous" ? "mapping-ambiguous" : "mapping-failed";
    return {
      ok: false,
      code,
      message: mapped.message,
      diagnostics: [{ code, message: mapped.message }]
    };
  }
  const withoutDisplay = stripMetadataDisplay(input.content).content;
  const meta = defaultMetadataCodec.decode(withoutDisplay);
  const diagnostics = [...meta.diagnostics];
  let obsidian = {};
  let body = withoutDisplay;
  if (meta.status === "ok") {
    obsidian = { ...meta.properties ?? {} };
    const blocks = findMetadataBlocks(withoutDisplay);
    if (blocks.length === 1) {
      body = `${withoutDisplay.slice(0, blocks[0].start)}${withoutDisplay.slice(blocks[0].end)}`;
    }
    body = stripLeadingNoise(body).replace(/^\r?\n/, "");
  } else if (meta.status === "missing") {
    body = stripLeadingNoise(withoutDisplay);
  } else {
    return {
      ok: false,
      code: "metadata-block-error",
      message: `metadata block status=${meta.status}; refusing to pull-overwrite attributes`,
      diagnostics: [
        ...diagnostics,
        { code: "metadata-block-error", message: `status=${meta.status}` }
      ]
    };
  }
  const pageTitle = input.title && input.title.trim() || (typeof obsidian.title === "string" ? obsidian.title : "") || mapped.localPath.split("/").pop()?.replace(/\.md$/i, "") || mapped.remotePath;
  if (input.title?.trim() && typeof obsidian.title !== "string") {
    obsidian = { ...obsidian, title: pageTitle };
  }
  const remoteWiki = input.remoteWiki ?? {};
  const declaredLocale = remoteWiki.locale?.trim();
  const expectedLocale = (input.locale || mapped.locale || "").trim();
  if (declaredLocale && expectedLocale && declaredLocale.toLowerCase() !== expectedLocale.toLowerCase()) {
    return {
      ok: false,
      code: "identity-conflict",
      message: `remote locale ${declaredLocale} does not match mapped locale ${expectedLocale}; refusing to pull across locale scope`,
      diagnostics: [...diagnostics, { code: "identity-conflict", message: "remote locale does not match mapping scope" }]
    };
  }
  const seedWiki = {
    ...remoteWiki.documentId ? { documentId: remoteWiki.documentId } : {},
    ...remoteWiki.versionCode ? { versionCode: remoteWiki.versionCode } : {},
    ...remoteWiki.locale ? { locale: remoteWiki.locale } : {},
    ...remoteWiki.publishState ? { publishState: remoteWiki.publishState } : {}
  };
  const classified = {
    hasFrontmatter: true,
    wiki: seedWiki,
    wikiUnknown: {},
    obsidian: {},
    legacy: {},
    body: "",
    rawFrontmatter: { wiki: { ...seedWiki } },
    diagnostics: [],
    wikiConflict: false
  };
  const fill = planPluginPropertyFill(classified, {
    mappedRemotePath: mapped.remotePath,
    remote: {
      documentId: remoteWiki.documentId,
      versionCode: remoteWiki.versionCode,
      locale: remoteWiki.locale || input.locale || mapped.locale,
      publishState: remoteWiki.publishState
    },
    defaults: {
      locale: input.locale || mapped.locale,
      publishState: "published"
    }
  });
  diagnostics.push(...fill.diagnostics);
  let identityConflict = false;
  if (input.existingLocalMarkdown) {
    const existing = classifyFrontmatter(input.existingLocalMarkdown);
    const existingId = existing.wiki.documentId;
    const incomingId = fill.wiki.documentId;
    if (existingId && incomingId && existingId !== incomingId) {
      identityConflict = true;
      diagnostics.push({
        code: "identity-conflict",
        message: `local documentId=${existingId} conflicts with incoming documentId=${incomingId}`,
        path: mapped.localPath
      });
    } else if (existingId && !incomingId) {
      identityConflict = true;
      diagnostics.push({
        code: "identity-conflict",
        message: `local documentId=${existingId} present but incoming documentId is missing`,
        path: mapped.localPath
      });
    }
  }
  const locale = fill.wiki.locale || input.locale || mapped.locale || "";
  const unified = createUnifiedMarkdown({
    wiki: fill.wiki,
    wikiUnknown: fill.wikiUnknown,
    obsidian,
    body,
    wikiPage: {
      title: pageTitle,
      path: mapped.remotePath,
      locale,
      ...input.pageId ? { pageId: input.pageId } : {},
      ...input.tags && input.tags.length > 0 ? { tags: [...input.tags] } : {}
    },
    resolvedPath: { ...mapped, locale: locale || mapped.locale },
    sourceFormat: "wikijs",
    diagnostics,
    flags: {
      needsVersionInitialization: fill.flags.needsVersionInitialization,
      needsDocumentId: fill.flags.needsDocumentId,
      legacyPathMismatch: fill.flags.legacyPathMismatch,
      wikiConflict: fill.flags.wikiNamespaceConflict,
      mappingFailed: false,
      identityConflict
    }
  });
  if (identityConflict) {
    return {
      ok: false,
      code: "identity-conflict",
      message: "local path identity conflict; refusing overwrite or copy",
      diagnostics: unified.diagnostics,
      partial: unified
    };
  }
  return { ok: true, value: unified, diagnostics: unified.diagnostics };
}
var init_wikijs_to_unified = __esm({
  "src/transformer/wikijs-to-unified.ts"() {
    "use strict";
    init_metadata_codec();
    init_metadata_display();
    init_metadata_block();
    init_metadata_migration();
    init_frontmatter_parser();
    init_path_mapper();
    init_unified_markdown();
  }
});

// src/transformer/unified-to-obsidian.ts
function unifiedToObsidian(unified) {
  if (unified.flags.mappingFailed) {
    return {
      ok: false,
      code: "mapping-failed",
      message: "cannot write Obsidian note without mapping",
      diagnostics: unified.diagnostics,
      partial: unified
    };
  }
  if (unified.flags.identityConflict) {
    return {
      ok: false,
      code: "identity-conflict",
      message: "identity conflict blocks Obsidian write",
      diagnostics: unified.diagnostics,
      partial: unified
    };
  }
  if (unified.flags.wikiConflict) {
    return {
      ok: false,
      code: "wiki-conflict",
      message: "wiki conflict blocks Obsidian write",
      diagnostics: unified.diagnostics,
      partial: unified
    };
  }
  const data = {
    ...unified.frontmatter.obsidian
  };
  if (unified.frontmatter.legacy) {
    for (const [key, value] of Object.entries(unified.frontmatter.legacy)) {
      data[key] = value;
    }
  }
  const wikiProps = { ...unified.frontmatter.wiki };
  if (unified.flags.needsVersionInitialization) {
    delete wikiProps.versionCode;
  }
  data.wiki = toWritableWikiObject(wikiProps, unified.frontmatter.wikiUnknown ?? {}, {
    includeLegacyPathTitle: false
  });
  if (data.title == null && unified.wikiPage.title) {
    data.title = unified.wikiPage.title;
  }
  const body = unified.body.replace(/^\r?\n/, "");
  const markdown = `---
${stringify3(data).trim()}
---
${body}`;
  return {
    ok: true,
    value: {
      localPath: unified.resolvedPath.localPath,
      markdown,
      siteId: unified.resolvedPath.siteId,
      mappingId: unified.resolvedPath.mappingId,
      pageKey: unified.resolvedPath.pageKey
    },
    diagnostics: [...unified.diagnostics]
  };
}
var init_unified_to_obsidian = __esm({
  "src/transformer/unified-to-obsidian.ts"() {
    "use strict";
    init_browser();
    init_wiki_properties();
  }
});

// src/identity/identity-validator.ts
function findIdentityCollisions(bindings) {
  const collisions = [];
  const byDoc = /* @__PURE__ */ new Map();
  const byRemotePage = /* @__PURE__ */ new Map();
  const byLocalPath = /* @__PURE__ */ new Map();
  for (const binding of bindings) {
    const docKey = `${binding.siteId}::${binding.documentId}::${binding.locale}`;
    push(byDoc, docKey, binding);
    if (binding.remotePageId?.trim()) {
      push(byRemotePage, `${binding.siteId}::${binding.remotePageId.trim()}`, binding);
    }
    if (binding.localPath?.trim()) {
      push(byLocalPath, `${binding.siteId}::${binding.localPath.replace(/\\/g, "/")}`, binding);
    }
  }
  for (const group of byDoc.values()) {
    if (group.length < 2) continue;
    const localPaths = new Set(group.map((g) => g.localPath).filter(Boolean));
    const remotePages = new Set(group.map((g) => g.remotePageId).filter(Boolean));
    if (localPaths.size > 1 || remotePages.size > 1) {
      collisions.push({
        code: "duplicate-documentId",
        message: `documentId ${group[0].documentId} maps to multiple locations`,
        bindings: group
      });
    }
  }
  for (const group of byRemotePage.values()) {
    if (group.length < 2) continue;
    const docs = new Set(group.map((g) => g.documentId));
    if (docs.size > 1) {
      collisions.push({
        code: "duplicate-remotePageId",
        message: `remotePageId ${group[0].remotePageId} bound to multiple documentIds`,
        bindings: group
      });
    }
  }
  for (const group of byLocalPath.values()) {
    if (group.length < 2) continue;
    const docs = new Set(group.map((g) => g.documentId));
    if (docs.size > 1) {
      collisions.push({
        code: "path-collision",
        message: `localPath ${group[0].localPath} bound to multiple documentIds`,
        bindings: group
      });
    }
  }
  return collisions;
}
function push(map2, key, binding) {
  const list2 = map2.get(key);
  if (list2) list2.push(binding);
  else map2.set(key, [binding]);
}
var init_identity_validator = __esm({
  "src/identity/identity-validator.ts"() {
    "use strict";
  }
});

// src/identity/identity-resolver.ts
function resolveDocumentIdentity(input) {
  const siteId = input.siteId.trim();
  const locale = (input.locale ?? "").trim();
  const candidates = [];
  const documentId = input.documentId?.trim();
  const remotePageId = input.remotePageId?.trim();
  const pageKey = input.pageKey?.trim();
  const localPath = input.localPath?.replace(/\\/g, "/").trim();
  const remotePath = input.remotePath?.trim();
  const versionCode = input.versionCode?.trim() || void 0;
  if (documentId) {
    candidates.push({
      source: "documentId",
      binding: {
        siteId,
        documentId,
        locale,
        pageKey,
        localPath,
        remotePath,
        remotePageId,
        versionCode
      }
    });
  }
  if (remotePageId && input.index?.identityIndex) {
    const key = identityIndexKey({ siteId, remotePageId });
    const boundPath = key ? input.index.identityIndex[key] : void 0;
    const bound = boundPath ? input.index.byLocalPath?.[boundPath] : void 0;
    if (bound) {
      candidates.push({ source: "remotePageId", binding: { ...bound, remotePageId } });
    }
  }
  if (input.index?.identityIndex && (pageKey || documentId)) {
    const key = identityIndexKey({
      siteId,
      pageKey,
      documentId,
      locale: locale || void 0
    });
    const boundPath = key ? input.index.identityIndex[key] : void 0;
    const bound = boundPath ? input.index.byLocalPath?.[boundPath] : void 0;
    if (bound) {
      candidates.push({ source: "binding", binding: bound });
    }
  }
  if (localPath && input.index?.byLocalPath?.[localPath]) {
    candidates.push({ source: "binding", binding: input.index.byLocalPath[localPath] });
  }
  if (remotePath && input.index?.byRemotePath?.[remotePath]) {
    for (const binding of input.index.byRemotePath[remotePath]) {
      candidates.push({ source: "path", binding });
    }
  } else if (remotePath || localPath) {
    if (!documentId && !remotePageId) {
      candidates.push({
        source: "path",
        binding: {
          siteId,
          documentId: "",
          locale,
          pageKey,
          localPath,
          remotePath,
          versionCode
        }
      });
    }
  }
  const collisions = findIdentityCollisions(
    candidates.map((c) => c.binding).filter((b) => Boolean(b.documentId))
  );
  if (collisions.length > 0) {
    return {
      status: "conflict",
      candidates,
      message: collisions[0].message
    };
  }
  const withDoc = candidates.filter((c) => c.binding.documentId);
  const uniqueDocs = uniqueBy(withDoc, (c) => `${c.binding.siteId}::${c.binding.documentId}::${c.binding.locale}`);
  if (uniqueDocs.length > 1) {
    return {
      status: "ambiguous",
      candidates,
      message: `ambiguous identity among ${uniqueDocs.length} documentIds; refusing auto-claim`
    };
  }
  if (uniqueDocs.length === 1) {
    const binding = mergeBindings(uniqueDocs[0].binding, {
      siteId,
      documentId: uniqueDocs[0].binding.documentId,
      locale: uniqueDocs[0].binding.locale || locale,
      pageKey: uniqueDocs[0].binding.pageKey || pageKey,
      localPath: uniqueDocs[0].binding.localPath || localPath,
      remotePath: uniqueDocs[0].binding.remotePath || remotePath,
      remotePageId: uniqueDocs[0].binding.remotePageId || remotePageId,
      versionCode: uniqueDocs[0].binding.versionCode || versionCode
    });
    const resolvedPageKey = binding.pageKey?.trim() || `${binding.documentId}/${binding.versionCode ?? ""}/${binding.locale}`;
    const identity = {
      siteId: binding.siteId,
      documentId: binding.documentId,
      locale: binding.locale,
      pageKey: resolvedPageKey,
      versionCode: binding.versionCode,
      localPath: binding.localPath,
      remotePath: binding.remotePath,
      remotePageId: binding.remotePageId
    };
    if (!binding.versionCode) {
      return {
        status: "needs-version-initialization",
        identity,
        candidates,
        message: "documentId resolved but versionCode is missing; refusing to forge a default version"
      };
    }
    return {
      status: "resolved",
      identity,
      candidates,
      message: `resolved via ${uniqueDocs[0].source}`
    };
  }
  return {
    status: "unclaimed",
    candidates,
    message: "no documentId/binding; path is a candidate only and was not auto-claimed"
  };
}
function mergeBindings(a, b) {
  return {
    siteId: a.siteId || b.siteId,
    documentId: a.documentId || b.documentId,
    locale: a.locale || b.locale,
    pageKey: a.pageKey || b.pageKey,
    localPath: a.localPath || b.localPath,
    remotePath: a.remotePath || b.remotePath,
    remotePageId: a.remotePageId || b.remotePageId,
    versionCode: a.versionCode || b.versionCode
  };
}
function uniqueBy(items, keyFn) {
  const seen = /* @__PURE__ */ new Set();
  const out = [];
  for (const item of items) {
    const key = keyFn(item);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}
var init_identity_resolver = __esm({
  "src/identity/identity-resolver.ts"() {
    "use strict";
    init_identity_index();
    init_identity_validator();
  }
});

// src/documents/version-code.ts
function parseVersionCode(input) {
  if (input == null) return null;
  const raw = String(input).trim();
  if (!raw) return null;
  const match = CORE.exec(raw);
  if (!match) return null;
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]);
  if (![major, minor, patch].every((n) => Number.isInteger(n) && n >= 0)) return null;
  const prerelease = match[4] ? match[4].split(".").filter(Boolean) : [];
  const build = match[5] ? match[5].split(".").filter(Boolean) : [];
  if (prerelease.some((part) => !isValidPrereleaseIdent(part))) return null;
  return { raw, major, minor, patch, prerelease, build };
}
function normalizeVersionCode(input) {
  if (input == null) return null;
  const raw = String(input).trim();
  if (!raw) return null;
  const parsed = parseVersionCode(raw);
  if (parsed) return parsed.raw;
  if (/^(0|[1-9]\d*)$/.test(raw)) return `${raw}.0.0`;
  if (/^(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(raw)) return `${raw}.0`;
  return null;
}
function compareVersionCode(a, b) {
  const left = parseVersionCode(a);
  const right = parseVersionCode(b);
  if (!left || !right) {
    throw new Error(`\u65E0\u6548 versionCode\uFF0C\u65E0\u6CD5\u6BD4\u8F83\uFF1A${JSON.stringify(a)} vs ${JSON.stringify(b)}`);
  }
  if (left.major !== right.major) return left.major - right.major;
  if (left.minor !== right.minor) return left.minor - right.minor;
  if (left.patch !== right.patch) return left.patch - right.patch;
  return comparePrerelease(left.prerelease, right.prerelease);
}
function comparePrerelease(a, b) {
  if (a.length === 0 && b.length === 0) return 0;
  if (a.length === 0) return 1;
  if (b.length === 0) return -1;
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) {
    if (i >= a.length) return -1;
    if (i >= b.length) return 1;
    const left = a[i];
    const right = b[i];
    const leftNum = /^\d+$/.test(left);
    const rightNum = /^\d+$/.test(right);
    if (leftNum && rightNum) {
      if (left.length !== right.length) return left.length - right.length;
      if (left < right) return -1;
      if (left > right) return 1;
      continue;
    }
    if (leftNum && !rightNum) return -1;
    if (!leftNum && rightNum) return 1;
    if (left < right) return -1;
    if (left > right) return 1;
  }
  return 0;
}
function isValidPrereleaseIdent(part) {
  if (!part) return false;
  if (/^\d+$/.test(part)) return /^(?:0|[1-9]\d*)$/.test(part);
  return /^[0-9A-Za-z-]+$/.test(part);
}
function assertSameVersionScope(local, remote) {
  if (local.siteId !== remote.siteId) return "siteId \u4E0D\u4E00\u81F4\uFF0C\u62D2\u7EDD\u8DE8\u7AD9\u70B9\u6BD4\u8F83\u7248\u672C";
  if (local.documentId !== remote.documentId) return "documentId \u4E0D\u4E00\u81F4\uFF0C\u62D2\u7EDD\u8DE8\u6587\u6863\u6BD4\u8F83\u7248\u672C";
  if (local.pageKey !== remote.pageKey) return "pageKey \u4E0D\u4E00\u81F4\uFF0C\u62D2\u7EDD\u8DE8\u9875\u9762\u6BD4\u8F83\u7248\u672C";
  if (local.locale !== remote.locale) return "locale \u4E0D\u4E00\u81F4\uFF0C\u62D2\u7EDD\u8DE8\u8BED\u8A00\u6BD4\u8F83\u7248\u672C";
  return null;
}
function evaluatePushVersionGate(input) {
  if (input.remoteScope) {
    const mismatch = assertSameVersionScope(input.scope, input.remoteScope);
    if (mismatch) return { ok: false, code: "scope-mismatch", message: mismatch };
  }
  const local = parseVersionCode(input.localVersion ?? void 0);
  if (!local) {
    return { ok: false, code: "invalid-local", message: "\u672C\u5730 versionCode \u65E0\u6548\uFF0C\u5DF2\u963B\u6B62\u81EA\u52A8\u540C\u6B65" };
  }
  const remoteExists = input.remoteExists !== false;
  if (remoteExists && (input.remoteVersion == null || String(input.remoteVersion).trim() === "")) {
    return { ok: false, code: "missing-remote", message: "\u8FDC\u7AEF\u65E0\u7248\u672C\u4FE1\u606F\uFF0C\u5DF2\u963B\u6B62\u81EA\u52A8\u8986\u76D6\uFF1B\u8BF7\u5148\u8BA4\u9886\u6216\u8FC1\u79FB" };
  }
  if (!remoteExists) {
    return { ok: true, relation: "local-only" };
  }
  const remote = parseVersionCode(input.remoteVersion);
  if (!remote) {
    return { ok: false, code: "invalid-remote", message: "\u8FDC\u7AEF versionCode \u65E0\u6548\uFF0C\u5DF2\u963B\u6B62\u81EA\u52A8\u540C\u6B65" };
  }
  const cmp = compareVersionCode(local.raw, remote.raw);
  if (cmp < 0) {
    return {
      ok: false,
      code: "downgrade-blocked",
      message: `\u7981\u6B62\u4F4E\u7248\u672C\u8986\u76D6\u9AD8\u7248\u672C\uFF08\u672C\u5730 ${local.raw} < \u8FDC\u7AEF ${remote.raw}\uFF09`
    };
  }
  if (cmp === 0) return { ok: true, relation: "equal" };
  return { ok: true, relation: "local-newer" };
}
function evaluatePullVersionGate(input) {
  if (input.remoteScope) {
    const mismatch = assertSameVersionScope(input.scope, input.remoteScope);
    if (mismatch) return { ok: false, code: "scope-mismatch", message: mismatch };
  }
  const localRaw = input.localVersion?.trim();
  const remoteRaw = input.remoteVersion?.trim();
  const localExists = input.localFileExists === true;
  if (!localRaw && !remoteRaw) {
    if (localExists) {
      return {
        ok: false,
        code: "missing-local",
        message: "\u672C\u5730\u6587\u4EF6\u7F3A\u5C11 versionCode \u4E14\u8FDC\u7AEF\u4E5F\u65E0\u7248\u672C\uFF0C\u5DF2\u963B\u6B62\u81EA\u52A8\u8986\u76D6\uFF1B\u8BF7\u5148\u8BA4\u9886\u6216\u8FC1\u79FB"
      };
    }
    return { ok: true, relation: "equal" };
  }
  if (!localRaw && remoteRaw) {
    const remote2 = parseVersionCode(remoteRaw);
    if (!remote2) return { ok: false, code: "invalid-remote", message: "\u8FDC\u7AEF versionCode \u65E0\u6548\uFF0C\u5DF2\u963B\u6B62\u81EA\u52A8\u62C9\u53D6" };
    if (localExists) {
      return {
        ok: false,
        code: "claim-required",
        message: "\u672C\u5730\u6587\u4EF6\u65E0\u7248\u672C\u800C\u8FDC\u7AEF\u6709\u7248\u672C\uFF0C\u5DF2\u963B\u6B62\u9759\u9ED8\u8986\u76D6\uFF1B\u8BF7\u8D70\u8BA4\u9886/\u8FC1\u79FB\u6D41\u7A0B"
      };
    }
    return { ok: true, relation: "remote-only" };
  }
  const local = parseVersionCode(localRaw);
  if (!local) return { ok: false, code: "invalid-local", message: "\u672C\u5730 versionCode \u65E0\u6548\uFF0C\u5DF2\u963B\u6B62\u81EA\u52A8\u62C9\u53D6" };
  if (!remoteRaw) {
    return { ok: false, code: "missing-remote", message: "\u8FDC\u7AEF\u65E0\u7248\u672C\u4FE1\u606F\uFF0C\u5DF2\u963B\u6B62\u81EA\u52A8\u8986\u76D6\u672C\u5730\u6587\u4EF6" };
  }
  const remote = parseVersionCode(remoteRaw);
  if (!remote) return { ok: false, code: "invalid-remote", message: "\u8FDC\u7AEF versionCode \u65E0\u6548\uFF0C\u5DF2\u963B\u6B62\u81EA\u52A8\u62C9\u53D6" };
  const cmp = compareVersionCode(local.raw, remote.raw);
  if (cmp > 0) {
    return {
      ok: false,
      code: "downgrade-blocked",
      message: `\u8FDC\u7AEF\u4F4E\u7248\u672C\u4E0D\u80FD\u8986\u76D6\u672C\u5730\u9AD8\u7248\u672C\uFF08\u8FDC\u7AEF ${remote.raw} < \u672C\u5730 ${local.raw}\uFF09`
    };
  }
  if (cmp < 0) {
    return {
      ok: false,
      code: "silent-upgrade-blocked",
      message: `\u8FDC\u7AEF\u9AD8\u7248\u672C\u4E0D\u80FD\u9759\u9ED8\u8986\u76D6\u672C\u5730\uFF08\u8FDC\u7AEF ${remote.raw} > \u672C\u5730 ${local.raw}\uFF09\uFF1B\u8BF7\u8D70\u5347\u7EA7/\u5207\u6362/\u8BA4\u9886\u6D41\u7A0B`
    };
  }
  return { ok: true, relation: "equal" };
}
var CORE;
var init_version_code = __esm({
  "src/documents/version-code.ts"() {
    "use strict";
    CORE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z.-]+))?(?:\+([0-9A-Za-z.-]+))?$/;
  }
});

// src/sync/version-gate.ts
function evaluateSyncVersionGate(input) {
  const localMissing = !input.localVersion?.trim();
  const remoteMissing = !input.remoteVersion?.trim();
  if (input.direction === "push" && localMissing) {
    return {
      ok: false,
      code: "needs-version-initialization",
      message: "local versionCode is missing; refusing to forge a default version",
      direction: "push",
      needsVersionInitialization: true
    };
  }
  if (input.direction === "pull" && remoteMissing && (input.localFileExists || !localMissing)) {
    return {
      ok: false,
      code: "needs-version-initialization",
      message: "remote versionCode is missing; refusing to forge a default version",
      direction: "pull",
      needsVersionInitialization: true
    };
  }
  const decision = input.direction === "push" ? evaluatePushVersionGate({
    localVersion: input.localVersion,
    remoteVersion: input.remoteVersion,
    scope: input.scope,
    remoteScope: input.remoteScope,
    remoteExists: input.remoteExists
  }) : evaluatePullVersionGate({
    localVersion: input.localVersion,
    remoteVersion: input.remoteVersion,
    scope: input.scope,
    remoteScope: input.remoteScope,
    localFileExists: input.localFileExists
  });
  if (decision.ok) {
    return { ok: true, relation: decision.relation, direction: input.direction };
  }
  const needsInit = decision.code === "missing-remote" || decision.code === "missing-local" || decision.code === "claim-required";
  return {
    ok: false,
    code: decision.code,
    message: decision.message,
    direction: input.direction,
    ...needsInit ? { needsVersionInitialization: true } : {}
  };
}
var init_version_gate = __esm({
  "src/sync/version-gate.ts"() {
    "use strict";
    init_version_code();
  }
});

// src/merge/markdown-blocks.ts
function splitMarkdownBlocks(source) {
  const normalized = source.replace(/\r\n/g, "\n");
  const blocks = [];
  let rest = normalized;
  let index = 0;
  if (rest.startsWith("---\n")) {
    const end = rest.indexOf("\n---\n", 4);
    if (end !== -1) {
      const fm = rest.slice(0, end + 5);
      blocks.push({ id: `b${index++}`, kind: "frontmatter", text: fm.replace(/\n$/, "") });
      rest = rest.slice(end + 5).replace(/^\n/, "");
    }
  }
  const lines = rest.split("\n");
  let i = 0;
  while (i < lines.length) {
    if (lines[i] === "") {
      i += 1;
      continue;
    }
    if (/^```/.test(lines[i])) {
      const start2 = i;
      i += 1;
      while (i < lines.length && !/^```/.test(lines[i])) i += 1;
      if (i < lines.length) i += 1;
      blocks.push({ id: `b${index++}`, kind: "code", text: lines.slice(start2, i).join("\n") });
      continue;
    }
    if (/^#{1,6}\s/.test(lines[i])) {
      blocks.push({ id: `b${index++}`, kind: "heading", text: lines[i] });
      i += 1;
      continue;
    }
    if (/^\|/.test(lines[i])) {
      const start2 = i;
      while (i < lines.length && /^\|/.test(lines[i])) i += 1;
      blocks.push({ id: `b${index++}`, kind: "table", text: lines.slice(start2, i).join("\n") });
      continue;
    }
    if (/^>/.test(lines[i])) {
      const start2 = i;
      while (i < lines.length && (/^>/.test(lines[i]) || lines[i] === "")) {
        if (lines[i] === "" && (i + 1 >= lines.length || !/^>/.test(lines[i + 1]))) break;
        i += 1;
      }
      blocks.push({ id: `b${index++}`, kind: "blockquote", text: lines.slice(start2, i).join("\n") });
      continue;
    }
    if (/^\s*([-*+]|\d+\.)\s+/.test(lines[i])) {
      const start2 = i;
      while (i < lines.length && (/^\s*([-*+]|\d+\.)\s+/.test(lines[i]) || /^\s{2,}\S/.test(lines[i]))) i += 1;
      blocks.push({ id: `b${index++}`, kind: "list", text: lines.slice(start2, i).join("\n") });
      continue;
    }
    const start = i;
    while (i < lines.length && lines[i] !== "") i += 1;
    blocks.push({ id: `b${index++}`, kind: "paragraph", text: lines.slice(start, i).join("\n") });
  }
  return blocks;
}
function mergeMarkdownThreeWay(input) {
  if (!input.base.trim()) {
    return {
      clean: false,
      blocks: [{ status: "conflict", base: "", local: input.local, remote: input.remote }]
    };
  }
  if (input.local === input.remote) {
    return { clean: true, blocks: [{ status: "unchanged", text: input.local }], merged: input.local };
  }
  if (input.local === input.base) {
    return { clean: true, blocks: [{ status: "auto", text: input.remote, from: "remote" }], merged: input.remote };
  }
  if (input.remote === input.base) {
    return { clean: true, blocks: [{ status: "auto", text: input.local, from: "local" }], merged: input.local };
  }
  const baseBlocks = splitMarkdownBlocks(input.base);
  const localBlocks = splitMarkdownBlocks(input.local);
  const remoteBlocks = splitMarkdownBlocks(input.remote);
  const kindsEqual = baseBlocks.length === localBlocks.length && baseBlocks.length === remoteBlocks.length && baseBlocks.every((b, i) => b.kind === localBlocks[i]?.kind && b.kind === remoteBlocks[i]?.kind);
  if (!kindsEqual) {
    const localAligned = alignByKindOrder(baseBlocks, localBlocks);
    const remoteAligned = alignByKindOrder(baseBlocks, remoteBlocks);
    if (!localAligned || !remoteAligned) {
      return {
        clean: false,
        blocks: [{ status: "conflict", base: input.base, local: input.local, remote: input.remote }]
      };
    }
    return mergeAligned(baseBlocks, localAligned, remoteAligned);
  }
  return mergeAligned(baseBlocks, localBlocks, remoteBlocks);
}
function alignByKindOrder(baseBlocks, sideBlocks) {
  if (baseBlocks.length !== sideBlocks.length) return null;
  if (!baseBlocks.every((b, i) => b.kind === sideBlocks[i]?.kind)) return null;
  return sideBlocks;
}
function mergeAligned(baseBlocks, localBlocks, remoteBlocks) {
  const decisions = [];
  for (let i = 0; i < baseBlocks.length; i++) {
    const base = baseBlocks[i];
    const local = localBlocks[i];
    const remote = remoteBlocks[i];
    const localChanged = local.text !== base.text;
    const remoteChanged = remote.text !== base.text;
    if (!localChanged && !remoteChanged) {
      decisions.push({ status: "unchanged", text: base.text });
      continue;
    }
    if (localChanged && !remoteChanged) {
      decisions.push({ status: "auto", text: local.text, from: "local" });
      continue;
    }
    if (remoteChanged && !localChanged) {
      decisions.push({ status: "auto", text: remote.text, from: "remote" });
      continue;
    }
    if (local.text === remote.text) {
      decisions.push({ status: "auto", text: local.text, from: "both" });
      continue;
    }
    decisions.push({ status: "conflict", base: base.text, local: local.text, remote: remote.text });
  }
  const clean = decisions.every((d) => d.status !== "conflict");
  const merged = clean ? decisions.map((d) => "text" in d ? d.text : "").filter(Boolean).join("\n\n") : void 0;
  return { clean, blocks: decisions, merged };
}
function applyMergeDecisions(decisions, resolutions, manuals) {
  if (resolutions.length !== decisions.length) return { ok: false, deferred: false };
  const parts = [];
  let deferred = false;
  for (let i = 0; i < decisions.length; i++) {
    const d = decisions[i];
    const r = resolutions[i];
    if (d.status !== "conflict") {
      parts.push(d.text);
      continue;
    }
    if (r === "defer") {
      deferred = true;
      continue;
    }
    if (r === "local") parts.push(d.local);
    else if (r === "remote") parts.push(d.remote);
    else if (r === "both") parts.push([d.local, d.remote].filter(Boolean).join("\n\n"));
    else if (r === "manual") parts.push(manuals?.[i] ?? "");
    else return { ok: false, deferred: false };
  }
  if (deferred) return { ok: false, deferred: true };
  return { ok: true, deferred: false, markdown: parts.filter((p) => p !== void 0).join("\n\n") };
}
var init_markdown_blocks = __esm({
  "src/merge/markdown-blocks.ts"() {
    "use strict";
  }
});

// src/sync/conflict-analyzer.ts
function analyzeConflict(input) {
  const { base, local, remote } = input;
  if (!base) {
    const same = local.contentHash === remote.contentHash;
    return {
      outcome: "no-base",
      contentHash: { local: local.contentHash, remote: remote.contentHash },
      bodyBlocks: [],
      propertyDiffs: diffProperties(void 0, local.obsidianProperties, remote.obsidianProperties),
      canAutoApply: same,
      message: same ? "no base snapshot; local and remote hashes match" : "no base snapshot; refusing to invent a three-way baseline"
    };
  }
  const localChanged = local.contentHash !== base.contentHash;
  const remoteChanged = remote.contentHash !== base.contentHash;
  const propertyDiffs = [
    ...diffProperties(base.obsidianProperties, local.obsidianProperties, remote.obsidianProperties),
    ...diffProperties(
      pluginToRecord(base.pluginProperties),
      pluginToRecord(local.pluginProperties),
      pluginToRecord(remote.pluginProperties),
      "wiki."
    )
  ];
  let bodyBlocks = [];
  if (localChanged || remoteChanged) {
    const merged = mergeMarkdownThreeWay({
      base: base.normalizedContent,
      local: local.normalizedContent,
      remote: remote.normalizedContent
    });
    bodyBlocks = merged.blocks;
  }
  const propConflict = propertyDiffs.some((d) => d.outcome === "conflict");
  const bodyConflict = bodyBlocks.some((b) => b.status === "conflict");
  let outcome;
  if (!localChanged && !remoteChanged && !propConflict) {
    outcome = "no-change";
  } else if (localChanged && !remoteChanged) {
    outcome = propConflict || bodyConflict ? "conflict" : "local-only";
  } else if (!localChanged && remoteChanged) {
    outcome = propConflict || bodyConflict ? "conflict" : "remote-only";
  } else if (local.contentHash === remote.contentHash) {
    outcome = "both-same";
  } else if (propConflict || bodyConflict) {
    outcome = "conflict";
  } else {
    outcome = "non-overlapping";
  }
  const canAutoApply = outcome === "no-change" || outcome === "local-only" || outcome === "remote-only" || outcome === "both-same" || outcome === "non-overlapping";
  return {
    outcome,
    contentHash: {
      base: base.contentHash,
      local: local.contentHash,
      remote: remote.contentHash
    },
    bodyBlocks,
    propertyDiffs,
    canAutoApply,
    message: `three-way outcome=${outcome}`
  };
}
function pluginToRecord(wiki) {
  const out = {};
  if (wiki.documentId != null) out.documentId = wiki.documentId;
  if (wiki.versionCode != null) out.versionCode = wiki.versionCode;
  if (wiki.locale != null) out.locale = wiki.locale;
  if (wiki.publishState != null) out.publishState = wiki.publishState;
  return out;
}
function diffProperties(base, local, remote, prefix = "") {
  const keys = /* @__PURE__ */ new Set([...Object.keys(base ?? {}), ...Object.keys(local), ...Object.keys(remote)]);
  const diffs = [];
  for (const key of keys) {
    const b = base ? base[key] : void 0;
    const l = local[key];
    const r = remote[key];
    const localChanged = !stableEqual(b, l);
    const remoteChanged = !stableEqual(b, r);
    let outcome;
    if (!base) {
      outcome = stableEqual(l, r) ? "both-same" : "no-base";
    } else if (!localChanged && !remoteChanged) {
      outcome = "no-change";
    } else if (localChanged && !remoteChanged) {
      outcome = "local-only";
    } else if (!localChanged && remoteChanged) {
      outcome = "remote-only";
    } else if (stableEqual(l, r)) {
      outcome = "both-same";
    } else {
      outcome = "conflict";
    }
    if (outcome === "no-change") continue;
    diffs.push({
      key: `${prefix}${key}`,
      base: b,
      local: l,
      remote: r,
      outcome
    });
  }
  return diffs;
}
function stableEqual(a, b) {
  if (Object.is(a, b)) return true;
  if (a == null || b == null) return a === b;
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}
var init_conflict_analyzer = __esm({
  "src/sync/conflict-analyzer.ts"() {
    "use strict";
    init_markdown_blocks();
  }
});

// src/sync/sync-pipeline.ts
function planSyncPipeline(input) {
  const identity = resolveDocumentIdentity(input.identity);
  if (identity.status === "ambiguous" || identity.status === "conflict") {
    return {
      identity,
      versionGate: {
        ok: false,
        code: "claim-required",
        message: identity.message,
        direction: input.version.direction
      },
      blocked: true,
      blockReason: identity.message
    };
  }
  if (identity.status === "unclaimed" && input.version.direction === "pull") {
    return {
      identity,
      versionGate: {
        ok: false,
        code: "claim-required",
        message: identity.message,
        direction: input.version.direction
      },
      blocked: true,
      blockReason: identity.message
    };
  }
  const versionInput = {
    ...input.version,
    localVersion: input.version.localVersion ?? identity.identity?.versionCode,
    scope: {
      ...input.version.scope,
      documentId: identity.identity?.documentId || input.version.scope.documentId,
      pageKey: identity.identity?.pageKey || input.version.scope.pageKey,
      locale: identity.identity?.locale || input.version.scope.locale,
      siteId: identity.identity?.siteId || input.version.scope.siteId
    }
  };
  if (identity.status === "needs-version-initialization") {
    const versionGate2 = evaluateSyncVersionGate({
      ...versionInput,
      localVersion: versionInput.localVersion,
      remoteVersion: versionInput.remoteVersion
    });
    if (!versionInput.localVersion?.trim() && !versionInput.remoteVersion?.trim()) {
      return {
        identity,
        versionGate: {
          ok: false,
          code: "needs-version-initialization",
          message: identity.message,
          direction: input.version.direction,
          needsVersionInitialization: true
        },
        blocked: true,
        blockReason: identity.message
      };
    }
    if (!versionGate2.ok) {
      return { identity, versionGate: versionGate2, blocked: true, blockReason: versionGate2.message };
    }
  }
  const versionGate = evaluateSyncVersionGate(versionInput);
  if (!versionGate.ok) {
    return { identity, versionGate, blocked: true, blockReason: versionGate.message };
  }
  let conflict;
  if (input.conflict) {
    conflict = analyzeConflict(input.conflict);
    const unsafeDirectionalOverwrite = input.version.direction === "push" && (conflict.outcome === "remote-only" || conflict.outcome === "non-overlapping") || input.version.direction === "pull" && (conflict.outcome === "local-only" || conflict.outcome === "non-overlapping");
    if (!conflict.canAutoApply || unsafeDirectionalOverwrite) {
      return {
        identity,
        versionGate,
        conflict,
        blocked: true,
        blockReason: unsafeDirectionalOverwrite ? `conflict outcome=${conflict.outcome}; refusing directional overwrite until a reviewed merge is applied` : conflict.message
      };
    }
  }
  return { identity, versionGate, conflict, blocked: false };
}
var init_sync_pipeline = __esm({
  "src/sync/sync-pipeline.ts"() {
    "use strict";
    init_identity_resolver();
    init_version_gate();
    init_conflict_analyzer();
  }
});

// src/sync/write-lock.ts
function pageWriteLockKey(siteId, pageIdOrPath) {
  return `${siteId}\0${pageIdOrPath}`;
}
function withPageWriteLock(siteId, pageIdOrPath, work) {
  const key = pageWriteLockKey(siteId, pageIdOrPath);
  const previous = tails.get(key) ?? Promise.resolve();
  const current = previous.then(work, work);
  tails.set(key, current.then(() => void 0, () => void 0));
  return current;
}
var tails;
var init_write_lock = __esm({
  "src/sync/write-lock.ts"() {
    "use strict";
    tails = /* @__PURE__ */ new Map();
  }
});

// src/sync/sync-transaction.ts
async function runSyncCommitTransaction(input) {
  return withPageWriteLock(input.siteId, input.lockKey, async () => {
    let phase = "planned";
    try {
      phase = "writing";
      const writeResult = await input.write();
      phase = "written";
      if (input.skipBaseCommit) {
        return {
          phase: "written",
          writeResult,
          fullySucceeded: true,
          recoverable: false
        };
      }
      const base = input.baseStore.commitSuccess(input.buildBaseSnapshot(writeResult));
      phase = "base-committed";
      return {
        phase,
        writeResult,
        base,
        fullySucceeded: true,
        recoverable: false
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        phase: phase === "written" ? "failed" : "failed",
        error: message,
        fullySucceeded: false,
        // Write may have partially happened depending on adapter; surface recoverable.
        recoverable: phase === "writing" || phase === "written"
      };
    }
  });
}
var init_sync_transaction = __esm({
  "src/sync/sync-transaction.ts"() {
    "use strict";
    init_write_lock();
  }
});

// src/sync/sync-orchestrator.ts
function resolveOrchestratorFailureCode(result) {
  if (result.fullySucceeded) return void 0;
  if (result.versionGate && result.versionGate.ok === false) {
    return mapVersionGateToSyncErrorCode(result.versionGate.code);
  }
  if (result.conflict && !result.conflict.canAutoApply) {
    return "CONFLICT_REQUIRES_RESOLUTION";
  }
  if (result.transaction && !result.transaction.fullySucceeded) {
    return "SYNC_COMMIT_PARTIAL";
  }
  return inferSyncErrorCodeFromMessage(result.message);
}
async function runSyncOrchestrator(adapters, request) {
  const hash = adapters.hashContent ?? ((text) => sha256Text(text));
  if (request.direction === "push") return runPush(adapters, request, hash);
  return runPull(adapters, request, hash);
}
async function runPush(adapters, request, hash) {
  const unifiedResult = obsidianToUnified({
    markdown: request.markdown,
    localPath: request.localPath,
    pathMapper: adapters.pathMapper,
    siteId: request.siteId,
    locale: request.locale
  });
  if (!unifiedResult.ok) {
    return {
      ok: false,
      direction: "push",
      message: unifiedResult.message,
      fullySucceeded: false,
      code: inferSyncErrorCodeFromMessage(unifiedResult.message) ?? "FRONTMATTER_INVALID"
    };
  }
  const unified = unifiedResult.value;
  const wiki = unifiedToWikiJs(unified);
  if (!wiki.ok) {
    return {
      ok: false,
      direction: "push",
      message: wiki.message,
      fullySucceeded: false,
      code: inferSyncErrorCodeFromMessage(wiki.message) ?? "FRONTMATTER_INVALID"
    };
  }
  const normalizedForHash = wiki.value.content;
  const localHash = await hash(normalizedForHash);
  const documentId = unified.frontmatter.wiki.documentId || "";
  const baseSnap = documentId ? adapters.baseStore.getLatest({
    siteId: request.siteId,
    documentId,
    pageKey: unified.resolvedPath.pageKey,
    locale: unified.resolvedPath.locale,
    versionCode: unified.frontmatter.wiki.versionCode
  }) : void 0;
  let conflictInput;
  if (request.remoteExists && request.remoteContent != null) {
    const remoteHash = await hash(request.remoteContent);
    const remoteClassified = classifyFrontmatter(request.remoteContent);
    const localHashStr = typeof localHash === "string" ? localHash : await localHash;
    const remoteHashStr = typeof remoteHash === "string" ? remoteHash : await remoteHash;
    conflictInput = {
      base: baseSnap && baseSnap.propertyBaselineKnown !== false ? {
        contentHash: baseSnap.contentHash,
        normalizedContent: baseSnap.normalizedContent,
        pluginProperties: baseSnap.pluginProperties,
        obsidianProperties: baseSnap.obsidianProperties,
        wikiPageFields: baseSnap.wikiPageFields
      } : void 0,
      local: {
        contentHash: localHashStr,
        normalizedContent: normalizedForHash,
        pluginProperties: unified.frontmatter.wiki,
        obsidianProperties: unified.frontmatter.obsidian,
        wikiPageFields: unified.wikiPage
      },
      remote: {
        contentHash: remoteHashStr,
        normalizedContent: request.remoteContent,
        pluginProperties: remoteClassified.wiki,
        obsidianProperties: remoteClassified.obsidian,
        wikiPageFields: {
          title: unified.wikiPage.title,
          path: unified.resolvedPath.remotePath,
          locale: unified.resolvedPath.locale,
          pageId: request.remotePageId
        }
      }
    };
  }
  const plan = planSyncPipeline({
    identity: {
      siteId: request.siteId,
      locale: unified.resolvedPath.locale,
      documentId: unified.frontmatter.wiki.documentId,
      versionCode: unified.frontmatter.wiki.versionCode,
      pageKey: unified.resolvedPath.pageKey,
      localPath: unified.resolvedPath.localPath,
      remotePath: unified.resolvedPath.remotePath,
      remotePageId: request.remotePageId,
      index: adapters.identityIndex
    },
    version: {
      direction: "push",
      localVersion: unified.frontmatter.wiki.versionCode,
      remoteVersion: request.remoteVersion,
      remoteExists: request.remoteExists,
      scope: {
        siteId: request.siteId,
        documentId: unified.frontmatter.wiki.documentId || "",
        pageKey: unified.resolvedPath.pageKey,
        locale: unified.resolvedPath.locale
      }
    },
    conflict: conflictInput
  });
  if (plan.blocked) {
    const blocked = {
      ok: false,
      direction: "push",
      identity: plan.identity,
      versionGate: plan.versionGate,
      conflict: plan.conflict,
      message: plan.blockReason || "blocked",
      fullySucceeded: false
    };
    return {
      ...blocked,
      code: resolveOrchestratorFailureCode(blocked)
    };
  }
  const normalizedContent = normalizedForHash;
  const contentHash = typeof localHash === "string" ? localHash : await localHash;
  const lockKey = unified.frontmatter.wiki.documentId || request.remotePageId || wiki.value.path;
  const transaction = await runSyncCommitTransaction({
    siteId: request.siteId,
    lockKey,
    write: () => request.writeRemote({
      title: wiki.value.title,
      path: wiki.value.path,
      locale: wiki.value.locale,
      content: wiki.value.content,
      pageId: wiki.value.pageId
    }),
    baseStore: adapters.baseStore,
    buildBaseSnapshot: (writeResult) => ({
      siteId: request.siteId,
      documentId: unified.frontmatter.wiki.documentId || "",
      mappingId: unified.resolvedPath.mappingId,
      pageKey: unified.resolvedPath.pageKey,
      locale: unified.resolvedPath.locale,
      versionCode: unified.frontmatter.wiki.versionCode,
      contentHash,
      normalizedContent,
      pluginProperties: unified.frontmatter.wiki,
      obsidianProperties: unified.frontmatter.obsidian,
      wikiPageFields: unified.wikiPage,
      remoteRevisionId: writeResult.remoteRevisionId,
      remotePageId: writeResult.remotePageId || request.remotePageId,
      localPath: unified.resolvedPath.localPath,
      remotePath: unified.resolvedPath.remotePath,
      capturedAt: Date.now(),
      propertyBaselineKnown: true
    })
  });
  const pushResult = {
    ok: transaction.fullySucceeded,
    direction: "push",
    identity: plan.identity,
    versionGate: plan.versionGate,
    conflict: plan.conflict,
    transaction,
    message: transaction.fullySucceeded ? "push committed" : transaction.error || "push failed",
    fullySucceeded: transaction.fullySucceeded
  };
  return {
    ...pushResult,
    code: resolveOrchestratorFailureCode(pushResult)
  };
}
async function runPull(adapters, request, hash) {
  const unifiedResult = wikiJsToUnified({
    content: request.remoteContent,
    remotePath: request.remotePath,
    siteId: request.siteId,
    pathMapper: adapters.pathMapper,
    title: request.title,
    locale: request.locale,
    pageId: request.pageId,
    remoteWiki: request.remoteWiki,
    existingLocalMarkdown: request.existingLocalMarkdown
  });
  if (!unifiedResult.ok) {
    return {
      ok: false,
      direction: "pull",
      message: unifiedResult.message,
      fullySucceeded: false,
      code: inferSyncErrorCodeFromMessage(unifiedResult.message) ?? "METADATA_PARSE_ERROR"
    };
  }
  const unified = unifiedResult.value;
  const note = unifiedToObsidian(unified);
  if (!note.ok) {
    return {
      ok: false,
      direction: "pull",
      message: note.message,
      fullySucceeded: false,
      code: inferSyncErrorCodeFromMessage(note.message) ?? "FRONTMATTER_INVALID"
    };
  }
  const existing = request.existingLocalMarkdown ? classifyFrontmatter(request.existingLocalMarkdown) : void 0;
  const localVersion = existing?.wiki.versionCode;
  const remoteVersion = request.remoteWiki?.versionCode ?? unified.frontmatter.wiki.versionCode;
  const documentId = unified.frontmatter.wiki.documentId || existing?.wiki.documentId || request.remoteWiki?.documentId || "";
  const remoteNormalized = note.value.markdown;
  const localNormalized = request.existingLocalMarkdown ?? remoteNormalized;
  const localHash = await hash(localNormalized);
  const remoteHash = await hash(remoteNormalized);
  const baseSnap = documentId ? adapters.baseStore.getLatest({
    siteId: request.siteId,
    documentId,
    pageKey: unified.resolvedPath.pageKey,
    locale: unified.resolvedPath.locale,
    versionCode: remoteVersion
  }) : void 0;
  const conflictInput = {
    base: baseSnap && baseSnap.propertyBaselineKnown !== false ? {
      contentHash: baseSnap.contentHash,
      normalizedContent: baseSnap.normalizedContent,
      pluginProperties: baseSnap.pluginProperties,
      obsidianProperties: baseSnap.obsidianProperties,
      wikiPageFields: baseSnap.wikiPageFields
    } : void 0,
    local: {
      contentHash: localHash,
      normalizedContent: localNormalized,
      pluginProperties: existing?.wiki ?? unified.frontmatter.wiki,
      obsidianProperties: existing?.obsidian ?? unified.frontmatter.obsidian
    },
    remote: {
      contentHash: remoteHash,
      normalizedContent: remoteNormalized,
      pluginProperties: unified.frontmatter.wiki,
      obsidianProperties: unified.frontmatter.obsidian,
      wikiPageFields: unified.wikiPage
    }
  };
  const plan = planSyncPipeline({
    identity: {
      siteId: request.siteId,
      locale: unified.resolvedPath.locale,
      documentId: documentId || void 0,
      versionCode: remoteVersion || localVersion,
      pageKey: unified.resolvedPath.pageKey,
      localPath: unified.resolvedPath.localPath,
      remotePath: unified.resolvedPath.remotePath,
      remotePageId: request.pageId,
      index: adapters.identityIndex
    },
    version: {
      direction: "pull",
      localVersion,
      remoteVersion,
      localFileExists: request.localFileExists ?? Boolean(request.existingLocalMarkdown),
      scope: {
        siteId: request.siteId,
        documentId,
        pageKey: unified.resolvedPath.pageKey,
        locale: unified.resolvedPath.locale
      }
    },
    conflict: conflictInput
  });
  if (plan.blocked) {
    const blocked = {
      ok: false,
      direction: "pull",
      identity: plan.identity,
      versionGate: plan.versionGate,
      conflict: plan.conflict,
      message: plan.blockReason || "blocked",
      fullySucceeded: false
    };
    return {
      ...blocked,
      code: resolveOrchestratorFailureCode(blocked)
    };
  }
  const normalizedContent = note.value.markdown;
  const contentHash = await hash(normalizedContent);
  const lockKey = documentId || note.value.localPath;
  const transaction = await runSyncCommitTransaction({
    siteId: request.siteId,
    lockKey,
    write: () => request.writeLocal({ localPath: note.value.localPath, markdown: note.value.markdown }),
    baseStore: adapters.baseStore,
    buildBaseSnapshot: () => ({
      siteId: request.siteId,
      documentId,
      mappingId: unified.resolvedPath.mappingId,
      pageKey: unified.resolvedPath.pageKey,
      locale: unified.resolvedPath.locale,
      versionCode: remoteVersion,
      contentHash,
      normalizedContent,
      pluginProperties: unified.frontmatter.wiki,
      obsidianProperties: unified.frontmatter.obsidian,
      wikiPageFields: unified.wikiPage,
      remotePageId: request.pageId,
      localPath: note.value.localPath,
      remotePath: unified.resolvedPath.remotePath,
      capturedAt: Date.now(),
      propertyBaselineKnown: true
    })
  });
  const pullResult = {
    ok: transaction.fullySucceeded,
    direction: "pull",
    identity: plan.identity,
    versionGate: plan.versionGate,
    transaction,
    message: transaction.fullySucceeded ? "pull committed" : transaction.error || "pull failed",
    fullySucceeded: transaction.fullySucceeded
  };
  return {
    ...pullResult,
    code: resolveOrchestratorFailureCode(pullResult)
  };
}
var init_sync_orchestrator = __esm({
  "src/sync/sync-orchestrator.ts"() {
    "use strict";
    init_frontmatter_parser();
    init_paths();
    init_obsidian_to_unified();
    init_unified_to_wikijs();
    init_wikijs_to_unified();
    init_unified_to_obsidian();
    init_sync_pipeline();
    init_sync_transaction();
    init_error_codes();
  }
});

// src/sync/core-bridge.ts
function normalizeSyncCoreMode(value) {
  return value === "legacy" ? "legacy" : "v2";
}
function useV2SyncCore(settings) {
  return normalizeSyncCoreMode(settings?.syncCoreMode) === "v2";
}
function pathMapperFromV1Config(config, options2) {
  const migrated = migrateMappingConfigToV2(config, {
    siteName: options2?.siteName,
    baseUrl: options2?.baseUrl || "https://example.invalid",
    defaultSiteId: config.siteId || "default-site"
  });
  if (!migrated.ok || !migrated.config) return null;
  const mappings = migrated.config.sites.flatMap((site) => site.mappings);
  if (mappings.length === 0) return null;
  return { mapper: new ConfigPathMapper(mappings), mappings };
}
function guardPushVersion(input) {
  if (input.mode === "legacy") {
    const gate = evaluatePushVersionGate({
      localVersion: input.localVersion,
      remoteVersion: input.remoteVersion,
      remoteExists: input.remoteExists,
      scope: input.scope,
      remoteScope: input.remoteScope
    });
    return gate.ok ? { ok: true, relation: gate.relation, direction: "push" } : { ok: false, code: gate.code, message: gate.message };
  }
  return evaluateSyncVersionGate({
    direction: "push",
    localVersion: input.localVersion,
    remoteVersion: input.remoteVersion,
    remoteExists: input.remoteExists,
    scope: input.scope,
    remoteScope: input.remoteScope
  });
}
function guardPullVersion(input) {
  if (input.mode === "legacy") {
    const gate = evaluatePullVersionGate({
      localVersion: input.localVersion,
      remoteVersion: input.remoteVersion,
      localFileExists: input.localFileExists,
      scope: input.scope,
      remoteScope: input.remoteScope
    });
    return gate.ok ? { ok: true, relation: gate.relation, direction: "pull" } : { ok: false, code: gate.code, message: gate.message };
  }
  return evaluateSyncVersionGate({
    direction: "pull",
    localVersion: input.localVersion,
    remoteVersion: input.remoteVersion,
    localFileExists: input.localFileExists,
    scope: input.scope,
    remoteScope: input.remoteScope
  });
}
function prepareV2PushContent(input) {
  if (!input.pathMapper) {
    const classified = classifyFrontmatter(input.markdown);
    if (classified.wikiConflict) {
      return { ok: false, message: "wiki \u547D\u540D\u7A7A\u95F4\u51B2\u7A81\uFF0C\u5DF2\u963B\u6B62 v2 \u63A8\u9001\u8F6C\u6362" };
    }
    const withBlock = defaultMetadataCodec.replace(input.transformedBody, classified.obsidian);
    const content = upsertMetadataDisplay(withBlock, classified.obsidian);
    const title = typeof classified.obsidian.title === "string" && classified.obsidian.title.trim() || input.localPath.split("/").pop()?.replace(/\.md$/i, "") || input.localPath;
    return { ok: true, content, title, diagnostics: classified.diagnostics.map((d) => d.message) };
  }
  const unified = obsidianToUnified({
    markdown: input.markdown,
    localPath: input.localPath,
    pathMapper: input.pathMapper,
    siteId: input.siteId,
    locale: input.locale
  });
  if (!unified.ok) {
    return { ok: false, message: unified.message };
  }
  const withBody = {
    ...unified.value,
    body: input.transformedBody
  };
  const wiki = unifiedToWikiJs(withBody);
  if (!wiki.ok) return { ok: false, message: wiki.message };
  return {
    ok: true,
    content: wiki.value.content,
    remotePath: wiki.value.path,
    title: wiki.value.title,
    diagnostics: wiki.diagnostics.map((d) => d.message)
  };
}
var init_core_bridge = __esm({
  "src/sync/core-bridge.ts"() {
    "use strict";
    init_path_mapper();
    init_mapping_migration();
    init_version_code();
    init_version_gate();
    init_identity_resolver();
    init_frontmatter_parser();
    init_metadata_codec();
    init_metadata_display();
    init_obsidian_to_unified();
    init_unified_to_wikijs();
  }
});

// src/sync/live-v2-prepare.ts
function prepareMarkdownForOrchestratedPush(markdown, opts) {
  const fill = planPluginPropertyFillFromMarkdown(markdown, {
    mappedRemotePath: opts.mappedRemotePath,
    remote: {},
    defaults: { locale: opts.locale, publishState: "published" }
  });
  if (fill.flags.wikiNamespaceConflict) {
    return { ok: false, message: "wiki \u547D\u540D\u7A7A\u95F4\u51B2\u7A81\uFF0C\u5DF2\u963B\u6B62\u63A8\u9001" };
  }
  if (fill.flags.legacyPathMismatch && fill.flags.requiresConfirmation) {
    return {
      ok: false,
      message: "legacyPathMismatch\uFF1A\u65E7 wikiPath \u4E0E\u6620\u5C04\u8DEF\u5F84\u4E0D\u4E00\u81F4\uFF0C\u8BF7\u5148\u8FD0\u884C Frontmatter \u8FC1\u79FB\u786E\u8BA4"
    };
  }
  if (fill.flags.needsVersionInitialization || !fill.wiki.versionCode) {
    return {
      ok: false,
      message: "versionCode \u7F3A\u5931\uFF08needsVersionInitialization\uFF09\uFF0C\u62D2\u7EDD\u4F2A\u9020\u9ED8\u8BA4\u7248\u672C"
    };
  }
  let next = markdown;
  if (!fill.wiki.documentId) {
    const id = `doc_${randomId()}`;
    const withId = planPluginPropertyFillFromMarkdown(markdown, {
      mappedRemotePath: opts.mappedRemotePath,
      remote: {},
      defaults: { locale: opts.locale, publishState: "published", documentId: id }
    });
    const applied = applyPluginPropertyFill(markdown, withId);
    if (!applied.ok) return { ok: false, message: applied.reason };
    next = applied.markdown;
  } else if (fill.canAutoWrite) {
    const applied = applyPluginPropertyFill(markdown, fill);
    if (applied.ok) next = applied.markdown;
  }
  return { ok: true, markdown: next };
}
function randomId() {
  try {
    const c = globalThis.crypto;
    if (c?.randomUUID) return c.randomUUID().replace(/-/g, "").slice(0, 16);
  } catch {
  }
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}
var init_live_v2_prepare = __esm({
  "src/sync/live-v2-prepare.ts"() {
    "use strict";
    init_metadata_migration();
  }
});

// src/content/markdown.ts
async function transformMarkdown(source, resolveWiki, resolveLocal) {
  const warnings = [];
  const errors = [];
  const output = [];
  let cursor = 0;
  for (const match of source.matchAll(FENCE)) {
    const index = match.index ?? 0;
    if (index > cursor) {
      output.push(await transformProse(source.slice(cursor, index), resolveWiki, resolveLocal, warnings, errors));
    }
    output.push(match[0]);
    cursor = index + match[0].length;
  }
  if (cursor < source.length) {
    output.push(await transformProse(source.slice(cursor), resolveWiki, resolveLocal, warnings, errors));
  }
  return { markdown: output.join(""), warnings, errors };
}
function publishBlockedReason(transform) {
  if (transform.errors.length === 0) return null;
  return `\u9644\u4EF6\u6216\u5D4C\u5165\u5904\u7406\u5931\u8D25\uFF0C\u5DF2\u53D6\u6D88\u53D1\u5E03\uFF1A${transform.errors.join("\uFF1B")}`;
}
async function transformProse(source, resolveWiki, resolveLocal, warnings, errors) {
  const pieces = tokenizeProse(source);
  let output = "";
  for (const piece of pieces) {
    if (piece.kind === "text" || piece.kind === "code") {
      output += piece.text;
      continue;
    }
    if (piece.kind === "wiki") {
      const resolved2 = await resolveWiki(piece.target, piece.heading, piece.embed);
      output += renderResolved(piece.embed, piece.label || piece.target, resolved2, piece.raw, warnings, errors);
      continue;
    }
    const resolved = await resolveLocal(piece.href, piece.embed);
    if (!resolved) {
      output += piece.raw;
      continue;
    }
    output += renderResolved(
      piece.embed,
      piece.label || resolved.label || piece.href,
      { ...resolved, title: resolved.title ?? piece.title },
      piece.raw,
      warnings,
      errors
    );
  }
  return output;
}
function renderResolved(embed, label2, resolved, fallback, warnings, errors) {
  if (resolved.warning) warnings.push(resolved.warning);
  if (resolved.failed) {
    errors.push(resolved.warning || `\u65E0\u6CD5\u5904\u7406\u94FE\u63A5 ${fallback}`);
    return fallback;
  }
  if (resolved.transclusion != null) return resolved.transclusion;
  if (!resolved.href) return fallback;
  const href = resolved.href;
  const text = escapeLinkLabel(label2 || resolved.label || href);
  const titled = resolved.title ? `${href} ${resolved.title}` : href;
  const media = resolved.media ?? (resolved.asPageLink ? "page" : embed ? "image" : "file");
  if (media === "pdf" && embed) {
    return `<iframe src="${escapeAttribute(href)}" title="${escapeAttribute(resolved.label || label2)}" width="100%" height="640"></iframe>`;
  }
  if (media === "page" || resolved.asPageLink || media === "pdf" && !embed || media === "file" && !embed) {
    return `[${text}](${titled})`;
  }
  return embed || media === "image" ? `![${text}](${titled})` : `[${text}](${titled})`;
}
function escapeLinkLabel(label2) {
  return label2.replace(/\\/g, "\\\\").replace(/\[/g, "\\[").replace(/\]/g, "\\]");
}
function escapeAttribute(value) {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}
function tokenizeProse(source) {
  const pieces = [];
  let text = "";
  let index = 0;
  const flush = () => {
    if (text) {
      pieces.push({ kind: "text", text });
      text = "";
    }
  };
  while (index < source.length) {
    const code = readInlineCode(source, index);
    if (code) {
      flush();
      pieces.push({ kind: "code", text: code.text });
      index = code.next;
      continue;
    }
    const wiki = readWikiLink(source, index);
    if (wiki) {
      flush();
      pieces.push(wiki.piece);
      index = wiki.next;
      continue;
    }
    const md = readMarkdownLink(source, index);
    if (md) {
      flush();
      pieces.push(md.piece);
      index = md.next;
      continue;
    }
    text += source[index];
    index += 1;
  }
  flush();
  return pieces;
}
function readInlineCode(source, index) {
  if (source[index] !== "`") return void 0;
  let ticks = 0;
  while (source[index + ticks] === "`") ticks += 1;
  let cursor = index + ticks;
  while (cursor < source.length) {
    if (source[cursor] === "`") {
      let close = 0;
      while (source[cursor + close] === "`") close += 1;
      if (close === ticks) {
        return { text: source.slice(index, cursor + close), next: cursor + close };
      }
      cursor += close;
      continue;
    }
    cursor += 1;
  }
  return void 0;
}
function readWikiLink(source, index) {
  if (index > 0 && source[index - 1] === "\\") return void 0;
  const embed = source.startsWith("![[", index);
  const start = embed ? index : source.startsWith("[[", index) ? index : -1;
  if (start === -1) return void 0;
  const contentStart = start + (embed ? 3 : 2);
  const end = source.indexOf("]]", contentStart);
  if (end === -1) return void 0;
  const raw = source.slice(start, end + 2);
  const inner = source.slice(contentStart, end);
  const aliasAt = inner.indexOf("|");
  const targetPart = aliasAt === -1 ? inner : inner.slice(0, aliasAt);
  const label2 = aliasAt === -1 ? void 0 : inner.slice(aliasAt + 1);
  const headingAt = targetPart.indexOf("#");
  const target = (headingAt === -1 ? targetPart : targetPart.slice(0, headingAt)).trim();
  const heading2 = headingAt === -1 ? void 0 : targetPart.slice(headingAt + 1).trim();
  if (!target) return void 0;
  return {
    piece: { kind: "wiki", embed, raw, target, heading: heading2, label: label2 },
    next: end + 2
  };
}
function readMarkdownLink(source, index) {
  const embed = source.startsWith("![", index);
  if (!embed && source[index] !== "[") return void 0;
  if (source.startsWith("![[", index) || source.startsWith("[[", index)) return void 0;
  const labelStart = index + (embed ? 2 : 1);
  const labelEnd = findBalanced(source, labelStart, "[", "]");
  if (labelEnd === -1 || source[labelEnd + 1] !== "(") return void 0;
  const hrefStart = labelEnd + 2;
  const hrefEnd = findBalanced(source, hrefStart, "(", ")");
  if (hrefEnd === -1) return void 0;
  const label2 = source.slice(labelStart, labelEnd);
  const rawDest = source.slice(hrefStart, hrefEnd).trim();
  const parsed = parseLinkDestination(rawDest);
  if (!parsed || !isLocalHref(parsed.href)) return void 0;
  return {
    piece: {
      kind: "mdlink",
      embed,
      label: label2,
      href: parsed.href,
      title: parsed.title,
      raw: source.slice(index, hrefEnd + 1)
    },
    next: hrefEnd + 1
  };
}
function findBalanced(source, start, open, close) {
  let depth = 1;
  for (let index = start; index < source.length; index += 1) {
    const char = source[index];
    if (char === "\\" && index + 1 < source.length) {
      index += 1;
      continue;
    }
    if (char === open) depth += 1;
    else if (char === close) {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  return -1;
}
function parseLinkDestination(raw) {
  if (!raw) return void 0;
  if (raw.startsWith("<")) {
    const end = raw.indexOf(">");
    if (end === -1) return void 0;
    const href = raw.slice(1, end).trim();
    const rest = raw.slice(end + 1).trim();
    return { href, ...rest ? { title: rest } : {} };
  }
  const titleMatch = raw.match(/^(\S+)\s+([\"'].*[\"'])$/);
  if (titleMatch) return { href: titleMatch[1], title: titleMatch[2] };
  return { href: raw };
}
function isLocalHref(href) {
  const lower = href.toLowerCase();
  if (!href || href.startsWith("#") || href.startsWith("/")) return false;
  return !/^[a-z][a-z0-9+.-]*:/.test(lower);
}
function stripHeading(href) {
  const hash = href.indexOf("#");
  if (hash === -1) return { path: href };
  const heading2 = href.slice(hash + 1);
  return { path: href.slice(0, hash), heading: safeDecode(heading2) };
}
function safeDecode(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
var FENCE;
var init_markdown = __esm({
  "src/content/markdown.ts"() {
    "use strict";
    FENCE = /```[\s\S]*?```|~~~[\s\S]*?~~~/g;
  }
});

// src/api/retry.ts
function isAbortError(error) {
  if (!error || typeof error !== "object") return false;
  const name = error.name;
  const message = error instanceof Error ? error.message : String(error);
  return name === "AbortError" || /aborted|cancelled|canceled|The operation was aborted/i.test(message);
}
function isTimeoutError(error) {
  if (error instanceof WikiRequestTimeoutError) return true;
  if (!error || typeof error !== "object") return false;
  const code = error.code;
  const name = error.name;
  return code === "ETIMEDOUT" || name === "TimeoutError" || name === "WikiRequestTimeoutError";
}
function isTransientError(error) {
  if (isAbortError(error) && !isTimeoutError(error)) return false;
  const status = statusOf(error);
  if (typeof status === "number") {
    return status === 429 || status >= 500;
  }
  const code = codeOf(error);
  if (code && TRANSIENT_CODES.has(code.toUpperCase())) return true;
  if (isTimeoutError(error)) return true;
  const message = error instanceof Error ? error.message : String(error);
  return /socket hang up|network error|fetch failed|temporarily unavailable|ECONNRESET|ETIMEDOUT/i.test(message) && !/abort/i.test(message);
}
async function retryOnTransientError(run, options2 = {}) {
  const attempts = Math.max(1, options2.attempts ?? DEFAULT_RETRY_ATTEMPTS);
  const sleep = options2.sleep ?? defaultSleep;
  const signal = options2.signal;
  let last;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    if (signal?.aborted) throw abortAsError(signal);
    try {
      return await run();
    } catch (error) {
      last = error;
      if (!isTransientError(error) || attempt === attempts) throw error;
      if (signal?.aborted) throw abortAsError(signal);
      await sleep(retryDelayMs(attempt, options2, error));
    }
  }
  throw last;
}
function retryDelayMs(attempt, options2 = {}, error) {
  const base = options2.baseDelayMs ?? DEFAULT_RETRY_BASE_DELAY_MS;
  const max = options2.maxDelayMs ?? DEFAULT_RETRY_MAX_DELAY_MS;
  const fallback = Math.min(max, base * 2 ** (attempt - 1));
  const fromHeader = error instanceof WikiHttpError ? error.retryAfterMs : void 0;
  if (fromHeader == null) return fallback;
  const cap = Math.max(max, 6e4);
  return Math.min(Math.max(0, fromHeader), cap);
}
function statusOf(error) {
  if (error instanceof WikiHttpError) return error.status;
  if (error && typeof error === "object" && typeof error.status === "number") {
    return error.status;
  }
  return void 0;
}
function codeOf(error) {
  if (!error || typeof error !== "object") return void 0;
  const code = error.code;
  return typeof code === "string" && code.trim() ? code.trim() : void 0;
}
function abortAsError(signal) {
  if (signal.reason instanceof Error) return signal.reason;
  const error = new Error("\u5DF2\u53D6\u6D88\u8BF7\u6C42");
  error.name = "AbortError";
  return error;
}
function defaultSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
var DEFAULT_RETRY_ATTEMPTS, DEFAULT_RETRY_BASE_DELAY_MS, DEFAULT_RETRY_MAX_DELAY_MS, TRANSIENT_CODES;
var init_retry = __esm({
  "src/api/retry.ts"() {
    "use strict";
    init_http_client();
    init_http_client();
    DEFAULT_RETRY_ATTEMPTS = 3;
    DEFAULT_RETRY_BASE_DELAY_MS = 200;
    DEFAULT_RETRY_MAX_DELAY_MS = 2e3;
    TRANSIENT_CODES = /* @__PURE__ */ new Set([
      "ECONNRESET",
      "ECONNREFUSED",
      "ETIMEDOUT",
      "ENOTFOUND",
      "EAI_AGAIN",
      "ECONNABORTED",
      "ENETUNREACH",
      "EHOSTUNREACH",
      "EPIPE"
    ]);
  }
});

// src/content/assets.ts
function fileExtension(name) {
  return name.split(".").pop()?.toLowerCase() ?? "";
}
function isImageFile(name) {
  return IMAGE_EXTENSIONS.has(fileExtension(name));
}
function isPdfFile(name) {
  return fileExtension(name) === "pdf";
}
function assetMedia(name) {
  if (isImageFile(name)) return "image";
  if (isPdfFile(name)) return "pdf";
  return "file";
}
function assetHashKey(siteId, hash, destination) {
  if (!destination) return `hash:${siteId}:${hash}`;
  const locale = (destination.locale ?? "").trim();
  const folder = destination.folderPath.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
  const fileName2 = destination.fileName.trim();
  return `hash:${siteId}:${locale}:${folder}:${fileName2}:${hash}`;
}
function lookupCachedAsset(assets, siteId, localPath, hash, destination) {
  const byPath = assets[localPath];
  if (recordMatches(byPath, siteId, hash, destination)) return byPath;
  if (destination) {
    const byDest = assets[assetHashKey(siteId, hash, destination)];
    if (recordMatches(byDest, siteId, hash, destination)) return byDest;
  }
  const legacy = assets[assetHashKey(siteId, hash)];
  if (recordMatches(legacy, siteId, hash, destination)) return legacy;
  return void 0;
}
function storeCachedAsset(assets, record) {
  assets[record.localPath] = record;
  if (record.siteId && record.hash) {
    const key = assetHashKey(record.siteId, record.hash, {
      folderPath: record.folderPath,
      fileName: record.fileName,
      locale: record.locale
    });
    assets[key] = { ...record };
  }
}
function recordMatches(record, siteId, hash, destination) {
  if (!record || record.siteId !== siteId || record.hash !== hash) return false;
  if (!destination) return true;
  if (record.folderPath !== destination.folderPath || record.fileName !== destination.fileName) return false;
  if (destination.locale && record.locale && record.locale !== destination.locale) return false;
  return true;
}
var IMAGE_EXTENSIONS;
var init_assets = __esm({
  "src/content/assets.ts"() {
    "use strict";
    init_retry();
    IMAGE_EXTENSIONS = /* @__PURE__ */ new Set(["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "avif"]);
  }
});

// src/content/links.ts
function pageLinkFromFrontmatter(frontmatter, destPath, destBasename, fallbackLocale, heading2) {
  const meta = migrateLegacyFrontmatter(frontmatter);
  const path = normalizeWikiPath(meta.path ?? "");
  if (!path) {
    return { warning: `${destPath} \u6CA1\u6709 wikiPath \u6216 wiki.path\uFF0C\u5185\u90E8\u94FE\u63A5\u4FDD\u6301\u539F\u6837` };
  }
  const locale = meta.locale || fallbackLocale;
  return {
    href: pageHref(locale, path, heading2),
    label: meta.title || destBasename,
    asPageLink: true,
    media: "page"
  };
}
var init_links = __esm({
  "src/content/links.ts"() {
    "use strict";
    init_types();
    init_paths();
  }
});

// src/content/sections.ts
function stripMarkdownFrontmatter(source) {
  return source.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "");
}
function extractMarkdownSection(markdown, heading2) {
  const body = stripMarkdownFrontmatter(markdown).replace(/^\r?\n/, "");
  if (!heading2?.trim()) return body;
  const want = normalizeHeading(heading2);
  const lines = body.split(/\r?\n/);
  let start = -1;
  let startLevel = 0;
  for (let index = 0; index < lines.length; index += 1) {
    const match = lines[index].match(/^(#{1,6})\s+(.+?)\s*#*\s*$/);
    if (!match) continue;
    if (normalizeHeading(match[2]) === want) {
      start = index + 1;
      startLevel = match[1].length;
      break;
    }
  }
  if (start === -1) return null;
  const output = [];
  for (let index = start; index < lines.length; index += 1) {
    const match = lines[index].match(/^(#{1,6})\s+/);
    if (match && match[1].length <= startLevel) break;
    output.push(lines[index]);
  }
  return output.join("\n").trim();
}
function normalizeHeading(heading2) {
  return heading2.trim().toLowerCase().replace(/\s+/g, " ");
}
var init_sections = __esm({
  "src/content/sections.ts"() {
    "use strict";
  }
});

// src/sync/links.ts
async function resolveWikiLink(ctx, source, target, heading2, embed, stack = []) {
  const dest = ctx.app.metadataCache.getFirstLinkpathDest(target, source.path);
  if (!dest) {
    return { warning: `${source.path}\uFF1A\u627E\u4E0D\u5230 [[${target}]]` };
  }
  if (dest.extension === "md") {
    if (embed) return transcludeMarkdown(ctx, source, dest, target, heading2, stack);
    return pageLinkFor(ctx, dest, heading2);
  }
  return resolveAttachment(ctx, source, dest, embed);
}
async function resolveMarkdownLink(ctx, source, href, embed, stack = []) {
  if (!isLocalHref(href)) return void 0;
  const decoded = stripHeading(safeDecode2(href));
  const dest = ctx.app.metadataCache.getFirstLinkpathDest(decoded.path, source.path);
  if (!dest) {
    return { warning: `${source.path}\uFF1A\u627E\u4E0D\u5230\u672C\u5730\u94FE\u63A5 ${href}` };
  }
  if (dest.extension === "md") {
    if (embed) return transcludeMarkdown(ctx, source, dest, dest.basename, decoded.heading, stack);
    return pageLinkFor(ctx, dest, decoded.heading);
  }
  return resolveAttachment(ctx, source, dest, embed);
}
function pageLinkFor(ctx, dest, heading2) {
  const frontmatter = ctx.app.metadataCache.getFileCache(dest)?.frontmatter;
  return pageLinkFromFrontmatter(frontmatter, dest.path, dest.basename, ctx.locale, heading2);
}
async function transcludeMarkdown(ctx, source, dest, target, heading2, stack) {
  const chain = [...stack, source.path];
  if (chain.includes(dest.path) || chain.length > MAX_EMBED_DEPTH) {
    const link2 = pageLinkFor(ctx, dest, heading2);
    return {
      ...link2,
      asPageLink: true,
      warning: `${source.path}\uFF1A\u5D4C\u5165 ![[${target}]] \u53D1\u751F\u5FAA\u73AF\u6216\u5C42\u7EA7\u8FC7\u6DF1\uFF0C\u5DF2\u6539\u6210\u9875\u9762\u94FE\u63A5`
    };
  }
  const markdown = await ctx.app.vault.read(dest);
  const section = extractMarkdownSection(markdown, heading2);
  if (section == null) {
    const link2 = pageLinkFor(ctx, dest, heading2);
    return {
      ...link2,
      asPageLink: true,
      warning: `${source.path}\uFF1A\u627E\u4E0D\u5230 ![[${target}]] \u4E2D\u7684\u6807\u9898 ${heading2}`
    };
  }
  const body = section || stripMarkdownFrontmatter(markdown);
  const inner = await transformMarkdown(
    body,
    (innerTarget, innerHeading, innerEmbed) => resolveWikiLink(ctx, dest, innerTarget, innerHeading, innerEmbed, chain),
    (innerHref, innerEmbed) => resolveMarkdownLink(ctx, dest, innerHref, innerEmbed, chain)
  );
  if (inner.errors.length) {
    return { failed: true, warning: inner.errors.join("\uFF1B") };
  }
  return {
    transclusion: inner.markdown,
    warning: inner.warnings.length ? inner.warnings.join("\uFF1B") : void 0
  };
}
async function resolveAttachment(ctx, source, dest, _embed) {
  const media = assetMedia(dest.name);
  if (dest.stat.size > MAX_ASSET_BYTES) {
    return { failed: true, warning: `${source.path}\uFF1A${dest.name} \u8D85\u8FC7 10 MB\uFF0C\u672A\u4E0A\u4F20` };
  }
  const folderPath = plannedAssetFolder(ctx, dest);
  if (!ctx.allowUpload) {
    return {
      href: publicHref(ctx.locale, folderPath, dest.name),
      label: dest.basename,
      media
    };
  }
  if (!ctx.client) {
    return { failed: true, warning: `${source.path}\uFF1A\u65E0\u6CD5\u4E0A\u4F20 ${dest.name}` };
  }
  const bytes = await ctx.app.vault.readBinary(dest);
  const hash = await sha256Bytes(bytes);
  const destination = { folderPath, fileName: dest.name, locale: ctx.locale };
  const cached = lookupCachedAsset(ctx.store.assets, ctx.siteId, dest.path, hash, destination);
  if (cached) {
    return {
      href: publicHref(ctx.locale, cached.folderPath, cached.fileName),
      label: dest.basename,
      media
    };
  }
  try {
    const asset = await retryOnTransientError(
      () => ctx.client.uploadAsset(ctx.siteId, dest.name, bytes, mimeType(dest.name), folderPath, ctx.locale)
    );
    storeCachedAsset(ctx.store.assets, {
      localPath: dest.path,
      siteId: ctx.siteId,
      assetId: asset.id,
      folderPath: asset.folderPath ?? folderPath,
      fileName: asset.fileName,
      locale: ctx.locale,
      hash,
      lastUploadTime: Date.now()
    });
    await ctx.store.persist();
    return {
      href: publicHref(ctx.locale, asset.folderPath ?? folderPath, asset.fileName),
      label: dest.basename,
      media
    };
  } catch (error) {
    if (error instanceof WikiHttpError && (error.status === 401 || error.status === 403)) {
      return { failed: true, warning: `${source.path}\uFF1A\u4E0A\u4F20 ${dest.name} \u5931\u8D25\uFF1A${error.message}` };
    }
    const message = error instanceof Error ? error.message : String(error);
    return { failed: true, warning: `${source.path}\uFF1A\u4E0A\u4F20 ${dest.name} \u5931\u8D25\uFF1A${message}` };
  }
}
function plannedAssetFolder(ctx, dest) {
  return sanitizeFolderPath(
    [ctx.settings.assetFolder.trim() || "attachments", dest.parent?.path === "/" ? "" : dest.parent?.path ?? ""].filter((segment) => Boolean(segment)).join("/")
  );
}
function safeDecode2(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
var MAX_ASSET_BYTES, MAX_EMBED_DEPTH;
var init_links2 = __esm({
  "src/sync/links.ts"() {
    "use strict";
    init_wiki_client();
    init_assets();
    init_links();
    init_markdown();
    init_sections();
    init_paths();
    MAX_ASSET_BYTES = 10 * 1024 * 1024;
    MAX_EMBED_DEPTH = 3;
  }
});

// src/sync/live-v2-assets.ts
async function preparePushMarkdownWithVaultAssets(input) {
  const split = splitFrontmatter(input.markdown);
  const body = split.body;
  const store = {
    assets: input.assets,
    persist: input.persist
  };
  const linkCtx = {
    app: input.app,
    client: input.client,
    settings: input.settings,
    store,
    siteId: input.siteId,
    locale: input.locale,
    allowUpload: input.allowUpload !== false
  };
  const transformed = await transformMarkdown(
    body,
    (target, heading2, embed) => resolveWikiLink(linkCtx, input.file, target, heading2, embed),
    (href, embed) => resolveMarkdownLink(linkCtx, input.file, href, embed)
  );
  const blocked = publishBlockedReason(transformed);
  if (blocked) {
    return { ok: false, message: blocked, warnings: transformed.warnings };
  }
  let markdown;
  if (split.fenceMatched) {
    const fenceEnd = input.markdown.indexOf(split.body);
    const head = fenceEnd >= 0 ? input.markdown.slice(0, fenceEnd) : rebuildFence(input.markdown, split.body);
    markdown = `${head}${transformed.markdown}`;
  } else {
    markdown = transformed.markdown;
  }
  return { ok: true, markdown, warnings: transformed.warnings };
}
function rebuildFence(original, body) {
  const idx = original.lastIndexOf(body);
  if (idx >= 0) return original.slice(0, idx);
  const match = original.match(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n)?/);
  return match ? match[0] : "";
}
var init_live_v2_assets = __esm({
  "src/sync/live-v2-assets.ts"() {
    "use strict";
    init_markdown();
    init_frontmatter_parser();
    init_links2();
  }
});

// src/sync/live-v2-sync.ts
function shouldUseLiveOrchestrator(settings) {
  return useV2SyncCore(settings);
}
async function loadLivePathMapper(app, settings) {
  const adapter = {
    exists: async (path) => Boolean(app.vault.getAbstractFileByPath(path)),
    read: async (path) => {
      const file = app.vault.getAbstractFileByPath(path);
      if (!(file instanceof import_obsidian5.TFile)) throw new Error(`missing ${path}`);
      return app.vault.read(file);
    }
  };
  const loaded = await loadVaultMappingConfig(adapter);
  const defaults = applyMappingDefaults(loaded.config, {
    siteId: settings.siteId,
    locale: settings.locale
  });
  if (loaded.found && loaded.path) {
    try {
      const text = await adapter.read(loaded.path);
      const ensured = ensureMappingConfigV2FromYaml(text, {
        parseV1: parseMappingConfig,
        siteName: settings.siteId || "default-site",
        baseUrl: settings.baseUrl || "https://example.invalid",
        defaultSiteId: settings.siteId || "default-site"
      });
      if (ensured.ok && ensured.config) {
        const mappings2 = ensured.config.sites.flatMap((s) => s.mappings);
        if (!mappings2.length) return { error: "mapping config has no enabled mappings" };
        return {
          mapper: new ConfigPathMapper(mappings2),
          config: ensured.config,
          source: ensured.alreadyV2 ? "v2" : "v1-migrated"
        };
      }
      return { error: ensured.message || "ensure v2 failed" };
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) };
    }
  }
  const migrated = migrateMappingConfigToV2(defaults, {
    siteName: settings.siteId || "default-site",
    baseUrl: settings.baseUrl || "https://example.invalid",
    defaultSiteId: settings.siteId || "default-site"
  });
  if (!migrated.ok || !migrated.config) return { error: migrated.message || "mapping migrate failed" };
  const mappings = migrated.config.sites.flatMap((s) => s.mappings);
  if (!mappings.length) return { error: "no mappings available for PathMapper" };
  return { mapper: new ConfigPathMapper(mappings), config: migrated.config, source: "v1-migrated" };
}
async function toPageWrite(payload) {
  const path = payload.path.replace(/^\//, "");
  const html2 = await marked.parse(payload.content);
  return {
    path,
    title: payload.title,
    editor: "markdown",
    content: payload.content,
    render: typeof html2 === "string" ? html2 : String(html2),
    locale: payload.locale,
    publishState: "published"
  };
}
async function pushOneViaOrchestrator(input) {
  const { host, file, mapper, client, siteId } = input;
  const source = await host.app.vault.read(file);
  const resolved = mapper.resolveLocal(file.path, siteId);
  if (isMappingError(resolved)) {
    return {
      localPath: file.path,
      action: "error",
      message: `PathMapper: ${resolved.code} \u2014 ${resolved.message}`,
      code: mapMappingErrorToSyncErrorCode(resolved.code)
    };
  }
  const prepared = prepareMarkdownForOrchestratedPush(source, {
    mappedRemotePath: resolved.remotePath,
    locale: resolved.locale || host.settings.locale
  });
  if (!prepared.ok) {
    return {
      localPath: file.path,
      wikiPath: resolved.remotePath,
      action: "error",
      message: prepared.message,
      code: inferSyncErrorCodeFromMessage(prepared.message)
    };
  }
  const locale = resolved.locale || host.settings.locale || "en";
  const assetPrepared = await preparePushMarkdownWithVaultAssets({
    markdown: prepared.markdown,
    file,
    app: host.app,
    client,
    settings: host.settings,
    assets: host.assets,
    persist: () => host.persist(),
    siteId,
    locale,
    allowUpload: true
  });
  if (!assetPrepared.ok) {
    return {
      localPath: file.path,
      wikiPath: resolved.remotePath,
      action: "error",
      message: assetPrepared.message,
      code: inferSyncErrorCodeFromMessage(assetPrepared.message)
    };
  }
  const pushMarkdown = assetPrepared.markdown;
  const wikiPath = resolved.remotePath.replace(/^\//, "");
  let remote = null;
  try {
    const localMeta = classifyFrontmatter(prepared.markdown).wiki;
    const boundRecord = Object.values(host.records ?? {}).find(
      (record) => record.siteId === siteId && record.remotePageId && (localMeta.documentId && record.identity.documentId === localMeta.documentId || record.localPath.replace(/\\/g, "/") === file.path.replace(/\\/g, "/"))
    );
    if (boundRecord) {
      const boundPageId = boundRecord.remotePageId;
      remote = await client.getPage(siteId, boundPageId, { locale });
      if (remote.path.replace(/^\//, "").toLowerCase() !== wikiPath.toLowerCase()) {
        return {
          localPath: file.path,
          wikiPath: resolved.remotePath,
          action: "conflict",
          message: `This document is bound to Wiki.js page ${remote.path} (${boundPageId}), but its mapped path is ${wikiPath}. Wiki.js 3.6.0 path moves are not supported by the verified REST operation; migrate the page manually before syncing.`,
          code: "IDENTITY_COLLISION"
        };
      }
    } else {
      remote = await client.findPage(siteId, wikiPath, locale);
    }
    if (remote?.id) {
      remote = await client.getPage(siteId, remote.id, { locale, path: wikiPath });
    }
  } catch (error) {
    return {
      localPath: file.path,
      wikiPath: resolved.remotePath,
      action: "error",
      message: `Remote page lookup failed; refusing to create a page: ${error instanceof Error ? error.message : String(error)}`,
      code: inferSyncErrorCodeFromMessage(error instanceof Error ? error.message : String(error))
    };
  }
  const remoteExists = Boolean(remote?.id);
  if (remoteExists && typeof remote?.content !== "string") {
    return {
      localPath: file.path,
      wikiPath: resolved.remotePath,
      action: "error",
      message: "Remote page source was not readable; refusing to update it without a conflict baseline.",
      code: "BASE_SNAPSHOT_MISSING"
    };
  }
  const remoteContent = remote?.content ?? "";
  const remoteVersion = remoteContent ? classifyFrontmatter(remoteContent).wiki.versionCode : void 0;
  const result = await runSyncOrchestrator(
    {
      pathMapper: mapper,
      baseStore: host.v2BaseStore,
      identityIndex: buildLiveIdentityIndex(host.records ?? {}),
      hashContent: (t) => sha256Text(t)
    },
    {
      direction: "push",
      siteId,
      localPath: file.path,
      markdown: pushMarkdown,
      locale,
      remoteExists,
      remoteVersion: remoteVersion ?? null,
      remotePageId: remote?.id,
      remoteContent: remoteExists ? remoteContent : void 0,
      writeRemote: async (payload) => {
        const latestLocal = await host.app.vault.read(file);
        if (latestLocal !== source) throw new Error("Local note changed during Push; refusing to write a stale snapshot. Run sync again.");
        const page = await toPageWrite(payload);
        if (payload.pageId || remote?.id) {
          const id = payload.pageId || remote.id;
          const latestRemote = await client.getPage(siteId, id, { locale });
          if (latestRemote.content !== remoteContent) {
            throw new Error("Remote page changed after Push planning; refusing to overwrite the newer remote content. Run sync again.");
          }
          const updated = await client.updatePage(siteId, id, page);
          const verified2 = await client.getPage(siteId, updated.id, { locale, path: wikiPath });
          if (verified2.path?.replace(/^\//, "").toLowerCase() !== wikiPath.toLowerCase()) {
            throw new Error(`Wiki.js did not apply the requested path change (stored path: ${verified2.path || "unknown"}); sync was not reported as successful`);
          }
          if (verified2.content !== page.content) throw new Error("Wiki.js write verification found different page content; remote state may require manual reconciliation.");
          return { remotePageId: updated.id, remoteRevisionId: void 0 };
        }
        const duplicate = await client.findPage(siteId, wikiPath, locale);
        if (duplicate) throw new Error(`A page now exists at ${wikiPath}; refusing duplicate creation. Re-scan before syncing.`);
        const created = await client.createPage(siteId, page);
        const verified = await client.getPage(siteId, created.id, { locale, path: wikiPath });
        if (verified.path?.replace(/^\//, "").toLowerCase() !== wikiPath.toLowerCase()) {
          throw new Error(`Created page path verification failed (stored path: ${verified.path || "unknown"})`);
        }
        if (verified.content !== page.content) throw new Error("Created page content verification failed; remote state may require manual reconciliation.");
        return { remotePageId: created.id, remoteRevisionId: void 0 };
      }
    }
  );
  await host.persist();
  return orchestratorToSyncItem(file.path, resolved.remotePath, result);
}
async function pullOneViaOrchestrator(input) {
  const { host, mapper, siteId, remotePath, remoteContent, title, locale, pageId } = input;
  const resolved = mapper.resolveRemote(remotePath.startsWith("/") ? remotePath : `/${remotePath}`, siteId);
  if (isMappingError(resolved)) {
    const code = mapMappingErrorToSyncErrorCode(resolved.code);
    return {
      ok: false,
      message: `PathMapper: ${resolved.code} \u2014 ${resolved.message}`,
      result: {
        ok: false,
        direction: "pull",
        message: resolved.message,
        fullySucceeded: false,
        code
      }
    };
  }
  const localFile = host.app.vault.getAbstractFileByPath(resolved.localPath);
  const boundPullRecord = pageId ? Object.values(host.records ?? {}).find(
    (record) => record.siteId === siteId && record.remotePageId === pageId
  ) : void 0;
  if (boundPullRecord && boundPullRecord.localPath.replace(/\\/g, "/") !== resolved.localPath.replace(/\\/g, "/")) {
    return {
      ok: false,
      localPath: resolved.localPath,
      message: `Remote page ${pageId} is already bound to local file ${boundPullRecord.localPath}; refusing to create a duplicate at ${resolved.localPath}. Resolve the path move first.`,
      result: {
        ok: false,
        direction: "pull",
        message: "remote page identity is already bound to a different local path",
        fullySucceeded: false,
        code: "IDENTITY_COLLISION"
      }
    };
  }
  let existing;
  if (localFile instanceof import_obsidian5.TFile) {
    existing = await host.app.vault.read(localFile);
    const remoteMeta = decodeMetadataBlock(stripMetadataDisplay(remoteContent).content);
    if (existing && (remoteMeta.status === "duplicated" || remoteMeta.status === "invalid" || remoteMeta.status === "unsupported")) {
      const metaCode = remoteMeta.status === "duplicated" ? "METADATA_BLOCK_DUPLICATED" : remoteMeta.status === "unsupported" ? "METADATA_SCHEMA_UNSUPPORTED" : "METADATA_PARSE_ERROR";
      return {
        ok: false,
        localPath: resolved.localPath,
        message: `\u8FDC\u7AEF\u5143\u6570\u636E\u5757\u72B6\u6001=${remoteMeta.status}\uFF0C\u5DF2\u963B\u6B62\u8986\u76D6\u672C\u5730\u5C5E\u6027`,
        result: {
          ok: false,
          direction: "pull",
          message: `metadata block ${remoteMeta.status}`,
          fullySucceeded: false,
          code: metaCode
        }
      };
    }
  }
  const classified = classifyFrontmatter(remoteContent);
  const result = await runSyncOrchestrator(
    {
      pathMapper: mapper,
      baseStore: host.v2BaseStore,
      identityIndex: buildLiveIdentityIndex(host.records ?? {}),
      hashContent: (t) => sha256Text(t)
    },
    {
      direction: "pull",
      siteId,
      remotePath: resolved.remotePath,
      remoteContent,
      title,
      locale: locale || resolved.locale,
      pageId,
      remoteWiki: {
        documentId: classified.wiki.documentId,
        versionCode: classified.wiki.versionCode,
        locale: classified.wiki.locale || locale || resolved.locale,
        publishState: classified.wiki.publishState
      },
      existingLocalMarkdown: existing,
      localFileExists: Boolean(existing),
      writeLocal: async (payload) => {
        const abstract = host.app.vault.getAbstractFileByPath(payload.localPath);
        if (abstract instanceof import_obsidian5.TFile) {
          const current = await host.app.vault.read(abstract);
          if (current !== existing) throw new Error("Local note changed after Pull planning; refusing to overwrite it. Run preview again.");
          await host.app.vault.modify(abstract, payload.markdown);
          return;
        }
        if (existing !== void 0 || abstract) throw new Error("Pull target changed after planning; refusing to overwrite it.");
        const folder = payload.localPath.split("/").slice(0, -1).join("/");
        if (folder && !host.app.vault.getAbstractFileByPath(folder)) {
          await host.app.vault.createFolder(folder);
        }
        await host.app.vault.create(payload.localPath, payload.markdown);
      }
    }
  );
  await host.persist();
  return {
    ok: result.fullySucceeded,
    localPath: resolved.localPath,
    message: result.message,
    result
  };
}
function buildLiveIdentityIndex(records) {
  var _a2;
  const byLocalPath = {};
  const byRemotePath = {};
  for (const [localPath, record] of Object.entries(records)) {
    const binding = {
      siteId: record.siteId || "",
      documentId: record.identity.documentId,
      locale: record.identity.locale,
      pageKey: record.identity.pageKey,
      localPath: record.localPath || localPath,
      remotePath: record.remotePath,
      remotePageId: record.remotePageId,
      versionCode: record.identity.version
    };
    byLocalPath[localPath.replace(/\\/g, "/")] = binding;
    if (binding.remotePath) (byRemotePath[_a2 = binding.remotePath] ?? (byRemotePath[_a2] = [])).push(binding);
  }
  return { identityIndex: buildIdentityIndex(records), byLocalPath, byRemotePath };
}
function orchestratorToSyncItem(localPath, wikiPath, result) {
  const code = result.code;
  if (result.fullySucceeded) {
    return { localPath, wikiPath, action: "updated", message: result.message };
  }
  if (result.conflict && !result.conflict.canAutoApply) {
    return {
      localPath,
      wikiPath,
      action: "conflict",
      message: result.message,
      code: code ?? "CONFLICT_REQUIRES_RESOLUTION"
    };
  }
  return {
    localPath,
    wikiPath,
    action: "error",
    message: result.message,
    code: code ?? inferSyncErrorCodeFromMessage(result.message)
  };
}
function listMappedMarkdownFiles(app, mapper, siteId) {
  return app.vault.getMarkdownFiles().filter((f) => !isMappingError(mapper.resolveLocal(f.path, siteId)));
}
var import_obsidian5;
var init_live_v2_sync = __esm({
  "src/sync/live-v2-sync.ts"() {
    "use strict";
    import_obsidian5 = require("obsidian");
    init_marked_esm();
    init_path_mapper();
    init_mapping_migration();
    init_config();
    init_vault();
    init_frontmatter_parser();
    init_metadata_codec();
    init_metadata_display();
    init_identity_index();
    init_mapping_v2();
    init_paths();
    init_sync_orchestrator();
    init_core_bridge();
    init_live_v2_prepare();
    init_live_v2_assets();
    init_error_codes();
    init_live_v2_assets();
  }
});

// src/plugin/migration-commands.ts
var migration_commands_exports = {};
__export(migration_commands_exports, {
  openFrontmatterMigration: () => openFrontmatterMigration,
  rollbackMappingConfig: () => rollbackMappingConfig
});
async function openFrontmatterMigration(plugin) {
  const loaded = await loadLivePathMapper(plugin.app, plugin.settings);
  const mapper = "error" in loaded ? void 0 : loaded.mapper;
  if ("error" in loaded) {
    new import_obsidian6.Notice(`\u6620\u5C04\u52A0\u8F7D\u8B66\u544A\uFF1A${loaded.error}\uFF08\u4ECD\u53EF\u9884\u89C8\u65E0\u6620\u5C04\u8DEF\u5F84\u7684\u65E7\u5B57\u6BB5\uFF09`);
  }
  new FrontmatterMigrationModal({
    app: plugin.app,
    pathMapper: mapper,
    siteId: plugin.settings.siteId
  }).open();
}
async function rollbackMappingConfig(plugin) {
  const store = new MappingConfigStore(
    {
      exists: async (path) => Boolean(plugin.app.vault.getAbstractFileByPath(path)),
      read: async (path) => {
        const f = plugin.app.vault.getAbstractFileByPath(path);
        if (!(f instanceof import_obsidian6.TFile)) throw new Error(`missing ${path}`);
        return plugin.app.vault.read(f);
      },
      write: async (path, text) => {
        const f = plugin.app.vault.getAbstractFileByPath(path);
        if (f instanceof import_obsidian6.TFile) {
          await plugin.app.vault.modify(f, text);
          return;
        }
        const folder = path.split("/").slice(0, -1).join("/");
        if (folder && !plugin.app.vault.getAbstractFileByPath(folder)) {
          await plugin.app.vault.createFolder(folder);
        }
        await plugin.app.vault.create(path, text);
      }
    },
    {
      siteName: plugin.settings.siteId,
      baseUrl: plugin.settings.baseUrl,
      defaultSiteId: plugin.settings.siteId
    }
  );
  await store.load();
  const result = await store.rollback();
  if (!result.ok) {
    new import_obsidian6.Notice(`\u56DE\u6EDA\u5931\u8D25\uFF1A${result.error}`);
    return;
  }
  new import_obsidian6.Notice("\u5DF2\u4ECE\u8FC1\u79FB\u5FEB\u7167\u56DE\u6EDA .wiki-sync/config.yaml");
}
var import_obsidian6;
var init_migration_commands = __esm({
  "src/plugin/migration-commands.ts"() {
    "use strict";
    import_obsidian6 = require("obsidian");
    init_frontmatter_migration_modal();
    init_live_v2_sync();
    init_mapping_config_store();
  }
});

// src/api/page-catalog.ts
var page_catalog_exports = {};
__export(page_catalog_exports, {
  PageCatalogApi: () => PageCatalogApi,
  canInferRemoteDeletion: () => canInferRemoteDeletion
});
function canInferRemoteDeletion(scan) {
  return scan.complete && !scan.truncated && scan.issues.every((item) => item.issue === "search-fallback");
}
function markIncomplete(scan, issue, message, path) {
  scan.complete = false;
  if (issue === "limit-reached") scan.truncated = true;
  scan.issues.push({ issue, path, message });
}
function normalizeWikiPath2(path) {
  return path.replace(/\\/g, "/").replace(/^\/+/, "").replace(/\/+$/, "");
}
function isFolderItem(item) {
  const type = item.type?.toLowerCase();
  return type === "folder" || type === "directory" || !item.id && Boolean(item.folderPath && !item.fileName);
}
function folderPathOf(item, parentPath2) {
  if (item.folderPath && item.fileName && item.type !== "page") {
    return normalizeWikiPath2([item.folderPath, item.fileName].filter(Boolean).join("/"));
  }
  if (item.folderPath && item.type !== "page" && !item.fileName) return normalizeWikiPath2(item.folderPath);
  const anyItem = item;
  if (typeof anyItem.path === "string" && anyItem.path) return normalizeWikiPath2(anyItem.path);
  if (typeof anyItem.name === "string" && anyItem.name) {
    return normalizeWikiPath2([parentPath2, anyItem.name].filter(Boolean).join("/"));
  }
  return "";
}
function pagePathOf(item, parentPath2) {
  const composed = [item.folderPath, item.fileName].filter(Boolean).join("/");
  if (composed) return normalizeWikiPath2(composed);
  const anyItem = item;
  if (typeof anyItem.path === "string" && anyItem.path) return normalizeWikiPath2(anyItem.path);
  if (item.fileName) return normalizeWikiPath2([parentPath2, item.fileName].filter(Boolean).join("/"));
  return "";
}
function isSafeChildPath(root, child) {
  if (!child || child === "." || child === ".." || child.split("/").includes("..")) return false;
  return isUnderRoot(root, child) && child !== root;
}
function isUnderRoot(root, path) {
  const normalized = normalizeWikiPath2(path);
  if (!root) return Boolean(normalized);
  return normalized === root || normalized.startsWith(`${root}/`);
}
var DEFAULT_TREE_LIMIT, DEFAULT_MAX_DIRECTORIES, DEFAULT_SEARCH_LIMIT, PageCatalogApi;
var init_page_catalog = __esm({
  "src/api/page-catalog.ts"() {
    "use strict";
    init_http_client();
    DEFAULT_TREE_LIMIT = 1e3;
    DEFAULT_MAX_DIRECTORIES = 500;
    DEFAULT_SEARCH_LIMIT = 1e3;
    PageCatalogApi = class {
      constructor(http) {
        this.http = http;
      }
      async scan(siteId, locale, rootPath = "", options2 = {}) {
        const treeLimit = options2.treeLimit ?? DEFAULT_TREE_LIMIT;
        const maxDirectories = options2.maxDirectories ?? DEFAULT_MAX_DIRECTORIES;
        const searchLimit = options2.searchLimit ?? DEFAULT_SEARCH_LIMIT;
        const root = normalizeWikiPath2(rootPath);
        const scan = {
          siteId,
          locale,
          rootPath: root,
          entries: [],
          complete: true,
          issues: [],
          truncated: false
        };
        const seen = /* @__PURE__ */ new Set();
        const queue = [root];
        const visited = /* @__PURE__ */ new Set();
        let usedSearch = false;
        while (queue.length > 0) {
          if (options2.signal?.aborted) {
            markIncomplete(scan, "request-failed", "\u626B\u63CF\u5DF2\u53D6\u6D88");
            break;
          }
          if (visited.size >= maxDirectories) {
            markIncomplete(scan, "limit-reached", `\u5DF2\u8FBE\u5230\u76EE\u5F55\u904D\u5386\u4E0A\u9650 ${maxDirectories}`);
            break;
          }
          const parentPath2 = queue.shift();
          if (visited.has(parentPath2)) continue;
          visited.add(parentPath2);
          const tree = await this.readTree(siteId, locale, parentPath2, treeLimit, scan);
          if (!tree) continue;
          if (tree.items.length >= treeLimit) {
            markIncomplete(scan, "limit-reached", `\u76EE\u5F55 ${parentPath2 || "/"} \u7684 Tree \u7ED3\u679C\u8FBE\u5230 limit=${treeLimit}\uFF0C\u53EF\u80FD\u4E0D\u5B8C\u6574`, parentPath2);
          }
          let folderCount = 0;
          for (const item of tree.items) {
            if (item.type === "folder" || isFolderItem(item)) {
              folderCount += 1;
              const child = folderPathOf(item, parentPath2);
              if (child && isSafeChildPath(root, child)) queue.push(child);
              continue;
            }
            if (item.type && item.type !== "page") continue;
            const path = pagePathOf(item, parentPath2);
            if (!path || !item.id) continue;
            if (!isUnderRoot(root, path)) continue;
            const key = `${locale}:${item.id}:${path}`;
            if (seen.has(key)) continue;
            seen.add(key);
            scan.entries.push({
              pageId: item.id,
              path,
              locale,
              title: "title" in item && typeof item.title === "string" ? item.title : void 0,
              folderPath: item.folderPath,
              fileName: item.fileName
            });
          }
          if (folderCount === 0 && tree.items.some((item) => item.type === "page" || !item.type)) {
            if (!usedSearch) {
              usedSearch = true;
              const found = await this.searchUnder(siteId, locale, root, searchLimit, scan);
              for (const entry of found) {
                const key = `${entry.locale}:${entry.pageId}:${entry.path}`;
                if (seen.has(key)) continue;
                seen.add(key);
                scan.entries.push(entry);
              }
            }
          }
        }
        scan.entries.sort((a, b) => a.path.localeCompare(b.path) || a.pageId.localeCompare(b.pageId));
        return scan;
      }
      async readTree(siteId, locale, parentPath2, limit, scan) {
        const query = new URLSearchParams({
          locale,
          depth: "1",
          limit: String(limit)
        });
        if (parentPath2) query.set("parentPath", parentPath2);
        try {
          const items = await this.http.request("GET", `/_api/sites/${siteId}/tree?${query.toString()}`);
          if (!Array.isArray(items)) {
            markIncomplete(scan, "unparseable", `\u76EE\u5F55 ${parentPath2 || "/"} \u7684 Tree \u54CD\u5E94\u65E0\u6CD5\u89E3\u6790`, parentPath2);
            return null;
          }
          return { items };
        } catch (error) {
          if (error instanceof WikiHttpError && (error.status === 401 || error.status === 403)) {
            markIncomplete(scan, "permission-denied", `\u6CA1\u6709\u6743\u9650\u8BFB\u53D6\u76EE\u5F55 ${parentPath2 || "/"}`, parentPath2);
            return null;
          }
          if (error instanceof WikiHttpError && error.status === 404) {
            markIncomplete(scan, "not-found", `\u76EE\u5F55 ${parentPath2 || "/"} \u4E0D\u5B58\u5728`, parentPath2);
            return null;
          }
          markIncomplete(scan, "request-failed", error instanceof Error ? error.message : String(error), parentPath2);
          return null;
        }
      }
      async searchUnder(siteId, locale, rootPath, limit, scan) {
        const query = new URLSearchParams({
          path: rootPath || "/",
          locales: locale,
          limit: String(limit),
          orderBy: "path",
          orderByDirection: "asc"
        });
        try {
          const data = await this.http.request("GET", `/_api/sites/${siteId}/pages/search?${query.toString()}`);
          const results = Array.isArray(data?.results) ? data.results : [];
          if (results.length >= limit) {
            markIncomplete(scan, "limit-reached", `Search \u7ED3\u679C\u8FBE\u5230 limit=${limit}\uFF0C\u53EF\u80FD\u4E0D\u5B8C\u6574`, rootPath);
          }
          scan.issues.push({ issue: "search-fallback", path: rootPath, message: "Tree \u672A\u63D0\u4F9B\u6587\u4EF6\u5939\u8282\u70B9\uFF0C\u5DF2\u4F7F\u7528 Search \u6309\u8DEF\u5F84\u524D\u7F00\u8865\u9F50" });
          const entries = [];
          for (const item of results) {
            if (!item.id || !item.path || item.locale !== locale || !isUnderRoot(rootPath, item.path)) continue;
            entries.push({
              pageId: item.id,
              path: item.path,
              locale: item.locale ?? locale,
              title: "title" in item && typeof item.title === "string" ? item.title : void 0
            });
          }
          return entries;
        } catch (error) {
          if (error instanceof WikiHttpError && (error.status === 401 || error.status === 403)) {
            markIncomplete(scan, "permission-denied", "\u6CA1\u6709\u6743\u9650\u6267\u884C\u9875\u9762\u641C\u7D22", rootPath);
          } else {
            markIncomplete(scan, "request-failed", error instanceof Error ? error.message : String(error), rootPath);
          }
          return [];
        }
      }
    };
  }
});

// src/main.ts
var main_exports = {};
__export(main_exports, {
  default: () => WikiSyncPlugin
});
module.exports = __toCommonJS(main_exports);
var import_obsidian25 = require("obsidian");
init_wiki_client();

// src/settings.ts
var import_obsidian7 = require("obsidian");
init_wiki_client();

// src/ui/mapping-settings/mapping-editor-model.ts
init_mapping_validator();
init_mapping_config_v2();
init_mapping_migration();
init_config();
function emptyMappingConfigV2() {
  return { schemaVersion: 2, sites: [] };
}
function cloneMappingConfigV2(config) {
  return JSON.parse(JSON.stringify(config));
}
function loadMappingEditorFromYaml(yamlText, defaults) {
  return ensureMappingConfigV2FromYaml(yamlText, {
    ...defaults,
    parseV1: parseMappingConfig
  });
}
function validateDraft(config) {
  try {
    parseMappingConfigV2(config);
    return { ok: true, issues: [] };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const validated = validateSites(config.sites);
    const issues = validated.issues.map((i) => i.message);
    if (!issues.includes(message)) issues.unshift(message);
    return { ok: false, issues: issues.length ? issues : [message] };
  }
}
function serializeDraft(config) {
  const check = validateDraft(config);
  if (!check.ok) return { ok: false, issues: check.issues };
  return { ok: true, yaml: serializeMappingConfigV2(config) };
}
function addSite(config, site) {
  const next = cloneMappingConfigV2(config);
  next.sites.push({
    siteId: site.siteId.trim(),
    name: site.name.trim(),
    baseUrl: site.baseUrl.trim().replace(/\/+$/, ""),
    ...site.locale?.trim() ? { locale: site.locale.trim() } : {},
    mappings: site.mappings ? [...site.mappings] : []
  });
  return next;
}
function updateSite(config, siteId, patch) {
  const next = cloneMappingConfigV2(config);
  const site = next.sites.find((s) => s.siteId === siteId);
  if (!site) return next;
  if (patch.siteId && patch.siteId !== site.siteId) {
    const newId = patch.siteId.trim();
    site.siteId = newId;
    for (const m of site.mappings) m.siteId = newId;
  }
  if (patch.name != null) site.name = patch.name.trim();
  if (patch.baseUrl != null) site.baseUrl = patch.baseUrl.trim().replace(/\/+$/, "");
  if (patch.locale !== void 0) {
    const locale = patch.locale?.trim();
    if (locale) site.locale = locale;
    else delete site.locale;
  }
  return next;
}
function removeSite(config, siteId) {
  const next = cloneMappingConfigV2(config);
  next.sites = next.sites.filter((s) => s.siteId !== siteId);
  return next;
}
function addMapping(config, siteId, mapping) {
  const next = cloneMappingConfigV2(config);
  const site = next.sites.find((s) => s.siteId === siteId);
  if (!site) return next;
  site.mappings.push({
    mappingId: mapping.mappingId.trim(),
    siteId,
    localRoot: mapping.localRoot.trim(),
    remoteRoot: mapping.remoteRoot.trim(),
    ...mapping.locale?.trim() ? { locale: mapping.locale.trim() } : {},
    enabled: mapping.enabled ?? true
  });
  return next;
}
function updateMapping(config, siteId, mappingId, patch) {
  const next = cloneMappingConfigV2(config);
  const site = next.sites.find((s) => s.siteId === siteId);
  if (!site) return next;
  const mapping = site.mappings.find((m) => m.mappingId === mappingId);
  if (!mapping) return next;
  if (patch.mappingId != null) mapping.mappingId = patch.mappingId.trim();
  if (patch.localRoot != null) mapping.localRoot = patch.localRoot.trim();
  if (patch.remoteRoot != null) mapping.remoteRoot = patch.remoteRoot.trim();
  if (patch.locale !== void 0) {
    const locale = patch.locale?.trim();
    if (locale) mapping.locale = locale;
    else delete mapping.locale;
  }
  if (patch.enabled != null) mapping.enabled = patch.enabled;
  mapping.siteId = site.siteId;
  return next;
}
function removeMapping(config, siteId, mappingId) {
  const next = cloneMappingConfigV2(config);
  const site = next.sites.find((s) => s.siteId === siteId);
  if (!site) return next;
  site.mappings = site.mappings.filter((m) => m.mappingId !== mappingId);
  return next;
}
function setMappingEnabled(config, siteId, mappingId, enabled) {
  return updateMapping(config, siteId, mappingId, { enabled });
}

// src/ui/mapping-settings/mapping-settings-panel.ts
var import_obsidian2 = require("obsidian");
init_vault();
init_mapping_config_store();
function renderMappingSettingsPanel(container, host) {
  const root = container.createDiv({ cls: "wiki-sync-mapping-settings" });
  root.createEl("h3", { text: "\u6620\u5C04\u914D\u7F6E\uFF08schema v2\uFF09" });
  root.createEl("p", {
    cls: "wiki-sync-muted",
    text: "\u7BA1\u7406\u591A\u7AD9\u70B9\u4E0E\u591A\u76EE\u5F55\u6620\u5C04\u3002\u4FDD\u5B58\u524D\u4F1A\u6821\u9A8C\u91CD\u53E0\u3001\u78B0\u649E\u4E0E\u975E\u6CD5\u8DEF\u5F84\uFF1B\u975E\u6CD5\u914D\u7F6E\u4E0D\u4F1A\u8986\u76D6\u78C1\u76D8\u4E0A\u7684\u6709\u6548\u6587\u4EF6\u3002"
  });
  const statusEl = root.createEl("p", { cls: "wiki-sync-muted", text: "\u52A0\u8F7D\u4E2D\u2026" });
  const listEl = root.createDiv({ cls: "wiki-sync-mapping-list" });
  const issuesEl = root.createDiv({ cls: "wiki-sync-error" });
  let draft = emptyMappingConfigV2();
  let configPath = MAPPING_CONFIG_PATHS[0];
  let dirty = false;
  const refreshIssues = () => {
    const check = validateDraft(draft);
    issuesEl.empty();
    if (!check.ok) {
      for (const issue of check.issues) {
        issuesEl.createEl("div", { text: issue });
      }
    }
  };
  const renderList = () => {
    listEl.empty();
    if (!draft.sites.length) {
      listEl.createEl("p", { cls: "wiki-sync-muted", text: "\u5C1A\u65E0\u7AD9\u70B9\u3002\u8BF7\u6DFB\u52A0\u7AD9\u70B9\u540E\u518D\u914D\u7F6E\u6620\u5C04\u3002" });
    }
    for (const site of draft.sites) {
      const siteCard = listEl.createDiv({ cls: "wiki-sync-mapping-site" });
      siteCard.createEl("h4", { text: `${site.name} (${site.siteId})` });
      new import_obsidian2.Setting(siteCard).setName("\u7AD9\u70B9\u540D\u79F0").addText(
        (text) => text.setValue(site.name).onChange((value) => {
          draft = updateSite(draft, site.siteId, { name: value });
          dirty = true;
          refreshIssues();
        })
      );
      new import_obsidian2.Setting(siteCard).setName("Base URL").addText(
        (text) => text.setValue(site.baseUrl).onChange((value) => {
          draft = updateSite(draft, site.siteId, { baseUrl: value });
          dirty = true;
          refreshIssues();
        })
      );
      new import_obsidian2.Setting(siteCard).setName("\u9ED8\u8BA4 Locale").addText(
        (text) => text.setValue(site.locale ?? "").onChange((value) => {
          draft = updateSite(draft, site.siteId, { locale: value });
          dirty = true;
          refreshIssues();
        })
      );
      for (const mapping of site.mappings) {
        const mapCard = siteCard.createDiv({ cls: "wiki-sync-mapping-row" });
        mapCard.createEl("div", {
          cls: "wiki-sync-muted",
          text: `\u6620\u5C04 ${mapping.mappingId}${mapping.enabled ? "" : "\uFF08\u5DF2\u7981\u7528\uFF09"}`
        });
        new import_obsidian2.Setting(mapCard).setName("mappingId").addText(
          (text) => text.setValue(mapping.mappingId).onChange((value) => {
            draft = updateMapping(draft, site.siteId, mapping.mappingId, { mappingId: value });
            dirty = true;
            refreshIssues();
            renderList();
          })
        );
        new import_obsidian2.Setting(mapCard).setName("\u672C\u5730\u6839\u76EE\u5F55").addText(
          (text) => text.setValue(mapping.localRoot).onChange((value) => {
            draft = updateMapping(draft, site.siteId, mapping.mappingId, { localRoot: value });
            dirty = true;
            refreshIssues();
          })
        );
        new import_obsidian2.Setting(mapCard).setName("\u8FDC\u7AEF\u6839\u8DEF\u5F84").addText(
          (text) => text.setValue(mapping.remoteRoot).onChange((value) => {
            draft = updateMapping(draft, site.siteId, mapping.mappingId, { remoteRoot: value });
            dirty = true;
            refreshIssues();
          })
        );
        new import_obsidian2.Setting(mapCard).setName("Locale \u8986\u76D6").addText(
          (text) => text.setValue(mapping.locale ?? "").onChange((value) => {
            draft = updateMapping(draft, site.siteId, mapping.mappingId, { locale: value });
            dirty = true;
            refreshIssues();
          })
        );
        new import_obsidian2.Setting(mapCard).setName("\u542F\u7528").addToggle(
          (toggle) => toggle.setValue(mapping.enabled).onChange((value) => {
            draft = setMappingEnabled(draft, site.siteId, mapping.mappingId, value);
            dirty = true;
            refreshIssues();
            renderList();
          })
        );
        new import_obsidian2.Setting(mapCard).addButton(
          (btn) => btn.setButtonText("\u5220\u9664\u6620\u5C04").setWarning().onClick(() => {
            draft = removeMapping(draft, site.siteId, mapping.mappingId);
            dirty = true;
            refreshIssues();
            renderList();
          })
        );
      }
      new import_obsidian2.Setting(siteCard).setName("\u6DFB\u52A0\u6620\u5C04").addButton(
        (btn) => btn.setButtonText("\u65B0\u589E\u6620\u5C04").onClick(() => {
          const id = `map-${site.mappings.length + 1}`;
          draft = addMapping(draft, site.siteId, {
            mappingId: id,
            localRoot: "notes",
            remoteRoot: "/notes",
            locale: site.locale,
            enabled: true
          });
          dirty = true;
          refreshIssues();
          renderList();
        })
      );
      new import_obsidian2.Setting(siteCard).addButton(
        (btn) => btn.setButtonText("\u5220\u9664\u7AD9\u70B9").setWarning().onClick(() => {
          draft = removeSite(draft, site.siteId);
          dirty = true;
          refreshIssues();
          renderList();
        })
      );
    }
  };
  const load = async () => {
    try {
      let text = "";
      let found = false;
      for (const path of MAPPING_CONFIG_PATHS) {
        const file = host.app.vault.getAbstractFileByPath(path);
        if (file instanceof import_obsidian2.TFile) {
          text = await host.app.vault.read(file);
          configPath = path;
          found = true;
          break;
        }
      }
      if (!found || !text.trim()) {
        draft = emptyMappingConfigV2();
        if (host.settings.siteId || host.settings.baseUrl) {
          draft = addSite(draft, {
            siteId: host.settings.siteId || "default-site",
            name: host.settings.siteId || "default-site",
            baseUrl: host.settings.baseUrl || "https://example.invalid",
            locale: host.settings.locale || void 0,
            mappings: []
          });
        }
        statusEl.setText(found ? `\u5DF2\u6253\u5F00\u7A7A\u914D\u7F6E\uFF1A${configPath}` : `\u672A\u627E\u5230\u914D\u7F6E\uFF0C\u5C06\u4FDD\u5B58\u5230 ${configPath}`);
      } else {
        const loaded = loadMappingEditorFromYaml(text, {
          siteName: host.settings.siteId || void 0,
          baseUrl: host.settings.baseUrl || void 0,
          defaultSiteId: host.settings.siteId || void 0
        });
        if (!loaded.ok || !loaded.config) {
          statusEl.setText(`\u52A0\u8F7D\u5931\u8D25\uFF1A${loaded.message ?? "unknown"}\uFF08\u672A\u8986\u76D6\u8349\u7A3F\uFF09`);
          draft = emptyMappingConfigV2();
        } else {
          draft = loaded.config;
          statusEl.setText(
            loaded.alreadyV2 ? `\u5DF2\u52A0\u8F7D v2\uFF1A${configPath}` : `\u5DF2\u4ECE v1 \u8FC1\u79FB\u9884\u89C8\uFF08\u672A\u5199\u76D8\uFF09\uFF1A${configPath}`
          );
        }
      }
      dirty = false;
      refreshIssues();
      renderList();
    } catch (error) {
      statusEl.setText(error instanceof Error ? error.message : String(error));
    }
  };
  new import_obsidian2.Setting(root).setName("\u7AD9\u70B9").setDesc("\u65B0\u589E\u7AD9\u70B9\u540E\u53EF\u4E3A\u8BE5\u7AD9\u70B9\u6DFB\u52A0\u591A\u6761\u672C\u5730\u2192\u8FDC\u7AEF\u6620\u5C04\u3002").addButton(
    (btn) => btn.setButtonText("\u6DFB\u52A0\u7AD9\u70B9").onClick(() => {
      const id = `site-${draft.sites.length + 1}`;
      draft = addSite(draft, {
        siteId: id,
        name: id,
        baseUrl: host.settings.baseUrl || "https://example.invalid",
        locale: host.settings.locale || void 0,
        mappings: []
      });
      dirty = true;
      refreshIssues();
      renderList();
    })
  );
  new import_obsidian2.Setting(root).setName("\u4FDD\u5B58\u6620\u5C04\u914D\u7F6E").setDesc("\u4EC5\u5728\u6821\u9A8C\u901A\u8FC7\u65F6\u5199\u5165 .wiki-sync/config.yaml\uFF08schemaVersion: 2\uFF09\u3002").addButton(
    (btn) => btn.setButtonText("\u4FDD\u5B58").setCta().onClick(async () => {
      const serialized = serializeDraft(draft);
      if (!serialized.ok) {
        new import_obsidian2.Notice(`\u65E0\u6CD5\u4FDD\u5B58\uFF1A${serialized.issues.join("; ")}`);
        refreshIssues();
        return;
      }
      try {
        const store = new MappingConfigStore(
          {
            exists: async (path) => Boolean(host.app.vault.getAbstractFileByPath(path)),
            read: async (path) => {
              const f = host.app.vault.getAbstractFileByPath(path);
              if (!(f instanceof import_obsidian2.TFile)) throw new Error(`missing ${path}`);
              return host.app.vault.read(f);
            },
            write: async (path, text) => {
              const f = host.app.vault.getAbstractFileByPath(path);
              if (f instanceof import_obsidian2.TFile) {
                await host.app.vault.modify(f, text);
                return;
              }
              const folder = path.split("/").slice(0, -1).join("/");
              if (folder && !host.app.vault.getAbstractFileByPath(folder)) {
                await host.app.vault.createFolder(folder);
              }
              await host.app.vault.create(path, text);
            }
          },
          {
            siteName: host.settings.siteId,
            baseUrl: host.settings.baseUrl,
            defaultSiteId: host.settings.siteId
          }
        );
        await store.load();
        const saved = await store.save(draft);
        if (!saved.ok) {
          new import_obsidian2.Notice(`\u65E0\u6CD5\u4FDD\u5B58\uFF1A${saved.error}`);
          refreshIssues();
          return;
        }
        dirty = false;
        statusEl.setText(`\u5DF2\u4FDD\u5B58\uFF1A${configPath}`);
        new import_obsidian2.Notice(`\u6620\u5C04\u914D\u7F6E\u5DF2\u4FDD\u5B58\u5230 ${configPath}`);
      } catch (error) {
        new import_obsidian2.Notice(error instanceof Error ? error.message : String(error));
      }
    })
  ).addButton(
    (btn) => btn.setButtonText("\u91CD\u65B0\u52A0\u8F7D").onClick(() => {
      if (dirty && !confirm("\u6709\u672A\u4FDD\u5B58\u66F4\u6539\uFF0C\u786E\u5B9A\u91CD\u65B0\u52A0\u8F7D\uFF1F")) return;
      void load();
    })
  );
  void load();
}

// src/ui/mapping-settings/quick-setup-modal.ts
var import_obsidian3 = require("obsidian");
init_wiki_client();
init_mapping_config_store();
var QuickSetupModal = class extends import_obsidian3.Modal {
  constructor(host) {
    super(host.app);
    this.host = host;
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl("h2", { text: "\u5FEB\u901F\u8BBE\u7F6E" });
    contentEl.createEl("p", { text: "\u8FDE\u63A5 Wiki.js \u540E\u786E\u8BA4\u540C\u6B65\u8303\u56F4\uFF0C\u5C31\u53EF\u4EE5\u56DE\u5230\u5199\u4F5C\u3002" });
    const stepOne = contentEl.createDiv({ cls: "wiki-sync-setup-step" });
    stepOne.createEl("h3", { text: "1. \u8FDE\u63A5 Wiki.js" });
    const base = stepOne.createEl("input", { type: "url", attr: { "aria-label": "Wiki.js \u5730\u5740" } });
    base.value = this.host.settings.baseUrl;
    base.placeholder = "https://wiki.example.com";
    base.addClass("wiki-sync-quick-input");
    const token = stepOne.createEl("input", { type: "password", attr: { "aria-label": "\u4E2A\u4EBA\u8BBF\u95EE\u4EE4\u724C" } });
    token.value = this.host.settings.apiToken;
    token.placeholder = "\u4E2A\u4EBA\u8BBF\u95EE\u4EE4\u724C";
    token.autocomplete = "off";
    token.addClass("wiki-sync-quick-input");
    const connect = stepOne.createEl("button", { text: "\u8FDE\u63A5\u5E76\u7EE7\u7EED" });
    const status = stepOne.createEl("p", { cls: "wiki-sync-muted" });
    const stepTwo = contentEl.createDiv({ cls: "wiki-sync-setup-step" });
    stepTwo.addClass("wiki-sync-hidden");
    stepTwo.createEl("h3", { text: "2. \u786E\u8BA4\u540C\u6B65\u8303\u56F4" });
    const siteSummary = stepTwo.createEl("p", { cls: "wiki-sync-setup-summary" });
    const rangeSummary = stepTwo.createEl("p", { cls: "wiki-sync-setup-summary" });
    const examples = stepTwo.createEl("ul", { cls: "wiki-sync-setup-examples" });
    const advanced = stepTwo.createEl("details", { cls: "wiki-sync-setup-advanced" });
    advanced.createEl("summary", { text: "\u4FEE\u6539\u540C\u6B65\u8303\u56F4\uFF08\u53EF\u9009\uFF09" });
    const siteSelect = advanced.createEl("select");
    siteSelect.addClass("wiki-sync-quick-input");
    const localRoot = advanced.createEl("input", { type: "text", attr: { "aria-label": "\u672C\u5730\u6587\u4EF6\u5939" } });
    localRoot.value = this.suggestLocalRoot();
    localRoot.placeholder = "\u672C\u5730\u6587\u4EF6\u5939\uFF0C\u4F8B\u5982 Notes";
    localRoot.addClass("wiki-sync-quick-input");
    const remoteRoot = advanced.createEl("input", { type: "text", attr: { "aria-label": "Wiki \u6839\u8DEF\u5F84" } });
    remoteRoot.value = "/notes";
    remoteRoot.placeholder = "Wiki \u6839\u8DEF\u5F84\uFF0C\u4F8B\u5982 /notes";
    remoteRoot.addClass("wiki-sync-quick-input");
    const save = stepTwo.createEl("button", { text: "\u5F00\u59CB\u4F7F\u7528" });
    save.addClass("mod-cta");
    let sites = [];
    let client;
    const updatePreview = () => {
      rangeSummary.setText(`${localRoot.value.trim() || "\uFF08\u672A\u9009\u62E9\u672C\u5730\u6587\u4EF6\u5939\uFF09"} \u2192 ${remoteRoot.value.trim() || "\uFF08\u672A\u586B\u5199 Wiki \u8DEF\u5F84\uFF09"}`);
      examples.empty();
      for (const file of this.host.app.vault.getMarkdownFiles().slice(0, 4)) {
        const relative = file.path.startsWith(`${localRoot.value.trim()}/`) ? file.path.slice(localRoot.value.trim().length + 1) : file.path;
        const page = relative.replace(/\\/g, "/").replace(/\.md$/i, "").replace(/\s+/g, "-").toLowerCase();
        examples.createEl("li", { text: `${file.path} \u2192 ${remoteRoot.value.trim().replace(/\/$/, "")}/${page}` });
      }
      if (!examples.children.length) examples.createEl("li", { text: "Vault \u4E2D\u8FD8\u6CA1\u6709 Markdown \u7B14\u8BB0\uFF1B\u4FDD\u5B58\u540E\u53EF\u7EE7\u7EED\u5199\u4F5C\u3002" });
    };
    localRoot.addEventListener("input", updatePreview);
    remoteRoot.addEventListener("input", updatePreview);
    connect.addEventListener("click", async () => {
      connect.disabled = true;
      status.setText("\u6B63\u5728\u68C0\u67E5\u8FDE\u63A5\u2026");
      try {
        const url = base.value.trim().replace(/\/+$/, "");
        const personalToken = token.value.trim();
        if (!url || !personalToken) throw new Error("\u8BF7\u586B\u5199 Wiki.js \u5730\u5740\u548C\u4E2A\u4EBA\u8BBF\u95EE\u4EE4\u724C");
        client = new WikiJsClient(url, personalToken);
        sites = await client.listSites();
        if (!sites.length) throw new Error("\u4EE4\u724C\u6CA1\u6709\u53EF\u7528\u7AD9\u70B9\u6743\u9650");
        siteSelect.empty();
        for (const site of sites) siteSelect.createEl("option", { text: site.title || site.hostname || site.id, value: site.id });
        const selected = sites.find((site) => site.id === this.host.settings.siteId) || sites[0];
        siteSelect.value = selected.id;
        this.host.settings.baseUrl = url;
        await this.host.setApiToken(personalToken);
        siteSummary.setText(`${selected.title || selected.hostname || selected.id} \xB7 ${selected.locales?.primary || selected.locales?.active?.[0] || "\u7AD9\u70B9\u9ED8\u8BA4\u8BED\u8A00"}`);
        stepTwo.removeClass("wiki-sync-hidden");
        updatePreview();
        status.setText("\u8FDE\u63A5\u6210\u529F\u3002\u8BF7\u786E\u8BA4\u8FD9\u4E9B\u7B14\u8BB0\u5C06\u53D1\u5E03\u5230 Wiki \u7684\u4F4D\u7F6E\u3002");
      } catch (error) {
        status.setText(error instanceof Error ? error.message : String(error));
      } finally {
        connect.disabled = false;
      }
    });
    save.addEventListener("click", async () => {
      const site = sites.find((candidate) => candidate.id === siteSelect.value);
      if (!site || !client) return;
      const locale = site.locales?.primary || site.locales?.active?.[0] || "";
      const config = {
        schemaVersion: 2,
        sites: [{
          siteId: site.id,
          name: site.title || site.hostname || site.id,
          baseUrl: this.host.settings.baseUrl,
          ...locale ? { locale } : {},
          mappings: [{ mappingId: "default-notes", siteId: site.id, localRoot: localRoot.value.trim(), remoteRoot: remoteRoot.value.trim(), ...locale ? { locale } : {}, enabled: true }]
        }]
      };
      const store = new MappingConfigStore({
        exists: async (path) => Boolean(this.host.app.vault.getAbstractFileByPath(path)),
        read: async (path) => {
          const file = this.host.app.vault.getAbstractFileByPath(path);
          if (!(file instanceof import_obsidian3.TFile)) throw new Error(`missing ${path}`);
          return this.host.app.vault.read(file);
        },
        write: async (path, text) => {
          const file = this.host.app.vault.getAbstractFileByPath(path);
          if (file instanceof import_obsidian3.TFile) await this.host.app.vault.modify(file, text);
          else {
            if (!this.host.app.vault.getAbstractFileByPath(".wiki-sync")) await this.host.app.vault.createFolder(".wiki-sync");
            await this.host.app.vault.create(path, text);
          }
        }
      }, { siteName: site.title || site.hostname || site.id, baseUrl: this.host.settings.baseUrl, defaultSiteId: site.id });
      const loaded = await store.load();
      if (loaded.config) {
        status.setText("\u68C0\u6D4B\u5230\u5DF2\u6709\u6620\u5C04\u914D\u7F6E\uFF0C\u672A\u505A\u66F4\u6539\u3002\u8BF7\u5728\u9AD8\u7EA7\u6620\u5C04\u8BBE\u7F6E\u4E2D\u8C03\u6574\u3002");
        return;
      }
      const saved = await store.save(config);
      if (!saved.ok) {
        status.setText(saved.error);
        return;
      }
      this.host.settings.siteId = site.id;
      this.host.settings.locale = locale;
      await this.host.persist();
      new import_obsidian3.Notice("\u5FEB\u901F\u8BBE\u7F6E\u5B8C\u6210\u3002\u73B0\u5728\u53EF\u4ECE\u5F53\u524D\u7B14\u8BB0\u53D1\u5E03\u3002");
      this.close();
    });
  }
  suggestLocalRoot() {
    const paths = this.host.app.vault.getMarkdownFiles().map((file) => file.path.split("/").slice(0, -1)).filter((parts) => parts.length);
    if (!paths.length) return "Notes";
    const common = [];
    for (let i = 0; paths.every((parts) => parts[i] && parts[i] === paths[0][i]); i++) common.push(paths[0][i]);
    return common.join("/") || paths[0][0] || "Notes";
  }
};
function openQuickSetup(host) {
  new QuickSetupModal(host).open();
}

// src/settings.ts
var RELOAD_SITES = "wiki-sync-reload-sites";
var TOKEN_SETTING_DESC = "\u5728 Wiki.js \u4E2A\u4EBA\u8D44\u6599\u7684 Access Tokens \u91CC\u65B0\u5EFA\uFF0C\u52FE\u9009 pages:write \u548C assets:write\u3002\u4E0D\u8981\u586B\u7BA1\u7406\u540E\u53F0\u7684 API Key\u3002\u4EE4\u724C\u4FDD\u5B58\u5728 Obsidian \u5BC6\u94A5\u5B58\u50A8\u4E2D\uFF0C\u4E0D\u4F1A\u5199\u5165 data.json\u3002";
var SETTING_KEYS = [
  "baseUrl",
  "siteId",
  "locale",
  "publishState",
  "assetFolder",
  "queueServerRender",
  "requireReviewBeforeVersionPublish"
];
function renderWikiSettings(container, plugin) {
  container.empty();
  const quick = container.createDiv({ cls: "wiki-sync-quick-start" });
  quick.createEl("h3", { text: "\u5FEB\u901F\u5F00\u59CB" });
  quick.createEl("p", { text: "\u8FDE\u63A5\u4E00\u6B21\u5E76\u9009\u62E9\u540C\u6B65\u6587\u4EF6\u5939\uFF1B\u4E4B\u540E\u53EF\u76F4\u63A5\u4ECE\u5F53\u524D\u7B14\u8BB0\u53D1\u5E03\u3002" });
  new import_obsidian7.Setting(quick).setName(plugin.settings.siteId ? "\u91CD\u65B0\u8FD0\u884C\u5FEB\u901F\u8BBE\u7F6E" : "\u8FDE\u63A5 Wiki.js \u5E76\u751F\u6210\u6620\u5C04").setDesc("\u81EA\u52A8\u53D1\u73B0\u7AD9\u70B9\u548C\u4E3B\u8BED\u8A00\uFF0C\u5E76\u5EFA\u8BAE\u672C\u5730\u6587\u4EF6\u5939\uFF1B\u5DF2\u6709\u6620\u5C04\u4E0D\u4F1A\u88AB\u8986\u76D6\u3002").addButton((button) => button.setButtonText("\u5F00\u59CB").setCta().onClick(() => openQuickSetup(plugin)));
  new import_obsidian7.Setting(container).setName("Wiki.js \u5730\u5740").setDesc("\u4F8B\u5982 https://book.selflove.top\uFF0C\u4E0D\u8981\u5E26 /_api\u3002").addText(
    (text) => text.setPlaceholder("https://book.selflove.top").setValue(plugin.settings.baseUrl).onChange(async (value) => {
      plugin.settings.baseUrl = value.trim().replace(/\/+$/, "");
      await plugin.persist();
    })
  );
  addTokenSetting(new import_obsidian7.Setting(container), plugin);
  addSiteSetting(new import_obsidian7.Setting(container), plugin);
  new import_obsidian7.Setting(container).setName("\u9ED8\u8BA4\u8BED\u8A00").setDesc("\u7559\u7A7A\u5219\u7528\u7AD9\u70B9\u4E3B\u8BED\u8A00\u3002\u7B14\u8BB0\u53EF\u7528 wikiLocale \u8986\u76D6\u3002Wiki.js 3 \u7684\u7B80\u4F53\u4E2D\u6587\u4E00\u822C\u662F zh-CN\uFF1B\u53EA\u5199 zh \u4E14\u7AD9\u70B9\u53EA\u542F\u7528\u4E86 zh-CN \u65F6\uFF0C\u4F1A\u81EA\u52A8\u5BF9\u9F50\uFF0C\u5426\u5219\u9875\u9762\u4E0D\u4F1A\u51FA\u73B0\u5728\u7F51\u7AD9\u4E0A\u3002").addText(
    (text) => text.setPlaceholder("\u7559\u7A7A\u4F7F\u7528\u7AD9\u70B9\u4E3B\u8BED\u8A00").setValue(plugin.settings.locale).onChange(async (value) => {
      plugin.settings.locale = value.trim();
      await plugin.persist();
    })
  );
  new import_obsidian7.Setting(container).setName("\u9ED8\u8BA4\u53D1\u5E03\u72B6\u6001").setDesc("\u7B14\u8BB0\u53EF\u7528 wikiPublished \u6216 wikiPublishState \u8986\u76D6\u3002").addDropdown(
    (dropdown) => dropdown.addOption("published", "\u53D1\u5E03").addOption("draft", "\u8349\u7A3F").setValue(plugin.settings.publishState).onChange(async (value) => {
      plugin.settings.publishState = value === "draft" ? "draft" : "published";
      await plugin.persist();
    })
  );
  new import_obsidian7.Setting(container).setName("\u9644\u4EF6\u76EE\u5F55").setDesc("\u56FE\u7247\u548C\u9644\u4EF6\u4E0A\u4F20\u5230\u8FD9\u4E2A\u76EE\u5F55\u4E0B\uFF0C\u5E76\u4FDD\u7559 Vault \u91CC\u7684\u76F8\u5BF9\u6587\u4EF6\u5939\u3002").addText(
    (text) => text.setPlaceholder("attachments").setValue(plugin.settings.assetFolder).onChange(async (value) => {
      plugin.settings.assetFolder = value.trim() || "attachments";
      await plugin.persist();
    })
  );
  new import_obsidian7.Setting(container).setName("\u6392\u961F\u670D\u52A1\u5668\u6E32\u67D3").setDesc("\u4FDD\u5B58\u540E\u8BF7\u6C42 Wiki.js \u7528\u5B98\u65B9 Markdown \u7BA1\u9053\u91CD\u6E32\u67D3\u3002\u670D\u52A1\u5668\u6CA1\u6709 Puppeteer \u65F6\u4F1A\u4FDD\u6301\u63D2\u4EF6\u751F\u6210\u7684 HTML\u3002").addToggle(
    (toggle) => toggle.setValue(plugin.settings.queueServerRender).onChange(async (value) => {
      plugin.settings.queueServerRender = value;
      await plugin.persist();
    })
  );
  new import_obsidian7.Setting(container).setName("\u7248\u672C\u53D1\u5E03\u524D\u9700\u8981\u5BA1\u6838").setDesc("\u4EC5\u5F71\u54CD\u6309\u7248\u672C\u6279\u91CF\u53D1\u5E03\u3002\u666E\u901A wikiPath \u540C\u6B65\u4ECD\u7136\u53EF\u4EE5\u76F4\u63A5\u63A8\u9001\u3002\u5BA1\u6838\u901A\u8FC7\u540E\u624D\u5141\u8BB8\u53D1\u5E03\uFF1B\u4E0D\u8981\u6C42\u8D70 Git \u6216 Pull Request\u3002\u5BA1\u6838\u6279\u6B21\u548C\u6587\u6863\u6E05\u5355\u662F\u5E93\u5185\u5171\u4EAB\u7684 .wiki-sync YAML\uFF1B\u9875\u9762\u540C\u6B65\u57FA\u7EBF\u4FDD\u5B58\u5728\u672C\u673A\u63D2\u4EF6\u6570\u636E\u4E2D\uFF0C\u4E0D\u4F1A\u968F\u5E93\u81EA\u52A8\u5171\u4EAB\u3002").addToggle(
    (toggle) => toggle.setValue(plugin.settings.requireReviewBeforeVersionPublish).onChange(async (value) => {
      plugin.settings.requireReviewBeforeVersionPublish = value;
      await plugin.persist();
    })
  );
  new import_obsidian7.Setting(container).setName("\u540C\u6B65\u6838\u5FC3").setDesc("v2\uFF1A\u7EDF\u4E00 VersionGate \u4E0E\u5143\u6570\u636E\u5757\u7F16\u7801\uFF080.9.0 \u63A8\u8350\uFF09\u3002legacy\uFF1A\u56DE\u9000\u5230 0.8.1 \u95E8\u7981\u5165\u53E3\u3002").addDropdown((drop) => {
    drop.addOption("v2", "v2\uFF08\u63A8\u8350\uFF09");
    drop.addOption("legacy", "legacy\uFF08\u56DE\u9000\uFF09");
    drop.setValue(plugin.settings.syncCoreMode ?? "v2");
    drop.onChange(async (value) => {
      plugin.settings.syncCoreMode = value === "legacy" ? "legacy" : "v2";
      await plugin.persist();
    });
  });
  new import_obsidian7.Setting(container).setName("\u5BFC\u51FA\u8131\u654F\u8BCA\u65AD\u4FE1\u606F").setDesc("\u5199\u5165\u5E93\u5185 .wiki-sync/diagnostics-export.md\u3002\u4E0D\u542B\u4EE4\u724C\u3001\u7AD9\u70B9 URL\u3001\u90AE\u7BB1\u6216 JWT\u3002\u4E0D\u8981\u6539\u7528 data.json \u6392\u969C\u3002").addButton(
    (button) => button.setButtonText("\u5BFC\u51FA").onClick(async () => {
      button.setDisabled(true);
      try {
        new import_obsidian7.Notice(`\u5DF2\u5199\u5165 ${await plugin.exportDiagnostics()}`);
      } catch (error) {
        new import_obsidian7.Notice(error instanceof Error ? error.message : String(error));
      } finally {
        button.setDisabled(false);
      }
    })
  );
  new import_obsidian7.Setting(container).setName("\u6D4B\u8BD5\u8FDE\u63A5").setDesc("\u9A8C\u8BC1 Token\uFF0C\u5E76\u89E3\u6790\u7AD9\u70B9 ID\u3002").addButton(
    (button) => button.setButtonText("\u6D4B\u8BD5").onClick(async () => {
      button.setDisabled(true);
      try {
        new import_obsidian7.Notice(await plugin.testConnection());
        document.dispatchEvent(new Event(RELOAD_SITES));
      } catch (error) {
        new import_obsidian7.Notice(error instanceof Error ? error.message : String(error));
      } finally {
        button.setDisabled(false);
      }
    })
  );
  renderMappingSettingsPanel(container, plugin);
  new import_obsidian7.Setting(container).setName("Frontmatter \u8FC1\u79FB").setDesc("\u9884\u89C8\u65E7 wikiPath/wikiTitle \u4E0E\u6620\u5C04\u5DEE\u5F02\uFF1B\u51B2\u7A81\u9700\u786E\u8BA4\u3002\u9ED8\u8BA4\u4E0D\u5220\u9664\u65E7\u5B57\u6BB5\u3002").addButton(
    (b) => b.setButtonText("\u6253\u5F00\u9884\u89C8").onClick(() => {
      void Promise.resolve().then(() => (init_migration_commands(), migration_commands_exports)).then((m) => m.openFrontmatterMigration(plugin));
    })
  );
  new import_obsidian7.Setting(container).setName("\u56DE\u6EDA\u6620\u5C04\u914D\u7F6E").setDesc("\u4ECE .wiki-sync/mapping-migration-snapshot.json \u6062\u590D\u4E0A\u6B21\u8FC1\u79FB\u524D\u7684 YAML\u3002").addButton(
    (b) => b.setButtonText("\u56DE\u6EDA").setWarning().onClick(() => {
      void Promise.resolve().then(() => (init_migration_commands(), migration_commands_exports)).then((m) => m.rollbackMappingConfig(plugin));
    })
  );
  container.createEl("h3", { text: "Frontmatter" });
  container.createEl("pre", {
    text: [
      "---",
      "title: Vue \u5B66\u4E60\u7B14\u8BB0",
      "wikiPath: technology/frontend/vue",
      "wikiTitle: Vue 3 \u5B66\u4E60\u7B14\u8BB0",
      "wikiTags:",
      "  - Vue",
      "---"
    ].join("\n")
  });
}
var WikiSyncSettingTab = class extends import_obsidian7.PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
    this.icon = "settings";
  }
  getControlValue(key) {
    if (!isSettingKey(key)) return void 0;
    return this.plugin.settings[key];
  }
  async setControlValue(key, value) {
    if (!isSettingKey(key)) return;
    assignSetting(this.plugin.settings, key, value);
    await this.plugin.persist();
  }
  getSettingDefinitions() {
    return [
      {
        name: "Wiki.js \u5730\u5740",
        desc: "\u4F8B\u5982 https://book.selflove.top\uFF0C\u4E0D\u8981\u5E26 /_api\u3002",
        control: { type: "text", key: "baseUrl", placeholder: "https://book.selflove.top" }
      },
      {
        name: "\u4E2A\u4EBA\u8BBF\u95EE\u4EE4\u724C",
        desc: TOKEN_SETTING_DESC,
        render: (setting) => addTokenSetting(setting, this.plugin)
      },
      {
        name: "\u5F53\u524D\u7AD9\u70B9",
        desc: "\u9009\u62E9\u8981\u540C\u6B65\u5230\u7684 Wiki.js \u7AD9\u70B9\u3002",
        render: (setting) => addSiteSetting(setting, this.plugin)
      },
      {
        name: "\u9ED8\u8BA4\u8BED\u8A00",
        desc: "\u7559\u7A7A\u5219\u7528\u7AD9\u70B9\u4E3B\u8BED\u8A00\u3002\u7B14\u8BB0\u53EF\u7528 wikiLocale \u8986\u76D6\u3002\u53EA\u5199 zh \u4E14\u7AD9\u70B9\u53EA\u542F\u7528\u4E86 zh-CN \u65F6\u4F1A\u81EA\u52A8\u5BF9\u9F50\u3002",
        control: { type: "text", key: "locale", placeholder: "\u7559\u7A7A\u4F7F\u7528\u7AD9\u70B9\u4E3B\u8BED\u8A00" }
      },
      {
        name: "\u9ED8\u8BA4\u53D1\u5E03\u72B6\u6001",
        desc: "\u7B14\u8BB0\u53EF\u7528 wikiPublished \u6216 wikiPublishState \u8986\u76D6\u3002",
        control: {
          type: "dropdown",
          key: "publishState",
          options: { published: "\u53D1\u5E03", draft: "\u8349\u7A3F" }
        }
      },
      {
        name: "\u9644\u4EF6\u76EE\u5F55",
        desc: "\u56FE\u7247\u548C\u9644\u4EF6\u4E0A\u4F20\u5230\u8FD9\u4E2A\u76EE\u5F55\u4E0B\uFF0C\u5E76\u4FDD\u7559 Vault \u91CC\u7684\u76F8\u5BF9\u6587\u4EF6\u5939\u3002",
        control: { type: "text", key: "assetFolder", placeholder: "attachments" }
      },
      {
        name: "\u6392\u961F\u670D\u52A1\u5668\u6E32\u67D3",
        desc: "\u4FDD\u5B58\u540E\u8BF7\u6C42 Wiki.js \u7528\u5B98\u65B9 Markdown \u7BA1\u9053\u91CD\u6E32\u67D3\u3002",
        control: { type: "toggle", key: "queueServerRender" }
      },
      {
        name: "\u7248\u672C\u53D1\u5E03\u524D\u9700\u8981\u5BA1\u6838",
        desc: "\u4EC5\u5F71\u54CD\u6309\u7248\u672C\u6279\u91CF\u53D1\u5E03\uFF0C\u4E0D\u8981\u6C42\u8D70 Git\u3002",
        control: { type: "toggle", key: "requireReviewBeforeVersionPublish" }
      },
      {
        name: "\u5BFC\u51FA\u8131\u654F\u8BCA\u65AD\u4FE1\u606F",
        desc: "\u5199\u5165\u5E93\u5185 .wiki-sync/diagnostics-export.md\uFF0C\u4E0D\u542B\u4EE4\u724C\u6216\u7AD9\u70B9 URL\u3002",
        render: (setting) => {
          setting.addButton(
            (button) => button.setButtonText("\u5BFC\u51FA").onClick(async () => {
              button.setDisabled(true);
              try {
                new import_obsidian7.Notice(`\u5DF2\u5199\u5165 ${await this.plugin.exportDiagnostics()}`);
              } catch (error) {
                new import_obsidian7.Notice(error instanceof Error ? error.message : String(error));
              } finally {
                button.setDisabled(false);
              }
            })
          );
        }
      },
      {
        name: "\u6D4B\u8BD5\u8FDE\u63A5",
        desc: "\u9A8C\u8BC1 Token\uFF0C\u5E76\u89E3\u6790\u7AD9\u70B9 ID\u3002",
        render: (setting) => {
          setting.addButton(
            (button) => button.setButtonText("\u6D4B\u8BD5").onClick(async () => {
              button.setDisabled(true);
              try {
                new import_obsidian7.Notice(await this.plugin.testConnection());
                document.dispatchEvent(new Event(RELOAD_SITES));
              } catch (error) {
                new import_obsidian7.Notice(error instanceof Error ? error.message : String(error));
              } finally {
                button.setDisabled(false);
              }
            })
          );
        }
      }
    ];
  }
  display() {
    renderWikiSettings(this.containerEl, this.plugin);
  }
};
function addTokenSetting(setting, plugin) {
  setting.setName("\u4E2A\u4EBA\u8BBF\u95EE\u4EE4\u724C").setDesc(TOKEN_SETTING_DESC).addText((text) => {
    text.inputEl.type = "password";
    text.inputEl.autocomplete = "off";
    text.setPlaceholder("Bearer token").setValue(plugin.settings.apiToken).onChange(async (value) => {
      try {
        await plugin.setApiToken(value);
      } catch (error) {
        new import_obsidian7.Notice(error instanceof Error ? error.message : "\u65E0\u6CD5\u4FDD\u5B58\u4E2A\u4EBA\u8BBF\u95EE\u4EE4\u724C");
      }
    });
  });
}
function addSiteSetting(setting, plugin) {
  setting.setName("\u5F53\u524D\u7AD9\u70B9").setDesc("\u6253\u5F00\u8BBE\u7F6E\u65F6\u62C9\u53D6\u7AD9\u70B9\u5217\u8868\u3002\u5207\u6362\u540E\uFF0C\u540C\u6B65\u4F1A\u53D1\u5230\u9009\u4E2D\u7684\u7AD9\u70B9\u3002");
  let dropdown;
  let manual;
  let applying = false;
  setting.addDropdown((drop) => {
    dropdown = drop;
    drop.selectEl.addClass("wiki-sync-site-select");
    const current = plugin.settings.siteId;
    drop.addOption(current, current || "\u6B63\u5728\u52A0\u8F7D\u7AD9\u70B9\u2026");
    drop.setValue(current);
    drop.onChange(async (value) => {
      if (applying || !value || value === plugin.settings.siteId) return;
      plugin.settings.siteId = value;
      manual.setValue(value);
      await plugin.persist();
    });
  });
  setting.addText((text) => {
    manual = text;
    text.inputEl.addClass("wiki-sync-hidden");
    text.setPlaceholder("\u7AD9\u70B9 UUID").setValue(plugin.settings.siteId).onChange(async (value) => {
      plugin.settings.siteId = value.trim();
      await plugin.persist();
    });
  });
  let refreshButton;
  setting.addButton((button) => {
    refreshButton = button;
    button.setButtonText("\u5237\u65B0").setTooltip("\u91CD\u65B0\u62C9\u53D6\u7AD9\u70B9\u5217\u8868").onClick(() => {
      void loadSites();
    });
  });
  const abort = new AbortController();
  document.addEventListener(
    RELOAD_SITES,
    () => {
      if (!setting.settingEl.isConnected) {
        abort.abort();
        return;
      }
      void loadSites();
    },
    { signal: abort.signal }
  );
  void loadSites();
  async function loadSites() {
    refreshButton.setDisabled(true);
    if (!plugin.settings.baseUrl.trim() || !plugin.settings.apiToken.trim()) {
      showManual("\u586B\u5199\u5730\u5740\u548C Token \u540E\u70B9\u5237\u65B0\uFF0C\u6216\u76F4\u63A5\u586B\u5199\u7AD9\u70B9 ID\u3002");
      refreshButton.setDisabled(false);
      return;
    }
    try {
      const sites = await new WikiJsClient(plugin.settings.baseUrl, plugin.settings.apiToken).listSites();
      if (!setting.settingEl.isConnected) return;
      if (sites.length === 0) {
        showManual("\u8FD9\u4E2A\u5B9E\u4F8B\u6CA1\u6709\u8FD4\u56DE\u7AD9\u70B9\uFF0C\u8BF7\u624B\u52A8\u586B\u5199\u7AD9\u70B9 ID\u3002");
        return;
      }
      showSites(sites);
    } catch (error) {
      if (!setting.settingEl.isConnected) return;
      showManual(siteListError(error));
    } finally {
      refreshButton.setDisabled(false);
    }
  }
  function showSites(sites) {
    const selected = plugin.settings.siteId.trim();
    const known = new Map(sites.map((site) => [site.id, site]));
    applying = true;
    dropdown.selectEl.replaceChildren();
    if (selected && !known.has(selected)) dropdown.addOption(selected, selected);
    for (const site of sites) dropdown.addOption(site.id, siteLabel(site));
    const next = selected || sites[0].id;
    dropdown.setValue(next);
    dropdown.selectEl.removeClass("wiki-sync-hidden");
    manual.inputEl.addClass("wiki-sync-hidden");
    applying = false;
    const current = known.get(next);
    setting.setDesc(current ? `\u540C\u6B65\u5230 ${siteLabel(current)}\u3002` : "\u9009\u62E9\u8981\u540C\u6B65\u5230\u7684 Wiki.js \u7AD9\u70B9\u3002");
    if (next !== plugin.settings.siteId) {
      plugin.settings.siteId = next;
      void plugin.persist();
    }
  }
  function showManual(message) {
    dropdown.selectEl.addClass("wiki-sync-hidden");
    manual.inputEl.removeClass("wiki-sync-hidden");
    manual.setValue(plugin.settings.siteId);
    setting.setDesc(message);
  }
}
function siteListError(error) {
  if (error instanceof WikiHttpError && (error.status === 401 || error.status === 403)) {
    return "\u5F53\u524D Token \u4E0D\u80FD\u5217\u51FA\u7AD9\u70B9\uFF0C\u9700\u8981 manage:sites\u3001access:admin \u6216 manage:system\u3002\u53EF\u4EE5\u624B\u52A8\u586B\u5199\u7AD9\u70B9 ID\u3002";
  }
  const message = error instanceof Error ? error.message : String(error);
  return `\u62C9\u53D6\u7AD9\u70B9\u5931\u8D25\uFF1A${message}\u3002\u53EF\u4EE5\u624B\u52A8\u586B\u5199\u7AD9\u70B9 ID\u3002`;
}
function isSettingKey(key) {
  return SETTING_KEYS.includes(key);
}
function assignSetting(settings, key, value) {
  switch (key) {
    case "baseUrl":
      settings.baseUrl = String(value ?? "").trim().replace(/\/+$/, "");
      break;
    case "siteId":
      settings.siteId = String(value ?? "").trim();
      break;
    case "locale":
      settings.locale = String(value ?? "").trim();
      break;
    case "publishState":
      settings.publishState = value === "draft" ? "draft" : "published";
      break;
    case "assetFolder":
      settings.assetFolder = String(value ?? "").trim() || "attachments";
      break;
    case "queueServerRender":
      settings.queueServerRender = Boolean(value);
      break;
    case "requireReviewBeforeVersionPublish":
      settings.requireReviewBeforeVersionPublish = Boolean(value);
      break;
  }
}

// src/token-store.ts
var WIKI_TOKEN_SECRET_ID = "wiki-sync-api-token";
function adoptLegacyToken(storage, legacyToken, secretId = WIKI_TOKEN_SECRET_ID) {
  const legacy = (legacyToken ?? "").trim();
  const stored = (storage.getSecret(secretId) ?? "").trim();
  if (!legacy) return { token: stored, stripLegacy: false };
  if (!stored) storage.setSecret(secretId, legacy);
  return { token: stored || legacy, stripLegacy: true };
}
function storeToken(storage, token, secretId = WIKI_TOKEN_SECRET_ID) {
  storage.setSecret(secretId, token.trim());
}
function settingsWithoutToken(settings) {
  return { ...settings, apiToken: "" };
}
function settingsForSave(settings, tokenIsSecret) {
  return tokenIsSecret ? settingsWithoutToken(settings) : settings;
}

// src/storage/migrate.ts
init_identity2();
init_operator();
init_identity_index();

// src/pull/resolver.ts
var WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
var UNSAFE_CHARS = /[<>:"|?*\\]/g;
var LOCALE_CODE = /^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/;
var UnsafePullPathError = class extends Error {
  constructor(message) {
    super(message);
    this.name = "UnsafePullPathError";
  }
};
function resolvePullPath(input) {
  const localRoot = normalizeDir(input.localRoot);
  if (!localRoot) {
    throw new UnsafePullPathError("\u5168\u91CF\u548C\u6587\u4EF6\u5939\u62C9\u53D6\u90FD\u5FC5\u987B\u6307\u5B9A\u672C\u5730\u6839\u76EE\u5F55\uFF0C\u4E0D\u80FD\u5199\u5165\u5E93\u6839\u76EE\u5F55");
  }
  if (localRoot.split("/").includes("..") || localRoot === "." || localRoot.startsWith("../")) {
    throw new UnsafePullPathError("\u672C\u5730\u6839\u76EE\u5F55\u8D8A\u754C\u6216\u5305\u542B\u975E\u6CD5\u8DEF\u5F84\u6BB5");
  }
  const locale = sanitizeLocale(input.locale);
  const remotePath = normalizeWiki(input.remotePath);
  const remoteRoot = normalizeWiki(input.remoteRoot);
  if (!remotePath) throw new UnsafePullPathError("\u8FDC\u7AEF\u8DEF\u5F84\u4E3A\u7A7A");
  if (remoteRoot && remotePath !== remoteRoot && !remotePath.startsWith(`${remoteRoot}/`)) {
    throw new UnsafePullPathError(`\u9875\u9762 ${remotePath} \u4E0D\u5728\u6240\u9009\u8FDC\u7AEF\u76EE\u5F55 ${remoteRoot} \u4E0B`);
  }
  const remainder = remoteRoot && remotePath === remoteRoot ? lastSegment(remotePath) || "index" : remoteRoot ? remotePath.slice(remoteRoot.length).replace(/^\/+/, "") : remotePath;
  const segments = remainder.split("/").filter(Boolean);
  if (segments.length === 0) throw new UnsafePullPathError("\u6620\u5C04\u540E\u7684\u76F8\u5BF9\u8DEF\u5F84\u4E3A\u7A7A");
  let sanitized = false;
  const safe = segments.map((segment) => {
    const next = sanitizeSegment(segment);
    if (next !== segment) sanitized = true;
    return next;
  });
  const relativePath = safe.join("/");
  const withLocale = applyLocaleLayout(localRoot, relativePath, locale, input.localeLayout);
  assertUnderLocalRoot(localRoot, withLocale);
  return {
    localPath: `${withLocale}.md`,
    relativePath,
    sanitized,
    originalRemotePath: remotePath
  };
}
function sanitizeSegment(segment) {
  const trimmed = segment.trim();
  if (!trimmed || trimmed === "." || trimmed === "..") {
    throw new UnsafePullPathError("\u8DEF\u5F84\u6BB5\u5305\u542B\u7A7A\u6BB5\u6216 . / ..\uFF0C\u5DF2\u62D2\u7EDD");
  }
  if (trimmed.includes("/") || trimmed.includes("\\")) {
    throw new UnsafePullPathError("\u8DEF\u5F84\u6BB5\u5305\u542B\u8DEF\u5F84\u5206\u9694\u7B26\uFF0C\u5DF2\u62D2\u7EDD");
  }
  let value = trimmed.replace(UNSAFE_CHARS, "_").replace(/[. ]+$/g, "_");
  if (!value) value = "_";
  if (WINDOWS_RESERVED.test(value)) value = `${value}_`;
  return value;
}
function sanitizeLocale(locale) {
  const code = locale.trim();
  if (!code) throw new UnsafePullPathError("Locale \u4E0D\u80FD\u4E3A\u7A7A");
  if (code.includes("/") || code.includes("\\") || code.includes("..") || code === "." || code === "..") {
    throw new UnsafePullPathError(`Locale \u542B\u6709\u975E\u6CD5\u8DEF\u5F84\u5B57\u7B26\uFF1A${locale}`);
  }
  if (!LOCALE_CODE.test(code)) {
    throw new UnsafePullPathError(`Locale \u4E0D\u7B26\u5408\u767D\u540D\u5355\uFF08\u4EC5\u5B57\u6BCD\u3001\u6570\u5B57\u548C\u8FDE\u5B57\u7B26\uFF09\uFF1A${locale}`);
  }
  return code;
}
function normalizeLocalPathKey(path) {
  return path.replace(/\\/g, "/").normalize("NFC").toLowerCase();
}
function applyLocaleLayout(localRoot, relativePath, locale, layout) {
  if (layout === "folder") return `${localRoot}/${locale}/${relativePath}`;
  if (layout === "suffix") return `${localRoot}/${relativePath}.${locale}`;
  return `${localRoot}/${relativePath}`;
}
function assertUnderLocalRoot(localRoot, candidateWithoutExt) {
  const root = normalizeDir(localRoot);
  const path = normalizeDir(candidateWithoutExt);
  for (const segment of path.split("/")) {
    if (!segment || segment === "." || segment === "..") {
      throw new UnsafePullPathError("\u89C4\u8303\u5316\u540E\u7684\u672C\u5730\u8DEF\u5F84\u5305\u542B\u8D8A\u754C\u6BB5");
    }
  }
  if (path !== root && !path.startsWith(`${root}/`)) {
    throw new UnsafePullPathError("\u89C4\u8303\u5316\u540E\u7684\u672C\u5730\u8DEF\u5F84\u5DF2\u8D8A\u51FA\u6307\u5B9A\u7684\u672C\u5730\u6839\u76EE\u5F55");
  }
}
function normalizeWiki(path) {
  return path.replace(/\\/g, "/").replace(/^\/+/, "").replace(/\/+$/, "");
}
function normalizeDir(path) {
  return normalizeWiki(path);
}
function lastSegment(path) {
  const parts = path.split("/").filter(Boolean);
  return parts[parts.length - 1] ?? "";
}

// src/pull/records.ts
function pullRecordKey(siteId, remotePageId, locale) {
  return `${siteId}::${remotePageId}::${locale}`;
}
function findPullRecord(records, input) {
  if (input.remotePageId && input.locale) {
    const direct = records[pullRecordKey(input.siteId, input.remotePageId, input.locale)];
    if (direct) return direct;
  }
  return Object.values(records).find((record) => {
    if (record.siteId !== input.siteId) return false;
    if (input.remotePageId && record.remotePageId === input.remotePageId && (!input.locale || record.locale === input.locale)) {
      return true;
    }
    return Boolean(input.localPath && normalizeLocalPathKey(record.localPath) === normalizeLocalPathKey(input.localPath));
  });
}
function upsertPullRecord(records, record) {
  const key = pullRecordKey(record.siteId, record.remotePageId, record.locale);
  records[key] = record;
}
function pulledRecord(input) {
  return {
    siteId: input.siteId,
    remotePageId: input.remotePageId,
    remotePath: input.remotePath,
    locale: input.locale,
    localPath: input.localPath,
    lastPulledRemoteHash: input.remoteHash,
    lastPulledLocalHash: input.localHash,
    lastPulledAt: input.at ?? Date.now(),
    status: "pulled"
  };
}
function pendingPullRecord(input) {
  return {
    siteId: input.siteId,
    remotePageId: input.remotePageId,
    remotePath: input.remotePath,
    locale: input.locale,
    localPath: input.localPath,
    lastPulledRemoteHash: input.previous?.lastPulledRemoteHash ?? "",
    lastPulledLocalHash: input.previous?.lastPulledLocalHash ?? "",
    lastPulledAt: input.previous?.lastPulledAt ?? 0,
    status: input.status,
    ...input.observedRemoteHash ? { observedRemoteHash: input.observedRemoteHash } : {},
    ...input.message ? { lastError: input.message } : {}
  };
}
function parsePullRecords(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const records = {};
  for (const [key, value] of Object.entries(raw)) {
    const parsed = parseOne(value);
    if (parsed) records[key] = parsed;
  }
  return records;
}
function parseOne(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return void 0;
  const item = value;
  if (typeof item.siteId !== "string" || typeof item.remotePageId !== "string" || typeof item.remotePath !== "string") return void 0;
  if (typeof item.locale !== "string" || typeof item.localPath !== "string") return void 0;
  if (typeof item.lastPulledRemoteHash !== "string" || typeof item.lastPulledLocalHash !== "string") return void 0;
  if (typeof item.lastPulledAt !== "number") return void 0;
  const status = item.status;
  if (!isStatus(status)) return void 0;
  const record = {
    siteId: item.siteId,
    remotePageId: item.remotePageId,
    remotePath: item.remotePath,
    locale: item.locale,
    localPath: item.localPath,
    lastPulledRemoteHash: item.lastPulledRemoteHash,
    lastPulledLocalHash: item.lastPulledLocalHash,
    lastPulledAt: item.lastPulledAt,
    status
  };
  if (typeof item.observedRemoteHash === "string") record.observedRemoteHash = item.observedRemoteHash;
  if (typeof item.lastError === "string") record.lastError = item.lastError;
  return record;
}
function isStatus(value) {
  return value === "pulled" || value === "local-changed" || value === "remote-changed" || value === "conflict" || value === "remote-missing" || value === "error";
}

// src/sync/state.ts
function documentSyncKey(siteId, pageKey, locale, documentId, versionCode) {
  const doc = (documentId ?? "").trim();
  const ver = (versionCode ?? "").trim();
  return `${siteId}::${doc}::${ver}::${pageKey}::${locale}`;
}
function migrateDocumentSyncKeyMap(states) {
  const out = {};
  const conflicts = [];
  let migrated = 0;
  for (const [oldKey, state] of Object.entries(states)) {
    const newKey = documentSyncKey(
      state.siteId,
      state.pageKey,
      state.locale,
      state.documentId,
      state.versionCode
    );
    if (oldKey !== newKey) migrated += 1;
    if (!out[newKey]) {
      out[newKey] = state;
      continue;
    }
    const keptKey = newKey;
    const loserKey = `${newKey}::conflict:${oldKey}`;
    out[loserKey] = {
      ...state,
      conflictStatus: "needs-merge",
      lastError: state.lastError || `sync-key-migration-conflict:${oldKey}`
    };
    out[keptKey] = {
      ...out[keptKey],
      conflictStatus: "needs-merge",
      lastError: out[keptKey].lastError || `sync-key-migration-conflict:${oldKey}`
    };
    conflicts.push({ legacyKey: oldKey, newKey, keptKey });
  }
  return { migrated, conflicts, states: out };
}
function pageKeyFromIdentity(identity) {
  return identity.pageKey || `${identity.documentId}/${identity.version}/${identity.locale}`;
}
function migrateToDocumentSyncStates(input) {
  const byLocal = /* @__PURE__ */ new Map();
  const out = {};
  for (const record of Object.values(input.pageRecords)) {
    const locale = record.identity.locale || "en";
    const pageKey = pageKeyFromIdentity(record.identity);
    const siteId = record.siteId || "";
    const state = {
      siteId,
      documentId: record.identity.documentId,
      versionCode: record.identity.version,
      locale,
      pageKey,
      localPath: record.localPath,
      remotePath: record.remotePath,
      remotePageId: record.remotePageId,
      baseHash: record.lastSyncedRemoteHash || record.lastSyncedLocalHash || "",
      localHash: record.lastSyncedLocalHash,
      remoteHash: record.observedRemoteHash || record.lastSyncedRemoteHash,
      remoteRevisionId: record.remoteRevisionId,
      lastSyncedAt: record.lastSyncedAt,
      lastDirection: "push",
      conflictStatus: record.status === "conflict" ? "needs-merge" : "none",
      lastError: record.lastError,
      migratedFrom: "page-record"
    };
    const key = documentSyncKey(siteId, pageKey, locale, record.identity.documentId, record.identity.version);
    out[key] = state;
    byLocal.set(normalizePath(record.localPath), state);
  }
  for (const record of Object.values(input.pullRecords)) {
    const siteId = record.siteId;
    const locale = record.locale;
    const pageKey = `pull:${record.remotePageId}`;
    const localKey = normalizePath(record.localPath);
    const existing = byLocal.get(localKey);
    if (existing) {
      existing.migratedFrom = "both";
      if (!existing.remotePageId) existing.remotePageId = record.remotePageId;
      if (!existing.baseHash) {
        existing.baseHash = record.lastPulledRemoteHash || record.lastPulledLocalHash || "";
      }
      if (record.status === "conflict" || existing.conflictStatus === "needs-merge") {
        existing.conflictStatus = "needs-merge";
      }
      if (existing.baseHash && record.lastPulledRemoteHash && existing.baseHash !== record.lastPulledRemoteHash) {
        existing.conflictStatus = "needs-merge";
        existing.lastError = existing.lastError || "push-pull-baseline-mismatch";
      }
      continue;
    }
    const state = {
      siteId,
      documentId: record.remotePageId,
      locale,
      pageKey,
      localPath: record.localPath,
      remotePath: record.remotePath,
      remotePageId: record.remotePageId,
      baseHash: record.lastPulledRemoteHash || "",
      localHash: record.lastPulledLocalHash,
      remoteHash: record.observedRemoteHash || record.lastPulledRemoteHash,
      lastSyncedAt: record.lastPulledAt,
      lastDirection: "pull",
      conflictStatus: record.status === "conflict" ? "needs-merge" : "none",
      lastError: record.lastError,
      migratedFrom: "pull-record"
    };
    out[documentSyncKey(siteId, pageKey, locale, record.remotePageId, void 0)] = state;
    byLocal.set(localKey, state);
  }
  return out;
}
function normalizePath(path) {
  return path.replace(/\\/g, "/").normalize("NFC").toLowerCase();
}

// src/storage/migrate.ts
init_types();
var PAGE_STATUSES = ["synced", "local-changed", "remote-changed", "conflict", "adopt", "error"];
function migrateStoredData(raw) {
  if (raw == null) {
    return { data: emptyData(), changed: false };
  }
  if (!isRecord6(raw)) {
    return { data: emptyData(), changed: true };
  }
  const version = raw.schemaVersion;
  if (typeof version === "number" && version > SCHEMA_VERSION) {
    return { data: raw, changed: false };
  }
  const records = migrateRecords(raw.records);
  const history = migrateHistory(raw.syncHistory);
  const identityIndex = buildIdentityIndex(records.records);
  const pullRecords = parsePullRecords(raw.pullRecords);
  const existingUnified = isRecord6(raw.documentSyncStates) ? raw.documentSyncStates : void 0;
  const documentSyncStates = existingUnified && Object.keys(existingUnified).length > 0 ? existingUnified : migrateToDocumentSyncStates({ pageRecords: records.records, pullRecords });
  const changed = version !== SCHEMA_VERSION || records.changed || history.changed || !isRecord6(raw.identityIndex) || !existingUnified;
  return {
    data: {
      schemaVersion: SCHEMA_VERSION,
      settings: mergeSettings(raw.settings),
      records: records.records,
      assets: copyAssets(raw.assets),
      identityIndex,
      pullRecords,
      documentSyncStates,
      ...isRecord6(raw.baselineSnapshots) ? { baselineSnapshots: raw.baselineSnapshots } : {},
      ...isRecord6(raw.v2BaseSnapshots) ? { v2BaseSnapshots: raw.v2BaseSnapshots } : {},
      ...isRecord6(raw.deletionRecords) ? { deletionRecords: raw.deletionRecords } : {},
      ...isRecord6(raw.deletionTombstones) ? { deletionTombstones: raw.deletionTombstones } : {},
      ...history.entries ? { syncHistory: history.entries } : {}
    },
    changed
  };
}
function emptyData() {
  return {
    schemaVersion: SCHEMA_VERSION,
    settings: { ...DEFAULT_SETTINGS },
    records: {},
    assets: {},
    pullRecords: {},
    documentSyncStates: {}
  };
}
function mergeSettings(raw) {
  const source = isRecord6(raw) ? raw : {};
  return {
    ...DEFAULT_SETTINGS,
    ...pickSettings(source)
  };
}
function pickSettings(source) {
  const settings = {};
  if (typeof source.baseUrl === "string") settings.baseUrl = source.baseUrl;
  if (typeof source.apiToken === "string") settings.apiToken = source.apiToken;
  if (typeof source.siteId === "string") settings.siteId = source.siteId;
  if (typeof source.locale === "string") settings.locale = source.locale;
  if (source.publishState === "draft" || source.publishState === "published") settings.publishState = source.publishState;
  if (typeof source.assetFolder === "string") settings.assetFolder = source.assetFolder;
  if (typeof source.queueServerRender === "boolean") settings.queueServerRender = source.queueServerRender;
  if (typeof source.requireReviewBeforeVersionPublish === "boolean") {
    settings.requireReviewBeforeVersionPublish = source.requireReviewBeforeVersionPublish;
  }
  return settings;
}
function migrateRecords(raw) {
  if (raw == null) return { records: {}, changed: false };
  if (!isRecord6(raw)) return { records: {}, changed: true };
  const records = {};
  let changed = false;
  for (const [key, value] of Object.entries(raw)) {
    const upgraded = upgradeRecord(key, value);
    if (!upgraded) {
      changed = true;
      continue;
    }
    records[key] = upgraded.record;
    if (upgraded.changed) changed = true;
  }
  return { records, changed };
}
function upgradeRecord(key, value) {
  if (!isRecord6(value)) return null;
  if (isCurrentRecord(value)) return { record: value, changed: false };
  const localPath = typeof value.localPath === "string" ? value.localPath : key;
  const remotePath = typeof value.remotePath === "string" ? value.remotePath : typeof value.wikiPath === "string" ? value.wikiPath : "";
  const remotePageId = firstString(value.remotePageId, value.pageId);
  const lastSyncedLocalHash = firstString(value.lastSyncedLocalHash, value.contentHash) ?? "";
  const lastSyncedRemoteHash = typeof value.lastSyncedRemoteHash === "string" ? value.lastSyncedRemoteHash : "";
  const lastSyncedAt = typeof value.lastSyncedAt === "number" ? value.lastSyncedAt : typeof value.lastSyncTime === "number" ? value.lastSyncTime : 0;
  const identity = parseDocumentIdentity(value.identity) ?? legacyDocumentIdentity(localPath, remotePath);
  const record = {
    identity,
    localPath,
    remotePath,
    lastSyncedLocalHash,
    lastSyncedRemoteHash,
    lastSyncedAt,
    status: normalizeStatus(value.status)
  };
  const siteId = typeof value.siteId === "string" ? value.siteId : void 0;
  if (siteId) record.siteId = siteId;
  if (remotePageId) record.remotePageId = remotePageId;
  if (typeof value.remoteRevisionId === "string" && value.remoteRevisionId) record.remoteRevisionId = value.remoteRevisionId;
  if (typeof value.lastError === "string") record.lastError = value.lastError;
  if (typeof value.observedRemoteHash === "string" && value.observedRemoteHash) {
    record.observedRemoteHash = value.observedRemoteHash;
  }
  return { record, changed: true };
}
function isCurrentRecord(value) {
  return parseDocumentIdentity(value.identity) !== null && typeof value.localPath === "string" && typeof value.remotePath === "string" && typeof value.lastSyncedLocalHash === "string" && typeof value.lastSyncedRemoteHash === "string" && typeof value.lastSyncedAt === "number" && isStatus2(value.status) && !("wikiPath" in value) && !("pageId" in value) && !("contentHash" in value) && !("lastSyncTime" in value);
}
function copyAssets(raw) {
  if (!isRecord6(raw)) return {};
  const assets = {};
  for (const [key, value] of Object.entries(raw)) {
    if (isRecord6(value)) assets[key] = value;
  }
  return assets;
}
function migrateHistory(raw) {
  if (raw == null) return { changed: false };
  if (!Array.isArray(raw)) return { entries: [], changed: true };
  const entries = [];
  let stripped = false;
  for (const item of raw) {
    if (!isRecord6(item) || typeof item.at !== "number" || typeof item.localPath !== "string" || typeof item.action !== "string") {
      continue;
    }
    const entry = { at: item.at, localPath: item.localPath, action: item.action };
    if (typeof item.message === "string") entry.message = item.message;
    if (isRecord6(item.operator) && Object.keys(item.operator).some((key) => /token|password|secret|authorization|apikey|api_key/i.test(key))) {
      stripped = true;
    }
    const operator = sanitizeOperator(item.operator);
    if (operator) entry.operator = operator;
    entries.push(entry);
  }
  if (entries.length !== raw.length || stripped) return { entries, changed: true };
  return { entries, changed: false };
}
function normalizeStatus(value) {
  return isStatus2(value) ? value : "error";
}
function isStatus2(value) {
  return typeof value === "string" && PAGE_STATUSES.includes(value);
}
function firstString(...values) {
  for (const value of values) {
    if (typeof value === "string" && value.length > 0) return value;
  }
  return void 0;
}
function isRecord6(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// src/main.ts
init_identity_index();
init_types();

// src/ui/sync-view.ts
var import_obsidian8 = require("obsidian");

// src/sync/resolve-targets.ts
init_paths();

// src/mapping/resolver.ts
init_paths();
var MappingResolver = class {
  constructor(config) {
    this.config = config;
  }
  resolve(request) {
    const localPath = request.localPath.replace(/\\/g, "/");
    const rule = this.config.rules.find((candidate) => matchesMappingRule(candidate.match, localPath));
    const collection = rule ? void 0 : this.config.documents.find((document2) => matchesDocumentRoot(document2.localRoot, localPath));
    const strategy = rule?.strategy ?? collection?.strategy ?? this.config.strategy;
    const explicit = Boolean(request.wikiPath?.trim());
    const source = explicit ? "explicit-path" : rule ? "rule" : collection ? "collection" : "default";
    return {
      localPath: request.localPath,
      siteId: firstText(request.siteId, rule?.siteId, collection?.siteId, this.config.siteId),
      locale: firstText(request.locale, rule?.locale, collection?.locale, this.config.defaultLocale),
      version: firstText(request.version, rule?.version, collection?.version, this.config.defaultVersion) || "1",
      remotePath: remotePathFor(strategy, request.wikiPath, localPath, rule, collection, this.config.remotePrefix),
      strategy,
      source
    };
  }
  resolveAll(requests) {
    const resolved = requests.map((request) => this.resolve(request));
    const groups = /* @__PURE__ */ new Map();
    for (const item of resolved) {
      const key = `${item.siteId}
${item.locale}
${item.remotePath}`;
      const group = groups.get(key);
      if (group) group.push(item);
      else groups.set(key, [item]);
    }
    const items = [];
    const conflicts = [];
    for (const group of groups.values()) {
      if (group.length === 1) {
        items.push(group[0]);
        continue;
      }
      conflicts.push({
        siteId: group[0].siteId,
        locale: group[0].locale,
        remotePath: group[0].remotePath,
        localPaths: group.map((item) => item.localPath)
      });
    }
    return { items, conflicts };
  }
};
function matchesMappingRule(pattern, localPath) {
  return globMatch(pattern, localPath.replace(/\\/g, "/"));
}
function matchesDocumentRoot(localRoot, localPath) {
  const root = localRoot.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
  const local = localPath.replace(/\\/g, "/").replace(/^\/+/, "");
  if (!root) return false;
  return local === root || local.startsWith(`${root}/`);
}
function remotePathFor(strategy, wikiPath, localPath, rule, collection, configPrefix) {
  const explicit = wikiPath?.trim();
  if (explicit) return normalizeWikiPath(explicit);
  if (strategy === "separate") {
    if (rule) {
      return withPrefix(rule.remotePrefix ?? configPrefix, mirrorPath(pathUnderRule(rule.match, localPath)));
    }
    if (collection) {
      return withPrefix(collection.remoteRoot ?? configPrefix, mirrorPath(pathUnderRoot(collection.localRoot, localPath)));
    }
    return withPrefix(configPrefix, mirrorPath(localPath));
  }
  return mirrorPath(localPath);
}
function pathUnderRule(pattern, localPath) {
  const normalized = pattern.replace(/\\/g, "/").replace(/^\/+/, "");
  const star = normalized.indexOf("*");
  const local = localPath.replace(/^\/+/, "");
  const base = (star === -1 ? parentOrSelf(normalized) : normalized.slice(0, star)).replace(/\/+$/, "");
  if (base && (local === base || local.startsWith(`${base}/`))) {
    return local.slice(base.length).replace(/^\/+/, "") || fileName(local);
  }
  return local;
}
function parentOrSelf(path) {
  const slash = path.lastIndexOf("/");
  if (slash === -1) return path;
  if (path.includes(".") && !path.endsWith("/")) return path.slice(0, slash);
  return path;
}
function fileName(path) {
  const slash = path.lastIndexOf("/");
  return slash === -1 ? path : path.slice(slash + 1);
}
function pathUnderRoot(localRoot, localPath) {
  const root = localRoot.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
  const local = localPath.replace(/^\/+/, "");
  if (root && (local === root || local.startsWith(`${root}/`))) {
    return local.slice(root.length).replace(/^\/+/, "") || local;
  }
  return local;
}
function mirrorPath(localPath) {
  const withoutExt = localPath.replace(/\.markdown$/i, "").replace(/\.md$/i, "");
  return normalizeWikiPath(withoutExt);
}
function withPrefix(prefix, stem) {
  const clean = (prefix ?? "").trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
  return normalizeWikiPath(clean ? `${clean}/${stem}` : stem);
}
function firstText(...values) {
  for (const value of values) {
    const trimmed = value?.trim();
    if (trimmed) return trimmed;
  }
  return "";
}
function globMatch(pattern, path) {
  const normalizedPath = path.replace(/^\/+/, "");
  const normalizedPattern = pattern.replace(/\\/g, "/").replace(/^\/+/, "");
  return globToRegExp(normalizedPattern).test(normalizedPath);
}
function globToRegExp(pattern) {
  let source = "^";
  for (let index = 0; index < pattern.length; index += 1) {
    const char = pattern[index];
    if (char === "*" && pattern[index + 1] === "*") {
      if (pattern[index + 2] === "/") {
        source += "(?:.*/)?";
        index += 2;
        continue;
      }
      source += ".*";
      index += 1;
      continue;
    }
    if (char === "*") {
      source += "[^/]*";
      continue;
    }
    source += escapeRegExp(char);
  }
  source += "$";
  return new RegExp(source);
}
function escapeRegExp(value) {
  return value.replace(/[|\\{}()[\]^$+?.]/g, "\\$&");
}

// src/sync/resolve-targets.ts
init_types();
function isNoteInMappingScope(localPath, meta, config, pathHint) {
  if (meta.path?.trim() || pathHint?.trim()) return true;
  const path = localPath.replace(/\\/g, "/");
  if (config.rules.some((rule) => matchesMappingRule(rule.match, path))) return true;
  return config.documents.some((document2) => matchesDocumentRoot(document2.localRoot, path));
}
function noteToMappingRequest(note) {
  const meta = migrateLegacyFrontmatter(note.frontmatter);
  const request = { localPath: note.localPath };
  const path = meta.path || note.pathHint?.trim();
  if (path) request.wikiPath = path;
  if (meta.locale) request.locale = meta.locale;
  if (meta.version) request.version = meta.version;
  return request;
}
function resolveSyncTargets(notes, config) {
  const scoped = [];
  let skippedCount = 0;
  for (const note of notes) {
    const meta = migrateLegacyFrontmatter(note.frontmatter);
    if (isNoteInMappingScope(note.localPath, meta, config, note.pathHint)) scoped.push(note);
    else skippedCount += 1;
  }
  const resolver = new MappingResolver(config);
  const batch = resolver.resolveAll(scoped.map(noteToMappingRequest));
  const conflictByPath = /* @__PURE__ */ new Map();
  for (const conflict of batch.conflicts) {
    for (const localPath of conflict.localPaths) conflictByPath.set(localPath, conflict);
  }
  const rows = scoped.map((note) => targetFromNote(note, resolver, conflictByPath));
  return {
    targets: rows.filter((row) => !row.issue),
    blocked: rows.filter((row) => Boolean(row.issue)),
    rows,
    conflicts: batch.conflicts,
    skippedCount
  };
}
function groupTargetsBySite(targets) {
  const groups = /* @__PURE__ */ new Map();
  for (const target of targets) {
    const group = groups.get(target.siteId);
    if (group) group.push(target);
    else groups.set(target.siteId, [target]);
  }
  return groups;
}
function issueMessage(issue, extras) {
  switch (issue) {
    case "mapping-conflict": {
      const others = (extras?.conflictWith ?? []).join("\u3001");
      return `\u4E0E\u5176\u4ED6\u7B14\u8BB0\u6620\u5C04\u5230\u540C\u4E00\u7AD9\u70B9\u3001\u8DEF\u5F84\u548C\u8BED\u8A00\uFF0C\u5DF2\u963B\u6B62\u540C\u6B65${others ? `\uFF1A${others}` : ""}`;
    }
    case "missing-path":
      return "\u6CA1\u6709\u53EF\u7528\u7684 Wiki \u8DEF\u5F84\uFF0C\u672A\u540C\u6B65";
    case "missing-site":
      return "\u6CA1\u6709\u53EF\u7528\u7684\u7AD9\u70B9 ID\uFF0C\u672A\u540C\u6B65";
    case "path-too-long":
      return "wikiPath \u8D85\u8FC7 255 \u4E2A\u5B57\u7B26";
    case "invalid-locale":
      return extras?.message || "\u8BED\u8A00\u65E0\u6548\uFF0C\u672A\u540C\u6B65";
  }
}
function targetFromNote(note, resolver, conflictByPath) {
  const meta = migrateLegacyFrontmatter(note.frontmatter);
  const mapping = resolver.resolve(noteToMappingRequest(note));
  const identity = buildDocumentIdentity({
    ...meta,
    path: mapping.remotePath,
    locale: mapping.locale,
    version: meta.version || mapping.version
  }, mapping.locale) ?? legacyDocumentIdentity(note.localPath, mapping.remotePath);
  const conflict = conflictByPath.get(note.localPath);
  const target = {
    localPath: note.localPath,
    siteId: mapping.siteId,
    remotePath: mapping.remotePath,
    locale: mapping.locale,
    documentId: identity.documentId,
    version: identity.version,
    pageKey: identity.pageKey,
    source: mapping.source,
    strategy: mapping.strategy,
    identity
  };
  if (meta.title) target.title = meta.title;
  const issue = issueFor(target, conflict);
  if (issue) {
    target.issue = issue;
    if (conflict) {
      target.conflictWith = conflict.localPaths.filter((path) => path !== note.localPath);
    }
    target.message = issueMessage(issue, { conflictWith: target.conflictWith });
  }
  return target;
}
function issueFor(target, conflict) {
  if (conflict) return "mapping-conflict";
  if (!target.remotePath) return "missing-path";
  if (target.remotePath.length > MAX_WIKI_PATH_LENGTH) return "path-too-long";
  if (!target.siteId) return "missing-site";
  return void 0;
}

// src/mapping/preview.ts
function buildMappingPreview(notes, config) {
  const resolved = resolveSyncTargets(notes, config);
  const rows = resolved.rows.map((target) => {
    const row = {
      localPath: target.localPath,
      remotePath: target.remotePath,
      siteId: target.siteId,
      locale: target.locale,
      version: target.version,
      documentId: target.documentId,
      pageKey: target.pageKey,
      strategy: target.strategy,
      source: target.source,
      status: target.issue === "mapping-conflict" ? "conflict" : target.issue ? "invalid" : "mapped"
    };
    if (target.title) row.title = target.title;
    if (target.conflictWith) row.conflictWith = target.conflictWith;
    if (target.issue) row.issue = target.issue;
    if (target.message) row.message = target.message;
    return row;
  });
  return {
    items: rows.filter((row) => row.status === "mapped"),
    conflicts: resolved.conflicts,
    rows,
    scopedCount: resolved.rows.length,
    skippedCount: resolved.skippedCount
  };
}
function mappingSourceLabel(source) {
  switch (source) {
    case "explicit-path":
      return "\u663E\u5F0F\u8DEF\u5F84";
    case "rule":
      return "\u9875\u9762\u89C4\u5219";
    case "collection":
      return "\u76EE\u5F55\u6620\u5C04";
    case "default":
      return "\u9ED8\u8BA4\u89C4\u5219";
  }
}

// src/ui/sync-view.ts
var SYNC_VIEW_TYPE = "wiki-sync-view";
var SyncView = class extends import_obsidian8.ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
  }
  getViewType() {
    return SYNC_VIEW_TYPE;
  }
  getDisplayText() {
    return "Wiki.js \u540C\u6B65";
  }
  getIcon() {
    return "upload";
  }
  async onOpen() {
    this.render();
  }
  render() {
    const root = this.contentEl;
    root.empty();
    root.addClass("wiki-sync-view");
    root.createEl("h3", { text: "Wiki.js \u540C\u6B65" });
    renderWikiSettings(root.createDiv(), this.plugin);
    const actions = root.createDiv({ cls: "wiki-sync-actions" });
    this.button(actions, "\u6620\u5C04\u9884\u89C8", () => this.plugin.previewMappings());
    this.button(actions, "Markdown \u8F6C\u6362\u9884\u89C8", () => this.plugin.previewConversion());
    this.button(actions, "\u7248\u672C\u7BA1\u7406", () => this.plugin.activateVersionView());
    this.button(actions, "\u540C\u6B65\u5168\u90E8", () => this.plugin.syncAll());
    this.button(actions, "\u540C\u6B65\u5F53\u524D\u7B14\u8BB0", () => this.plugin.syncActive());
    this.button(actions, "\u8BA4\u9886\u5F53\u524D\u7B14\u8BB0", () => this.plugin.claimActiveNote());
    this.renderPreview(root, this.plugin.lastMappingPreview);
    this.renderConversion(root, this.plugin.lastConversionPreview);
    this.renderReport(root, this.plugin.lastReport);
  }
  renderPreview(root, preview) {
    const section = root.createDiv({ cls: "wiki-sync-preview" });
    section.createEl("h4", { text: "\u6620\u5C04\u9884\u89C8" });
    if (!preview) {
      section.createEl("p", {
        cls: "wiki-sync-muted",
        text: "\u70B9\u51FB\u300C\u6620\u5C04\u9884\u89C8\u300D\u53EA\u8BA1\u7B97\u8DEF\u5F84\u6620\u5C04\uFF0C\u4E0D\u4F1A\u8BBF\u95EE Wiki.js\u3002\u5B8C\u6574 create/update/skip/conflict \u8BA1\u5212\u9700\u8981\u68C0\u67E5\u8FDC\u7AEF\uFF1B\u672A\u68C0\u67E5\u8FDC\u7AEF\u65F6\u4E0D\u80FD\u628A\u6620\u5C04\u547D\u4E2D\u5F53\u4F5C\u53EF\u53D1\u5E03\u3002"
      });
      return;
    }
    section.createEl("p", {
      cls: "wiki-sync-muted",
      text: configStatus(preview)
    });
    if (preview.conflicts.length > 0) {
      const box = section.createDiv({ cls: "wiki-sync-preview-conflicts" });
      box.createEl("div", {
        cls: "wiki-sync-error",
        text: `\u6709 ${preview.conflicts.length} \u7EC4\u7B14\u8BB0\u4F1A\u6620\u5C04\u5230\u540C\u4E00\u7AD9\u70B9\u3001\u8DEF\u5F84\u548C\u8BED\u8A00\uFF0C\u4E0D\u80FD\u4F5C\u4E3A\u53EF\u540C\u6B65\u9879\u3002`
      });
      const list2 = box.createEl("ul", { cls: "wiki-sync-log" });
      for (const conflict of preview.conflicts) {
        const target = [conflict.siteId, conflict.locale, conflict.remotePath].filter(Boolean).join(" / ");
        list2.createEl("li", {
          cls: "wiki-sync-error",
          text: `${target} \u2190 ${conflict.localPaths.join("\uFF0C")}`
        });
      }
    }
    const summary = section.createDiv({ cls: "wiki-sync-summary" });
    summary.createEl("div", {
      text: `\u53EF\u53D1\u5E03 ${preview.items.length} \u7BC7\uFF0C\u51B2\u7A81 ${preview.rows.length - preview.items.length} \u7BC7\uFF0C\u672A\u7EB3\u5165\u6620\u5C04 ${preview.skippedCount} \u7BC7`
    });
    if (preview.rows.length === 0) {
      section.createEl("p", {
        cls: "wiki-sync-muted",
        text: preview.configFound ? "\u6CA1\u6709\u7B14\u8BB0\u843D\u5165\u914D\u7F6E\u7684\u76EE\u5F55\u6216\u89C4\u5219\uFF0C\u4E5F\u6CA1\u6709\u5199 wiki.path / wikiPath \u7684\u7B14\u8BB0\u3002" : "\u6CA1\u6709\u5199 wiki.path \u6216 wikiPath \u7684\u7B14\u8BB0\u3002\u53EF\u5728\u5E93\u6839\u76EE\u5F55\u6DFB\u52A0 .wiki-sync/config.yaml \u6765\u6620\u5C04\u6574\u4E2A\u6587\u4EF6\u5939\u3002"
      });
      return;
    }
    if (preview.items.length > 0) {
      const plan = section.createDiv({ cls: "wiki-sync-execution-plan" });
      plan.createEl("div", { cls: "wiki-sync-muted", text: "\u672C\u6B21\u5C06\u6267\u884C" });
      const list2 = plan.createEl("ul", { cls: "wiki-sync-log" });
      for (const row of preview.items) {
        const site = [row.siteId, row.locale, row.remotePath].filter(Boolean).join(" / ");
        list2.createEl("li", { text: `${row.localPath} \u2192 ${site}` });
      }
    }
    const table = section.createEl("table", { cls: "wiki-sync-preview-table" });
    const head = table.createEl("thead").createEl("tr");
    for (const column of ["\u672C\u5730\u8DEF\u5F84", "Wiki \u8DEF\u5F84", "\u7248\u672C", "\u8BED\u8A00", "\u6765\u6E90"]) {
      head.createEl("th", { text: column });
    }
    const body = table.createEl("tbody");
    for (const row of preview.rows) {
      const alert = row.status === "conflict" || row.status === "invalid";
      const tr = body.createEl("tr", { cls: alert ? "wiki-sync-preview-conflict" : void 0 });
      tr.createEl("td", { text: row.localPath });
      tr.createEl("td", { text: row.remotePath });
      tr.createEl("td", { text: row.version || "\u2014" });
      tr.createEl("td", { text: row.locale || "\u2014" });
      const source = mappingSourceLabel(row.source);
      const statusLabel = row.status === "conflict" ? "\u51B2\u7A81" : row.status === "invalid" ? row.message || "\u65E0\u6548" : "";
      tr.createEl("td", {
        text: statusLabel ? `${source} \xB7 ${statusLabel}` : source
      });
    }
  }
  renderConversion(root, preview) {
    const section = root.createDiv({ cls: "wiki-sync-preview wiki-sync-conversion-preview" });
    section.createEl("h4", { text: "Markdown \u8F6C\u6362\u9884\u89C8" });
    if (!preview) {
      section.createEl("p", {
        cls: "wiki-sync-muted",
        text: "\u70B9\u51FB\u300CMarkdown \u8F6C\u6362\u9884\u89C8\u300D\u53EF\u5728\u672C\u5730\u67E5\u770B\u94FE\u63A5\u3001\u5D4C\u5165\u548C\u9644\u4EF6\u8F6C\u6362\u7ED3\u679C\uFF0C\u4E0D\u4F1A\u4E0A\u4F20\u6216\u8BBF\u95EE Wiki.js\u3002"
      });
      return;
    }
    const blocked = preview.items.filter((item) => item.errors.length).length;
    const warned = preview.items.filter((item) => item.warnings.length).length;
    section.createEl("p", {
      cls: "wiki-sync-muted",
      text: `\u5DF2\u9884\u89C8 ${preview.items.length} \u7BC7\u7B14\u8BB0\u3002${blocked ? `\u5176\u4E2D ${blocked} \u7BC7\u5B58\u5728\u4F1A\u963B\u6B62\u53D1\u5E03\u7684\u9644\u4EF6\u95EE\u9898\u3002` : ""}${warned ? ` ${warned} \u7BC7\u6709\u63D0\u793A\u3002` : ""}`.trim()
    });
    if (!preview.items.length) {
      section.createEl("p", { cls: "wiki-sync-muted", text: "\u5E93\u91CC\u6CA1\u6709 Markdown \u7B14\u8BB0\u3002" });
      return;
    }
    for (const item of preview.items) {
      const row = section.createDiv({ cls: "wiki-sync-conversion-item" });
      const heading2 = row.createDiv({ cls: "wiki-sync-conversion-heading" });
      heading2.createEl("strong", { text: item.localPath });
      heading2.createSpan({
        cls: item.errors.length ? "wiki-sync-error" : item.warnings.length ? "wiki-sync-muted" : "wiki-sync-muted",
        text: item.errors.length ? "\u4F1A\u963B\u6B62\u53D1\u5E03" : item.warnings.length ? "\u6709\u63D0\u793A" : "\u53EF\u8F6C\u6362"
      });
      for (const error of item.errors) {
        row.createEl("p", { cls: "wiki-sync-error", text: error });
      }
      for (const warning of item.warnings) {
        row.createEl("p", { cls: "wiki-sync-muted", text: warning });
      }
      row.createEl("pre", { cls: "wiki-sync-preview-markdown", text: item.markdown });
    }
  }
  renderReport(root, report) {
    root.createEl("h4", { text: "\u540C\u6B65\u7ED3\u679C" });
    if (this.plugin.lastOperator) {
      root.createEl("p", {
        cls: "wiki-sync-muted",
        text: `\u4E0A\u6B21\u8BC6\u522B\u7528\u6237\uFF08\u4EC5\u4F9B\u5C55\u793A\uFF0C\u4E0D\u4F1A\u5F53\u4F5C\u672C\u6B21\u5BA1\u8BA1\u8EAB\u4EFD\uFF09\uFF1A${this.plugin.lastOperator.name}`
      });
    }
    if (!report) {
      root.createEl("p", {
        cls: "wiki-sync-muted",
        text: "\u8FD8\u6CA1\u6709\u540C\u6B65\u3002\u5199\u4E86 wikiPath / wiki.path \u7684\u7B14\u8BB0\uFF0C\u4EE5\u53CA\u547D\u4E2D\u76EE\u5F55\u6620\u5C04\u6216\u89C4\u5219\u7684\u7B14\u8BB0\u4F1A\u88AB\u63A8\u9001\u3002\u82E5\u56E0\u65E0\u57FA\u7EBF\u88AB adopt \u62E6\u4F4F\uFF0C\u53EF\u7528\u300C\u8BA4\u9886\u5F53\u524D\u7B14\u8BB0\u300D\u5EFA\u7ACB\u672C\u673A\u57FA\u7EBF\u3002"
      });
      return;
    }
    const summary = root.createDiv({ cls: "wiki-sync-summary" });
    summary.createEl("div", {
      text: `\u65B0\u5EFA ${report.created}\uFF0C\u66F4\u65B0 ${report.updated}\uFF0C\u672A\u53D8\u5316 ${report.skipped}\uFF0C\u51B2\u7A81 ${report.conflicts}\uFF0C\u8FDC\u7AEF\u5DF2\u6539 ${report.remoteChanged}\uFF0C\u672A\u8986\u76D6 ${report.adopted}\uFF0C\u5931\u8D25 ${report.failed}`
    });
    const operatorLine = report.operatorVerified && report.operator ? ` \xB7 \u64CD\u4F5C\u8005 ${report.operator.name}\uFF08whoami \u5DF2\u786E\u8BA4\uFF09` : " \xB7 \u672C\u6B21\u672A\u80FD\u786E\u8BA4\u64CD\u4F5C\u8005\uFF0C\u672A\u6CBF\u7528\u4E0A\u6B21\u8BC6\u522B\u7528\u6237";
    summary.createEl("div", {
      cls: "wiki-sync-muted",
      text: `\u672A\u8BBE\u7F6E\u8DEF\u5F84\u800C\u8DF3\u8FC7 ${report.ignored} \u7BC7 \xB7 ${new Date(report.finishedAt).toLocaleString()}${operatorLine}`
    });
    const list2 = root.createEl("ul", { cls: "wiki-sync-log" });
    for (const item of report.items) {
      const line = list2.createEl("li", {
        cls: isAlert(item.action) ? "wiki-sync-error" : void 0,
        text: `${label(item.action)} ${item.localPath}${item.message ? `\uFF1A${item.message}` : ""}`
      });
      if (item.action === "skipped") line.addClass("wiki-sync-muted");
    }
  }
  button(parent, text, onClick) {
    new import_obsidian8.ButtonComponent(parent).setButtonText(text).onClick(onClick);
  }
};
function isAlert(action) {
  return action === "error" || action === "conflict" || action === "remote-changed" || action === "adopted";
}
function configStatus(preview) {
  if (preview.configError) {
    const path = preview.configPath ?? ".wiki-sync/config.yaml";
    return `\u914D\u7F6E ${path} \u65E0\u6CD5\u4F7F\u7528\uFF1A${preview.configError}\u3002\u5F53\u524D\u6309\u9ED8\u8BA4\u89C4\u5219\u9884\u89C8\u5199\u4E86\u663E\u5F0F\u8DEF\u5F84\u7684\u7B14\u8BB0\u3002`;
  }
  if (preview.configFound && preview.configPath) {
    return `\u5DF2\u52A0\u8F7D\u5E93\u5185 ${preview.configPath}\uFF0C\u9884\u89C8\u4EC5\u5728\u672C\u5730\u8BA1\u7B97\u3002`;
  }
  return "\u672A\u627E\u5230 .wiki-sync/config.yaml\uFF0C\u4EC5\u9884\u89C8\u5199\u4E86 wiki.path \u6216 wikiPath \u7684\u7B14\u8BB0\u3002";
}
function label(action) {
  switch (action) {
    case "created":
      return "\u65B0\u5EFA";
    case "updated":
      return "\u66F4\u65B0";
    case "skipped":
      return "\u8DF3\u8FC7";
    case "conflict":
      return "\u51B2\u7A81";
    case "remote-changed":
      return "\u8FDC\u7AEF\u5DF2\u6539";
    case "adopted":
      return "\u672A\u8986\u76D6";
    case "error":
      return "\u5931\u8D25";
  }
}

// src/ui/version-view.ts
var import_obsidian10 = require("obsidian");

// src/ui/form-modal.ts
var import_obsidian9 = require("obsidian");
var FormModal = class extends import_obsidian9.Modal {
  constructor(app, titleText, fields, onSubmit) {
    super(app);
    this.titleText = titleText;
    this.fields = fields;
    this.onSubmit = onSubmit;
    this.values = Object.fromEntries(
      fields.map((field) => [field.key, field.type === "toggle" ? field.value === "true" || field.value === "1" : field.value ?? ""])
    );
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl("h3", { text: this.titleText });
    for (const field of this.fields) {
      const setting = new import_obsidian9.Setting(contentEl).setName(field.label);
      if (field.type === "toggle") {
        setting.addToggle((toggle) => {
          toggle.setValue(Boolean(this.values[field.key]));
          toggle.onChange((value) => {
            this.values[field.key] = value;
          });
        });
      } else {
        setting.addText((text) => {
          text.setPlaceholder(field.placeholder ?? "");
          text.setValue(String(this.values[field.key] ?? ""));
          text.onChange((value) => {
            this.values[field.key] = value;
          });
        });
      }
    }
    new import_obsidian9.Setting(contentEl).addButton((button) => {
      button.setButtonText("\u53D6\u6D88").onClick(() => this.close());
    }).addButton((button) => {
      button.setCta().setButtonText("\u786E\u5B9A").onClick(() => {
        void Promise.resolve(this.onSubmit(this.values)).then(() => this.close()).catch((error) => {
          new import_obsidian9.Notice(error instanceof Error ? error.message : String(error));
        });
      });
    });
  }
  onClose() {
    this.contentEl.empty();
  }
};

// src/ui/version-view.ts
var VERSION_VIEW_TYPE = "wiki-sync-versions-view";
var STATUS_LABEL = {
  draft: "\u8349\u7A3F",
  active: "\u73B0\u884C",
  maintenance: "\u7EF4\u62A4",
  deprecated: "\u5F03\u7528",
  archived: "\u5F52\u6863"
};
var VersionView = class extends import_obsidian10.ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
  }
  getViewType() {
    return VERSION_VIEW_TYPE;
  }
  getDisplayText() {
    return "Wiki.js \u7248\u672C\u7BA1\u7406";
  }
  getIcon() {
    return "layers";
  }
  async onOpen() {
    await this.plugin.refreshDocuments();
    this.render();
  }
  render() {
    const root = this.contentEl;
    root.empty();
    root.addClass("wiki-sync-view");
    root.addClass("wiki-sync-version-view");
    root.createEl("h3", { text: "\u6280\u672F\u7248\u672C\u4E0E\u591A\u8BED\u8A00" });
    root.createEl("p", {
      cls: "wiki-sync-muted",
      text: "\u6587\u6863\u6E05\u5355\u4FDD\u5B58\u5728\u5E93\u5185 .wiki-sync/documents/\uFF0C\u6309\u7248\u672C\u548C Wiki.js \u8BED\u8A00\u7BA1\u7406\u3002\u5F52\u6863\u4E0D\u4F1A\u5220\u9664\u5386\u53F2\u5185\u5BB9\uFF1B\u8BBE\u4E3A\u9ED8\u8BA4\u7248\u672C\u53EA\u4F1A\u5728\u53D1\u5E03\u6210\u529F\u540E\u751F\u6548\u3002\u63A8\u8350\u6D41\u7A0B\u662F\uFF1A\u672C\u5730\u9884\u89C8 \u2192 \u4E2A\u4EBA\u4EE4\u724C\u63A8\u9001\u5230 Wiki.js \u8349\u7A3F \u2192 \u5BA1\u6838 \u2192 \u53D1\u5E03\u3002Git / PR \u53EA\u662F\u53EF\u9009\u6269\u5C55\uFF0C\u4E0D\u662F\u53D1\u5E03\u7684\u552F\u4E00\u8DEF\u5F84\u3002"
    });
    const actions = root.createDiv({ cls: "wiki-sync-actions" });
    this.button(actions, "\u5237\u65B0", () => this.plugin.refreshDocuments().then(() => this.render()));
    this.button(actions, "\u65B0\u5EFA\u6587\u6863\u96C6", () => this.promptCreateDocument());
    this.button(actions, "\u65B0\u5EFA\u7248\u672C", () => this.promptCreateVersion());
    this.button(actions, "\u590D\u5236\u7248\u672C", () => this.promptCopyVersion());
    const manifests = this.plugin.documentManifests;
    if (manifests.length === 0) {
      root.createEl("p", {
        cls: "wiki-sync-muted",
        text: "\u8FD8\u6CA1\u6709\u6587\u6863\u6E05\u5355\u3002\u53EF\u4EE5\u65B0\u5EFA\u4E00\u4E2A\u6587\u6863\u96C6\uFF0C\u6216\u5728 .wiki-sync/documents/ \u4E0B\u6DFB\u52A0 YAML\u3002"
      });
      this.renderOutcome(root, this.plugin.lastVersionOutcome);
      return;
    }
    for (const loaded of manifests) {
      this.renderDocument(root, loaded);
    }
    this.renderOutcome(root, this.plugin.lastVersionOutcome);
  }
  renderDocument(root, loaded) {
    const manifest = loaded.manifest;
    const section = root.createDiv({ cls: "wiki-sync-document" });
    const heading2 = section.createDiv({ cls: "wiki-sync-conversion-heading" });
    heading2.createEl("h4", { text: manifest.title ? `${manifest.title}\uFF08${manifest.documentId}\uFF09` : manifest.documentId });
    heading2.createSpan({
      cls: "wiki-sync-muted",
      text: `\u9ED8\u8BA4\u7248\u672C ${manifest.defaultVersion ?? "\u672A\u8BBE\u7F6E"}${manifest.pendingDefaultVersion && manifest.pendingDefaultVersion !== manifest.defaultVersion ? ` \xB7 \u5F85\u5207\u6362 ${manifest.pendingDefaultVersion}` : ""}`
    });
    section.createEl("p", {
      cls: "wiki-sync-muted",
      text: `\u8BED\u8A00\uFF1A${manifest.locales.join("\u3001") || "\u672A\u8BBE\u7F6E"} \xB7 \u6E90\u8BED\u8A00\uFF1A${manifest.sourceLocale ?? "\u672A\u8BBE\u7F6E"} \xB7 ${loaded.path}`
    });
    if (manifest.versions.length === 0) {
      section.createEl("p", { cls: "wiki-sync-muted", text: "\u8FD8\u6CA1\u6709\u6280\u672F\u7248\u672C\u3002" });
      return;
    }
    for (const version of manifest.versions) {
      const box = section.createDiv({ cls: "wiki-sync-version-card" });
      const title = box.createDiv({ cls: "wiki-sync-conversion-heading" });
      title.createEl("strong", {
        text: `\u7248\u672C ${version.id} \xB7 ${STATUS_LABEL[version.status]}${manifest.defaultVersion === version.id ? " \xB7 \u9ED8\u8BA4" : ""}`
      });
      title.createSpan({
        cls: "wiki-sync-muted",
        text: version.copiedFrom ? `\u590D\u5236\u81EA ${version.copiedFrom}` : `${version.pages.length} \u4E2A\u9875\u9762`
      });
      const table = box.createEl("table", { cls: "wiki-sync-preview-table" });
      const head = table.createEl("thead").createEl("tr");
      for (const column of ["\u8BED\u8A00", "\u53D1\u5E03\u72B6\u6001", "\u7FFB\u8BD1", "\u9875\u9762"]) {
        head.createEl("th", { text: column });
      }
      const body = table.createEl("tbody");
      const locales = unique([...manifest.locales, ...Object.keys(version.locales)]);
      for (const locale of locales) {
        const state = version.locales[locale];
        const pageCount = version.pages.filter((page) => page.locales[locale]).length;
        const tr = body.createEl("tr");
        tr.createEl("td", { text: locale });
        tr.createEl("td", { text: publishLabel(state?.publishStatus) });
        tr.createEl("td", {
          cls: state?.stale ? "wiki-sync-error" : void 0,
          text: state?.stale ? `\u8FC7\u671F${state.sourceLocale ? `\uFF08\u6E90 ${state.sourceLocale}\uFF09` : ""}` : "\u6700\u65B0"
        });
        tr.createEl("td", { text: String(pageCount) });
      }
      const latest = this.plugin.reviewBatches.find(
        (batch) => batch.documentId === manifest.documentId && batch.versionId === version.id
      );
      if (latest) {
        const reviewedAt = latest.reviewedAt ? ` \xB7 \u6279\u51C6\u4E8E ${new Date(latest.reviewedAt).toLocaleString()}` : "";
        box.createEl("p", {
          cls: latest.stale ? "wiki-sync-error" : "wiki-sync-muted",
          text: `\u5BA1\u6838\uFF1A${reviewLabel(latest.status)}${latest.stale ? " \xB7 \u5DF2\u8FC7\u671F\uFF0C\u9700\u91CD\u65B0\u63D0\u4EA4" : ""} \xB7 \u63D0\u4EA4\u4EBA ${latest.requestedBy?.name ?? "\u672A\u77E5"}${latest.reviewedBy ? ` \xB7 \u5BA1\u6838\u4EBA ${latest.reviewedBy.name}` : ""}${reviewedAt}`
        });
        if (latest.stale && latest.staleReason) {
          box.createEl("p", { cls: "wiki-sync-error", text: latest.staleReason });
        }
      }
      const row = box.createDiv({ cls: "wiki-sync-actions" });
      this.button(row, "\u63D0\u4EA4\u5BA1\u6838", () => this.plugin.submitVersionReview(manifest.documentId, version.id));
      if (latest?.status === "pending-review") {
        this.button(row, "\u6279\u51C6", () => this.plugin.decideVersionReview(latest.id, "approved"));
        this.button(row, "\u9A73\u56DE", () => this.plugin.decideVersionReview(latest.id, "rejected"));
      }
      this.button(row, "\u53D1\u5E03\u6B64\u7248\u672C", () => this.promptPublish(manifest, version.id));
      this.button(row, "\u79FB\u9664\u7F3A\u5931\u9875\u9762", () => this.plugin.removeMissingDocumentPages(manifest.documentId, version.id));
      this.button(row, "\u66F4\u6539\u72B6\u6001", () => this.promptStatus(manifest.documentId, version.id, version.status));
    }
  }
  renderOutcome(root, outcome) {
    const section = root.createDiv({ cls: "wiki-sync-preview" });
    section.createEl("h4", { text: "\u7248\u672C\u53D1\u5E03\u7ED3\u679C" });
    if (!outcome) {
      section.createEl("p", {
        cls: "wiki-sync-muted",
        text: "\u8FD8\u6CA1\u6709\u6309\u7248\u672C\u53D1\u5E03\u3002\u53D1\u5E03\u5931\u8D25\u65F6\u4E0D\u4F1A\u63D0\u524D\u5207\u6362\u9ED8\u8BA4\u7248\u672C\u3002"
      });
      return;
    }
    const counts = outcome.counts;
    section.createEl("p", {
      text: `${outcome.documentId} / ${outcome.versionId}\uFF1A${outcome.success ? "\u53D1\u5E03\u6210\u529F" : "\u53D1\u5E03\u672A\u5B8C\u5168\u6210\u529F"}\u3002\u9ED8\u8BA4\u7248\u672C ${outcome.defaultVersion ?? "\u672A\u8BBE\u7F6E"}${outcome.defaultVersionSwitched ? "\uFF08\u5DF2\u5207\u6362\uFF09" : outcome.pendingDefaultVersion ? `\uFF08\u672A\u5207\u6362\uFF0C\u4ECD\u5F85 ${outcome.pendingDefaultVersion}\uFF09` : ""}`
    });
    if (counts) {
      section.createEl("p", {
        cls: "wiki-sync-muted",
        text: `\u9884\u671F ${counts.expected}\uFF0C\u627E\u5230 ${counts.found}\uFF0C\u5C1D\u8BD5 ${counts.attempted}\uFF0C\u6210\u529F ${counts.succeeded}\uFF0C\u5931\u8D25 ${counts.failed}\uFF0C\u7F3A\u5931 ${counts.missing}\uFF0C\u672A\u5C1D\u8BD5 ${counts.notAttempted}`
      });
    }
    if (outcome.missingFiles?.length) {
      section.createEl("p", {
        cls: "wiki-sync-error",
        text: `\u7F3A\u5931\u9875\u9762\uFF1A${outcome.missingFiles.join("\u3001")}`
      });
    }
    const table = section.createEl("table", { cls: "wiki-sync-preview-table" });
    const head = table.createEl("thead").createEl("tr");
    for (const column of ["\u8BED\u8A00", "\u5DF2\u53D1\u5E03", "\u51B2\u7A81", "\u5931\u8D25", "\u72B6\u6001"]) {
      head.createEl("th", { text: column });
    }
    const body = table.createEl("tbody");
    for (const locale of outcome.locales) {
      const tr = body.createEl("tr", { cls: locale.publishStatus === "failed" ? "wiki-sync-preview-conflict" : void 0 });
      tr.createEl("td", { text: locale.locale });
      tr.createEl("td", { text: String(locale.published) });
      tr.createEl("td", { text: String(locale.conflicts) });
      tr.createEl("td", { text: String(locale.failed) });
      tr.createEl("td", { text: `${publishLabel(locale.publishStatus)}${locale.stale ? " \xB7 \u7FFB\u8BD1\u8FC7\u671F" : ""}` });
    }
  }
  promptCreateDocument() {
    new FormModal(this.app, "\u65B0\u5EFA\u6587\u6863\u96C6", [
      { key: "documentId", label: "\u6587\u6863 ID", placeholder: "kotlin" },
      { key: "title", label: "\u6807\u9898", placeholder: "Kotlin" },
      { key: "sourceLocale", label: "\u6E90\u8BED\u8A00", value: "zh-CN" },
      { key: "locales", label: "\u8BED\u8A00\uFF08\u9017\u53F7\u5206\u9694\uFF09", value: "zh-CN, en" }
    ], async (values) => {
      await this.plugin.createDocumentCollection({
        documentId: String(values.documentId ?? ""),
        title: String(values.title ?? ""),
        sourceLocale: String(values.sourceLocale ?? ""),
        locales: String(values.locales ?? "").split(/[,，]/)
      });
      this.render();
    }).open();
  }
  promptCreateVersion() {
    const documentId = this.plugin.documentManifests[0]?.manifest.documentId ?? "";
    new FormModal(this.app, "\u65B0\u5EFA\u7248\u672C", [
      { key: "documentId", label: "\u6587\u6863 ID", value: documentId },
      { key: "versionId", label: "\u65B0\u7248\u672C\u53F7", placeholder: "2.3" },
      { key: "localRoot", label: "\u672C\u5730\u6839\u76EE\u5F55\uFF08\u53EF\u9009\uFF09", placeholder: "docs/kotlin/2.3" },
      { key: "remoteRoot", label: "Wiki \u6839\u8DEF\u5F84\uFF08\u53EF\u9009\uFF09", placeholder: "kotlin/2.3" }
    ], async (values) => {
      await this.plugin.createDocumentVersion(String(values.documentId ?? ""), {
        versionId: String(values.versionId ?? ""),
        localRoot: String(values.localRoot ?? "") || void 0,
        remoteRoot: String(values.remoteRoot ?? "") || void 0
      });
      this.render();
    }).open();
  }
  promptCopyVersion() {
    const first = this.plugin.documentManifests[0]?.manifest;
    new FormModal(this.app, "\u590D\u5236\u7248\u672C", [
      { key: "documentId", label: "\u6587\u6863 ID", value: first?.documentId ?? "" },
      { key: "sourceVersion", label: "\u6E90\u7248\u672C", value: first?.defaultVersion ?? first?.versions[0]?.id ?? "" },
      { key: "targetVersion", label: "\u65B0\u7248\u672C\u53F7", placeholder: "2.3" }
    ], async (values) => {
      await this.plugin.copyDocumentVersion(
        String(values.documentId ?? ""),
        String(values.sourceVersion ?? ""),
        String(values.targetVersion ?? "")
      );
      this.render();
    }).open();
  }
  promptPublish(manifest, versionId) {
    new FormModal(this.app, `\u53D1\u5E03 ${manifest.documentId} ${versionId}`, [
      { key: "locales", label: "\u8BED\u8A00\uFF08\u7559\u7A7A\u8868\u793A\u5168\u90E8\uFF09", placeholder: manifest.locales.join(", ") },
      { key: "setAsDefault", label: "\u6210\u529F\u540E\u8BBE\u4E3A\u9ED8\u8BA4\u7248\u672C", type: "toggle", value: "false" }
    ], async (values) => {
      const locales = String(values.locales ?? "").split(/[,，]/).map((item) => item.trim()).filter(Boolean);
      await this.plugin.publishDocumentVersion(manifest.documentId, versionId, {
        locales: locales.length > 0 ? locales : void 0,
        setAsDefault: Boolean(values.setAsDefault)
      });
      this.render();
    }).open();
  }
  promptStatus(documentId, versionId, current) {
    new FormModal(this.app, `\u66F4\u6539 ${versionId} \u72B6\u6001\uFF08\u5F53\u524D ${STATUS_LABEL[current]}\uFF09`, [
      { key: "status", label: "\u65B0\u72B6\u6001", placeholder: "draft / active / maintenance / deprecated / archived" }
    ], async (values) => {
      await this.plugin.changeVersionStatus(documentId, versionId, String(values.status ?? ""));
      this.render();
    }).open();
  }
  button(parent, text, onClick) {
    new import_obsidian10.ButtonComponent(parent).setButtonText(text).onClick(() => {
      void Promise.resolve(onClick()).catch((error) => {
        new import_obsidian10.Notice(error instanceof Error ? error.message : String(error));
      });
    });
  }
};
function publishLabel(status) {
  switch (status) {
    case "published":
      return "\u5DF2\u53D1\u5E03";
    case "draft":
      return "\u8349\u7A3F";
    case "failed":
      return "\u5931\u8D25";
    default:
      return "\u672A\u53D1\u5E03";
  }
}
function unique(values) {
  return [...new Set(values.filter(Boolean))];
}
function reviewLabel(status) {
  switch (status) {
    case "pending-review":
      return "\u5F85\u5BA1\u6838";
    case "approved":
      return "\u5DF2\u6279\u51C6";
    case "rejected":
      return "\u5DF2\u9A73\u56DE";
    case "published":
      return "\u5DF2\u53D1\u5E03";
    default:
      return status;
  }
}

// src/ui/pull-view.ts
var import_obsidian13 = require("obsidian");

// src/plugin/pull-commands.ts
var import_obsidian12 = require("obsidian");
init_wiki_client();

// src/pull/engine.ts
init_page_catalog();

// src/pull/hash.ts
init_paths();
async function hashPullLocal(markdown) {
  return sha256Text(normalizeText(markdown));
}
async function hashPullRemote(input) {
  return sha256Text(JSON.stringify({
    path: input.path,
    locale: input.locale,
    title: input.title ?? "",
    content: normalizeText(input.content)
  }));
}
function normalizeText(text) {
  return text.replace(/\r\n/g, "\n").replace(/\s+$/u, "");
}
function countAssetLinks(markdown) {
  const matches = markdown.match(/!\[[^\]]*\]\(\s*https?:\/\/[^)]+\)|\[[^\]]*\]\(\s*https?:\/\/[^)]+\.(?:png|jpe?g|gif|webp|svg|pdf|zip)(?:[?#][^)]*)?\)/gi);
  return matches?.length ?? 0;
}

// src/pull/planner.ts
function decidePull(input) {
  const base = {
    siteId: input.siteId,
    remotePageId: input.remotePageId,
    remotePath: input.remotePath,
    locale: input.locale,
    remoteTitle: input.remoteTitle,
    remoteHash: input.remoteHash,
    localPath: input.localPath,
    assetLinkCount: input.assetLinkCount ?? 0
  };
  if (input.pushRecord) {
    return finish(base, {
      action: "error",
      localStatus: input.localExists ? "no-baseline" : "missing",
      remoteStatus: input.remoteReadable ? "unchanged" : "unreadable",
      strategy: "needs-review",
      reason: "push-pull-overlap",
      selected: false
    });
  }
  if (!input.remoteReadable || !input.remoteHash) {
    return finish(base, {
      action: "error",
      localStatus: input.localExists ? "no-baseline" : "missing",
      remoteStatus: "unreadable",
      strategy: "needs-review",
      reason: "remote-content-unreadable",
      selected: false
    });
  }
  if (input.localExists && input.localReadable === false) {
    return finish(base, {
      action: "error",
      localStatus: "unreadable",
      remoteStatus: "changed",
      strategy: "needs-review",
      reason: "local-unreadable",
      selected: false
    });
  }
  if (!input.localExists) {
    return finish(base, {
      action: "create-local",
      localStatus: "missing",
      remoteStatus: "new",
      strategy: "create-file",
      reason: "create-local",
      selected: true
    });
  }
  const record = input.record;
  const samePage = record && record.siteId === input.siteId && record.remotePageId === input.remotePageId && record.locale === input.locale;
  if (!samePage) {
    return finish(base, {
      action: "adopt-conflict",
      localStatus: "no-baseline",
      remoteStatus: "new",
      strategy: "needs-review",
      reason: "adopt-conflict",
      selected: false
    });
  }
  const localChanged = input.localHash !== record.lastPulledLocalHash;
  const remoteChanged = input.remoteHash !== record.lastPulledRemoteHash;
  if (!localChanged && !remoteChanged) {
    return finish(base, {
      action: "skip",
      localStatus: "unchanged",
      remoteStatus: "unchanged",
      strategy: "skip",
      reason: "unchanged",
      selected: false
    });
  }
  if (!localChanged && remoteChanged) {
    return finish(base, {
      action: "update-local",
      localStatus: "unchanged",
      remoteStatus: "changed",
      strategy: "update-file",
      reason: "remote-changed",
      selected: true
    });
  }
  if (localChanged && !remoteChanged) {
    return finish(base, {
      action: "keep-local",
      localStatus: "local-changed",
      remoteStatus: "unchanged",
      strategy: "keep-local",
      reason: "local-changed",
      selected: false
    });
  }
  return finish(base, {
    action: "conflict",
    localStatus: "local-changed",
    remoteStatus: "changed",
    strategy: "needs-review",
    reason: "both-changed",
    selected: false
  });
}
function remoteMissingItem(input) {
  if (!input.inScope) {
    return finish({
      siteId: input.record.siteId,
      remotePageId: input.record.remotePageId,
      remotePath: input.record.remotePath,
      locale: input.record.locale,
      localPath: input.record.localPath,
      remoteHash: input.record.lastPulledRemoteHash
    }, {
      action: "skip",
      localStatus: "unchanged",
      remoteStatus: "unchanged",
      strategy: "skip",
      reason: "out-of-range",
      selected: false
    });
  }
  if (!input.scanComplete) {
    return finish({
      siteId: input.record.siteId,
      remotePageId: input.record.remotePageId,
      remotePath: input.record.remotePath,
      locale: input.record.locale,
      localPath: input.record.localPath,
      remoteHash: input.record.lastPulledRemoteHash
    }, {
      action: "unknown",
      localStatus: "unchanged",
      remoteStatus: "missing",
      strategy: "unknown",
      reason: "scan-incomplete",
      selected: false
    });
  }
  return finish({
    siteId: input.record.siteId,
    remotePageId: input.record.remotePageId,
    remotePath: input.record.remotePath,
    locale: input.record.locale,
    localPath: input.record.localPath,
    remoteHash: input.record.lastPulledRemoteHash
  }, {
    action: "remote-missing",
    localStatus: "unchanged",
    remoteStatus: "missing",
    strategy: "mark-missing",
    reason: "remote-missing",
    selected: false
  });
}
function finish(base, rest) {
  return { ...base, ...rest };
}
function isSafeDefaultSelection(action) {
  return action === "create-local" || action === "update-local";
}

// src/pull/markdown.ts
init_browser();

// src/documents/frontmatter-rewrite.ts
init_browser();
init_identity2();
function splitMarkdownFrontmatter(markdown) {
  const match = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n)?/);
  if (!match) return { data: void 0, body: markdown };
  try {
    const parsed = parse(match[1]);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return { data: parsed, body: markdown.slice(match[0].length) };
    }
  } catch {
    return { data: void 0, body: markdown };
  }
  return { data: void 0, body: markdown.slice(match[0].length) };
}
function applyWikiFrontmatter(markdown, patch) {
  const split = splitMarkdownFrontmatter(markdown);
  const data = { ...split.data ?? {} };
  const wiki = isRecord7(data.wiki) ? { ...data.wiki } : {};
  if (patch.path != null) {
    wiki.path = patch.path;
    if (typeof data.wikiPath === "string") data.wikiPath = patch.path;
  }
  if (patch.locale != null) {
    wiki.locale = patch.locale;
    if (typeof data.wikiLocale === "string") data.wikiLocale = patch.locale;
  }
  if (patch.documentId != null) wiki.documentId = patch.documentId;
  if (patch.version != null) wiki.version = patch.version;
  if (patch.pageKey != null) wiki.pageKey = patch.pageKey;
  if (patch.title != null) wiki.title = patch.title;
  if (patch.description != null) wiki.description = patch.description;
  if (patch.status != null) {
    wiki.status = patch.status;
    if (typeof data.wikiPublishState === "string") data.wikiPublishState = patch.status;
    if (typeof data.wikiStatus === "string") data.wikiStatus = patch.status;
  }
  data.wiki = wiki;
  const body = split.body.replace(/^\r?\n/, "");
  return `---
${stringify3(data).trim()}
---
${body}`;
}
function readWikiMetaFromMarkdown(markdown) {
  return migrateLegacyFrontmatter(splitMarkdownFrontmatter(markdown).data);
}
function isRecord7(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// src/pull/markdown.ts
var PullFrontmatterError = class extends Error {
  constructor(message) {
    super(message);
    this.name = "PullFrontmatterError";
  }
};
function mergePulledMarkdown(input) {
  const remote = splitMarkdownFrontmatter(input.remoteContent.replace(/\r\n/g, "\n"));
  if (looksLikeBrokenFrontmatter(input.remoteContent) && remote.data === void 0 && /^---/.test(input.remoteContent)) {
    if (input.existingMarkdown) {
      throw new PullFrontmatterError("\u8FDC\u7AEF Frontmatter \u65E0\u6CD5\u89E3\u6790\uFF0C\u5DF2\u963B\u6B62\u8986\u76D6\u672C\u5730\u6587\u4EF6");
    }
  }
  let data = {};
  if (input.existingMarkdown) {
    const existing = splitMarkdownFrontmatter(input.existingMarkdown);
    if (/^---/.test(input.existingMarkdown) && existing.data === void 0) {
      throw new PullFrontmatterError("\u672C\u5730 Frontmatter \u65E0\u6CD5\u89E3\u6790\uFF0C\u5DF2\u963B\u6B62\u8986\u76D6");
    }
    if (existing.data) data = { ...existing.data };
  }
  if (remote.data) {
    data = { ...data, ...remote.data };
  }
  const wiki = isRecord8(data.wiki) ? { ...data.wiki } : {};
  wiki.path = input.remotePath;
  wiki.locale = input.locale;
  wiki.pageId = input.remotePageId;
  wiki.siteId = input.siteId;
  if (input.title && !wiki.title) wiki.title = input.title;
  data.wiki = wiki;
  if (typeof data.wikiPath === "string") data.wikiPath = input.remotePath;
  if (typeof data.wikiLocale === "string") data.wikiLocale = input.locale;
  if (input.title && typeof data.title !== "string") data.title = input.title;
  const body = (remote.body || (!remote.data ? input.remoteContent.replace(/\r\n/g, "\n") : "")).replace(/^\n+/, "");
  const markdown = `---
${stringify3(data).trim()}
---
${body}${body.endsWith("\n") ? "" : "\n"}`;
  return {
    markdown,
    assetLinkCount: countAssetLinks(markdown),
    hadExistingFrontmatter: Boolean(remote.data || input.existingMarkdown && splitMarkdownFrontmatter(input.existingMarkdown).data),
    yamlError: false
  };
}
function looksLikeBrokenFrontmatter(text) {
  return /^---\r?\n/.test(text) && !/^---\r?\n[\s\S]*?\r?\n---/.test(text);
}
function isRecord8(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// src/pull/vault.ts
function remoteCopyPath(localPath, at = /* @__PURE__ */ new Date()) {
  const normalized = localPath.replace(/\\/g, "/");
  const stamp = formatStamp(at);
  if (normalized.toLowerCase().endsWith(".md")) {
    return `${normalized.slice(0, -3)}.remote-${stamp}.md`;
  }
  return `${normalized}.remote-${stamp}.md`;
}
async function uniquePath(vault, desired) {
  if (!await vault.exists(desired)) return desired;
  const normalized = desired.replace(/\\/g, "/");
  const md = normalized.toLowerCase().endsWith(".md");
  const base = md ? normalized.slice(0, -3) : normalized;
  for (let i = 2; i < 50; i += 1) {
    const candidate = md ? `${base}-${i}.md` : `${base}-${i}`;
    if (!await vault.exists(candidate)) return candidate;
  }
  throw new Error(`\u65E0\u6CD5\u4E3A\u8FDC\u7AEF\u526F\u672C\u5206\u914D\u6587\u4EF6\u540D\uFF1A${desired}`);
}
function formatStamp(at) {
  const year = at.getFullYear();
  const month = String(at.getMonth() + 1).padStart(2, "0");
  const day = String(at.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

// src/pull/executor.ts
init_browser();
init_version_code();
init_core_bridge();

// src/deletion/plan.ts
init_version_code();
function buildDeletionPlanItem(input) {
  const { state } = input;
  const base = {
    siteId: state.siteId,
    localPath: state.localPath,
    remotePath: state.remotePath,
    remotePageId: state.remotePageId || "",
    locale: state.locale,
    documentId: state.documentId,
    pageKey: state.pageKey,
    versionCode: state.versionCode,
    baselineRemoteHash: state.remoteHash || state.baseHash,
    observedRemoteHash: input.observedRemoteHash ?? void 0
  };
  if (!input.claimed || !state.remotePageId) {
    return finish2(base, "blocked-unclaimed", "\u53EA\u80FD\u5220\u9664\u63D2\u4EF6\u5DF2\u8BA4\u9886\u5E76\u660E\u786E\u6620\u5C04\u7684\u8FDC\u7AEF\u9875\u9762", false);
  }
  if (!state.remotePageId.trim()) {
    return finish2(base, "blocked-missing-remote", "\u7F3A\u5C11\u8FDC\u7AEF Page ID\uFF0C\u62D2\u7EDD\u6309\u8DEF\u5F84\u6A21\u7CCA\u5220\u9664", false);
  }
  const baseline = (state.remoteHash || state.baseHash || "").trim();
  const observed = (input.observedRemoteHash ?? "").trim();
  if (!baseline) {
    return finish2(base, "blocked-missing-hash", "\u7F3A\u5C11\u53EF\u9760\u57FA\u7EBF Hash\uFF0C\u7981\u6B62\u5220\u9664", false);
  }
  if (!observed) {
    return finish2(base, "blocked-missing-hash", "\u672A\u80FD\u8BFB\u53D6\u672C\u6B21\u8FDC\u7AEF Hash\uFF0C\u7981\u6B62\u5220\u9664", false);
  }
  if (observed !== baseline) {
    return finish2(base, "blocked-hash-mismatch", "\u8FDC\u7AEF\u5185\u5BB9\u4E0E\u57FA\u7EBF\u4E0D\u4E00\u81F4\uFF0C\u7981\u6B62\u81EA\u52A8\u5220\u9664\uFF0C\u8BF7\u4EBA\u5DE5\u590D\u6838", false);
  }
  if (state.versionCode || input.remoteVersionCode) {
    const gate = evaluatePushVersionGate({
      localVersion: state.versionCode,
      remoteVersion: input.remoteVersionCode ?? state.versionCode,
      scope: {
        siteId: state.siteId,
        documentId: state.documentId,
        pageKey: state.pageKey,
        locale: state.locale
      }
    });
    if (!gate.ok && (gate.code === "downgrade-blocked" || gate.code === "invalid-local")) {
      return finish2(base, "blocked-version", gate.message, false);
    }
  }
  return finish2(base, "pending-confirm", "\u5DF2\u751F\u6210\u5220\u9664\u9884\u89C8\uFF0C\u7B49\u5F85\u7528\u6237\u786E\u8BA4", true);
}
function finish2(base, status, message, selected) {
  return { ...base, status, message, selected };
}

// src/deletion/execute.ts
init_http_client();
async function executeDeletion(input) {
  const now = input.now ?? Date.now();
  const attempts = (input.previousAttempts ?? 0) + 1;
  const id = `del:${input.plan.siteId}:${input.plan.remotePageId}:${now}`;
  if (!input.plan.selected || input.plan.status !== "pending-confirm") {
    return {
      id,
      plan: { ...input.plan, status: input.plan.status === "pending-confirm" ? "failed" : input.plan.status },
      createdAt: now,
      finishedAt: now,
      lastError: input.plan.message || "\u5220\u9664\u8BA1\u5212\u672A\u5904\u4E8E\u53EF\u786E\u8BA4\u72B6\u6001",
      attempts
    };
  }
  if (input.revalidate) {
    const blocked = compareRevalidate(input.plan, input.revalidate);
    if (blocked) {
      return {
        id,
        plan: { ...input.plan, status: blocked.status, message: blocked.message, selected: false },
        createdAt: now,
        confirmedAt: now,
        finishedAt: now,
        lastError: blocked.message,
        attempts
      };
    }
  }
  try {
    await input.client.deletePage(input.plan.siteId, input.plan.remotePageId);
    const tombstone = makeTombstone(input.plan, now, input.operatorLabel, "deleted");
    return {
      id,
      plan: { ...input.plan, status: "deleted", message: "\u8FDC\u7AEF\u9875\u9762\u5DF2\u5220\u9664\uFF1B\u672C\u5730\u6587\u4EF6\u4FDD\u7559" },
      createdAt: now,
      confirmedAt: now,
      finishedAt: now,
      tombstone,
      attempts
    };
  } catch (error) {
    if (error instanceof WikiHttpError && error.status === 404) {
      const tombstone = makeTombstone(input.plan, now, input.operatorLabel, "already-absent");
      return {
        id,
        plan: { ...input.plan, status: "already-absent", message: "\u8FDC\u7AEF\u9875\u9762\u5DF2\u4E0D\u5B58\u5728\uFF0C\u8BB0\u4E3A\u5E42\u7B49\u6210\u529F" },
        createdAt: now,
        confirmedAt: now,
        finishedAt: now,
        tombstone,
        attempts
      };
    }
    if (input.client.getPage && error instanceof WikiHttpError && (error.status >= 500 || error.status === 0)) {
      const probe = await normalizeProbe(
        input.client.getPage(input.plan.siteId, input.plan.remotePageId)
      );
      if (probe.kind === "not-found") {
        const tombstone = makeTombstone(input.plan, now, input.operatorLabel, "already-absent");
        return {
          id,
          plan: { ...input.plan, status: "already-absent", message: "\u5220\u9664\u7ED3\u679C\u4E0D\u786E\u5B9A\uFF0C\u590D\u67E5\u540E\u8FDC\u7AEF\u5DF2\u4E0D\u5B58\u5728" },
          createdAt: now,
          confirmedAt: now,
          finishedAt: now,
          tombstone,
          attempts
        };
      }
      if (probe.kind === "exists") {
        return {
          id,
          plan: {
            ...input.plan,
            status: "failed",
            message: "\u5220\u9664\u8BF7\u6C42\u5931\u8D25\u4E14\u590D\u67E5\u786E\u8BA4\u8FDC\u7AEF\u9875\u9762\u4ECD\u5B58\u5728"
          },
          createdAt: now,
          confirmedAt: now,
          finishedAt: now,
          lastError: error instanceof Error ? error.message : String(error),
          attempts
        };
      }
      return {
        id,
        plan: {
          ...input.plan,
          status: "outcome-unknown",
          message: `\u5220\u9664\u7ED3\u679C\u4E0D\u786E\u5B9A\uFF1A\u590D\u67E5\u5931\u8D25\uFF08${probe.message}\uFF09`
        },
        createdAt: now,
        confirmedAt: now,
        finishedAt: now,
        lastError: probe.message,
        attempts
      };
    }
    return {
      id,
      plan: { ...input.plan, status: "failed", message: error instanceof Error ? error.message : String(error) },
      createdAt: now,
      confirmedAt: now,
      finishedAt: now,
      lastError: error instanceof Error ? error.message : String(error),
      attempts
    };
  }
}
function compareRevalidate(plan, snap) {
  if (!snap.contentHash || !snap.contentHash.trim()) {
    return { status: "blocked-missing-hash", message: "\u786E\u8BA4\u524D\u590D\u67E5\u672A\u80FD\u8BFB\u53D6\u8FDC\u7AEF Hash\uFF0C\u5DF2\u4E2D\u6B62\u5220\u9664" };
  }
  if (snap.remotePageId !== plan.remotePageId) {
    return { status: "blocked-identity-changed", message: "\u786E\u8BA4\u524D\u8FDC\u7AEF Page ID \u5DF2\u53D8\u5316\uFF0C\u8BF7\u91CD\u65B0\u9884\u89C8" };
  }
  if (snap.remotePath !== plan.remotePath) {
    return { status: "blocked-identity-changed", message: "\u786E\u8BA4\u524D\u8FDC\u7AEF\u8DEF\u5F84\u5DF2\u53D8\u5316\uFF0C\u8BF7\u91CD\u65B0\u9884\u89C8" };
  }
  if (snap.locale !== plan.locale) {
    return { status: "blocked-identity-changed", message: "\u786E\u8BA4\u524D\u8FDC\u7AEF Locale \u5DF2\u53D8\u5316\uFF0C\u8BF7\u91CD\u65B0\u9884\u89C8" };
  }
  if (snap.documentId != null && plan.documentId && snap.documentId !== plan.documentId) {
    return { status: "blocked-identity-changed", message: "\u786E\u8BA4\u524D\u8FDC\u7AEF documentId \u5DF2\u53D8\u5316\uFF0C\u8BF7\u91CD\u65B0\u9884\u89C8" };
  }
  if (snap.pageKey != null && plan.pageKey && snap.pageKey !== plan.pageKey) {
    return { status: "blocked-identity-changed", message: "\u786E\u8BA4\u524D\u8FDC\u7AEF pageKey \u5DF2\u53D8\u5316\uFF0C\u8BF7\u91CD\u65B0\u9884\u89C8" };
  }
  if (snap.versionCode != null && plan.versionCode && String(snap.versionCode).trim() !== "" && String(snap.versionCode) !== plan.versionCode) {
    return { status: "blocked-identity-changed", message: "\u786E\u8BA4\u524D\u8FDC\u7AEF versionCode \u5DF2\u53D8\u5316\uFF0C\u8BF7\u91CD\u65B0\u9884\u89C8" };
  }
  const expected = (plan.observedRemoteHash || plan.baselineRemoteHash || "").trim();
  if (expected && snap.contentHash !== expected) {
    return { status: "blocked-hash-mismatch", message: "\u786E\u8BA4\u524D\u8FDC\u7AEF\u6B63\u6587 Hash \u5DF2\u53D8\u5316\uFF0C\u5DF2\u4E2D\u6B62\u5220\u9664\uFF0C\u8BF7\u91CD\u65B0\u9884\u89C8" };
  }
  return null;
}
async function normalizeProbe(pending) {
  try {
    const value = await pending;
    if (value == null) return { kind: "not-found" };
    if ("kind" in value) return value;
    return { kind: "exists", id: value.id };
  } catch (error) {
    if (error instanceof WikiHttpError && error.status === 404) {
      return { kind: "not-found" };
    }
    return {
      kind: "error",
      message: error instanceof Error ? error.message : String(error),
      status: error instanceof WikiHttpError ? error.status : void 0
    };
  }
}
function makeTombstone(plan, deletedAt, operatorLabel, result) {
  return {
    siteId: plan.siteId,
    remotePageId: plan.remotePageId,
    remotePath: plan.remotePath,
    locale: plan.locale,
    documentId: plan.documentId,
    pageKey: plan.pageKey,
    versionCode: plan.versionCode,
    deletedAt,
    operatorLabel,
    result,
    localPath: plan.localPath
  };
}
function tombstoneKey(siteId, remotePageId) {
  return `${siteId}::${remotePageId}`;
}

// src/deletion/remote-meta.ts
init_browser();
init_version_code();
function extractRemoteVersionCode(content) {
  if (!content) return null;
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(content);
  if (!match) {
    const marker = /<!--\s*wiki-sync:versionCode=([^\s>]+)\s*-->/.exec(content);
    return marker ? normalizeVersionCode(marker[1]) : null;
  }
  try {
    const data = parse(match[1]);
    if (!data || typeof data !== "object") return null;
    const wiki = data.wiki;
    if (wiki && typeof wiki === "object") {
      const nested = wiki.versionCode ?? wiki.version;
      const normalized = normalizeVersionCode(
        typeof nested === "string" || typeof nested === "number" ? String(nested) : null
      );
      if (normalized) return normalized;
    }
    const top = data.versionCode;
    return normalizeVersionCode(typeof top === "string" || typeof top === "number" ? String(top) : null);
  } catch {
    return null;
  }
}
function embedVersionMetadata(markdown, meta) {
  if (!meta.versionCode && !meta.documentId && !meta.pageKey) return markdown;
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(markdown);
  let data = {};
  let body = markdown;
  if (match) {
    try {
      const parsed = parse(match[1]);
      if (parsed && typeof parsed === "object") data = { ...parsed };
    } catch {
      data = {};
    }
    body = markdown.slice(match[0].length);
  }
  const wiki = isRecord9(data.wiki) ? { ...data.wiki } : {};
  if (meta.documentId) wiki.documentId = meta.documentId;
  if (meta.versionCode) {
    wiki.versionCode = meta.versionCode;
    if (wiki.version == null) wiki.version = meta.versionCode;
  }
  if (meta.pageKey) wiki.pageKey = meta.pageKey;
  if (meta.locale) wiki.locale = meta.locale;
  data.wiki = wiki;
  const fm = stringify3(data).trimEnd();
  return `---
${fm}
---
${body.replace(/^\r?\n/, "")}`;
}
function extractRemoteIdentityMeta(content) {
  const versionCode = extractRemoteVersionCode(content);
  if (!content) return { versionCode };
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(content);
  if (!match) return { versionCode };
  try {
    const data = parse(match[1]);
    if (!data || typeof data !== "object") return { versionCode };
    const root = data;
    const wiki = isRecord9(root.wiki) ? root.wiki : {};
    const documentId = asString2(wiki.documentId) ?? asString2(root.documentId);
    const pageKey = asString2(wiki.pageKey) ?? asString2(root.pageKey);
    const locale = asString2(wiki.locale) ?? asString2(root.locale);
    return {
      documentId: documentId || void 0,
      pageKey: pageKey || void 0,
      locale: locale || void 0,
      versionCode
    };
  } catch {
    return { versionCode };
  }
}
function asString2(value) {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return void 0;
}
function isRecord9(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// src/sync/unified-bridge.ts
function findLocalPathCollisions(states) {
  const groups = /* @__PURE__ */ new Map();
  for (const state of Object.values(states)) {
    const key = state.localPath.replace(/\\/g, "/").normalize("NFC").toLowerCase();
    const list2 = groups.get(key) ?? [];
    list2.push(state);
    groups.set(key, list2);
  }
  const collisions = [];
  for (const [pathKey, list2] of groups) {
    if (list2.length < 2) continue;
    const pageKeys = [...new Set(list2.map((item) => item.pageKey))];
    if (pageKeys.length > 1) collisions.push(list2[0]?.localPath || pathKey);
  }
  return collisions;
}
function upsertUnifiedAfterPush(input) {
  const locale = input.identity.locale || "en";
  const pageKey = pageKeyFromIdentity(input.identity);
  const key = documentSyncKey(input.siteId, pageKey, locale, input.identity.documentId, input.identity.version);
  const previous = input.states[key];
  let baseSnapshotId = previous?.baseSnapshotId;
  if (input.baselines && input.baseContent != null) {
    const snap = input.baselines.putSuccess({
      siteId: input.siteId,
      documentId: input.identity.documentId,
      pageKey,
      locale,
      versionCode: input.identity.version,
      contentHash: input.remoteHash || input.localHash,
      content: input.baseContent,
      at: input.at
    });
    baseSnapshotId = snap.id;
  }
  const state = {
    siteId: input.siteId,
    documentId: input.identity.documentId,
    versionCode: input.identity.version,
    locale,
    pageKey,
    localPath: input.localPath,
    remotePath: input.remotePath,
    remotePageId: input.remotePageId,
    baseHash: input.remoteHash || input.localHash,
    localHash: input.localHash,
    remoteHash: input.remoteHash,
    baseSnapshotId,
    lastSyncedAt: input.at ?? Date.now(),
    lastDirection: "push",
    conflictStatus: "none",
    migratedFrom: previous?.migratedFrom
  };
  input.states[key] = state;
  return state;
}
function upsertUnifiedAfterPull(input) {
  const pageKey = input.pageKey || `pull:${input.remotePageId}`;
  const documentId = input.documentId || input.remotePageId;
  const key = documentSyncKey(input.siteId, pageKey, input.locale, documentId, input.versionCode);
  const previous = input.states[key];
  const existingByPath = Object.values(input.states).find(
    (item) => item.localPath.replace(/\\/g, "/").toLowerCase() === input.localPath.replace(/\\/g, "/").toLowerCase() && item.siteId === input.siteId
  );
  const useKey = existingByPath ? documentSyncKey(existingByPath.siteId, existingByPath.pageKey, existingByPath.locale, existingByPath.documentId, existingByPath.versionCode) : key;
  const base = existingByPath || previous;
  let baseSnapshotId = base?.baseSnapshotId;
  if (input.baselines && input.baseContent != null) {
    const snap = input.baselines.putSuccess({
      siteId: input.siteId,
      documentId: base?.documentId || documentId,
      pageKey: base?.pageKey || pageKey,
      locale: input.locale,
      versionCode: base?.versionCode || input.versionCode,
      contentHash: input.remoteHash || input.localHash,
      content: input.baseContent,
      at: input.at
    });
    baseSnapshotId = snap.id;
  }
  const state = {
    siteId: input.siteId,
    documentId: base?.documentId || documentId,
    versionCode: base?.versionCode || input.versionCode,
    locale: input.locale,
    pageKey: base?.pageKey || pageKey,
    localPath: input.localPath,
    remotePath: input.remotePath,
    remotePageId: input.remotePageId,
    baseHash: input.remoteHash || input.localHash,
    localHash: input.localHash,
    remoteHash: input.remoteHash,
    baseSnapshotId,
    lastSyncedAt: input.at ?? Date.now(),
    lastDirection: "pull",
    conflictStatus: "none",
    migratedFrom: base?.migratedFrom === "page-record" || base?.migratedFrom === "both" ? "both" : base?.migratedFrom || "pull-record"
  };
  input.states[useKey] = state;
  if (useKey !== key && input.states[key] && useKey !== key) {
    if (input.states[key]?.migratedFrom === "pull-record") delete input.states[key];
  }
  return state;
}
function markUnifiedConflict(states, localPath, message) {
  const needle = localPath.replace(/\\/g, "/").toLowerCase();
  for (const state of Object.values(states)) {
    if (state.localPath.replace(/\\/g, "/").toLowerCase() !== needle) continue;
    state.conflictStatus = "needs-merge";
    if (message) state.lastError = message;
  }
}
function findUnifiedByLocalPath(states, localPath) {
  const needle = localPath.replace(/\\/g, "/").toLowerCase();
  return Object.values(states).find((item) => item.localPath.replace(/\\/g, "/").toLowerCase() === needle);
}

// src/pull/executor.ts
init_identity2();
async function executePullItem(input) {
  const { item, vault, records } = input;
  const previous = findPullRecord(records, {
    siteId: item.siteId,
    remotePageId: item.remotePageId,
    locale: item.locale,
    localPath: item.localPath
  });
  if (item.action === "skip" || item.action === "unknown") {
    return { localPath: item.localPath, remotePath: item.remotePath, action: "skipped", message: item.reason };
  }
  if (item.action === "keep-local") {
    upsertPullRecord(records, pendingPullRecord({
      previous,
      siteId: item.siteId,
      remotePageId: item.remotePageId,
      remotePath: item.remotePath,
      locale: item.locale,
      localPath: item.localPath,
      status: "local-changed",
      observedRemoteHash: item.remoteHash,
      message: "\u672C\u5730\u6709\u672A\u63A8\u9001\u4FEE\u6539\uFF0C\u672A\u7528\u8FDC\u7AEF\u8986\u76D6"
    }));
    return { localPath: item.localPath, remotePath: item.remotePath, action: "kept", message: "\u5DF2\u4FDD\u7559\u672C\u5730\u4FEE\u6539\uFF0C\u672A\u8986\u76D6" };
  }
  if (item.action === "remote-missing") {
    upsertPullRecord(records, pendingPullRecord({
      previous,
      siteId: item.siteId,
      remotePageId: item.remotePageId,
      remotePath: item.remotePath,
      locale: item.locale,
      localPath: item.localPath,
      status: "remote-missing",
      message: "\u5B8C\u6574\u626B\u63CF\u4E2D\u672A\u627E\u5230\u8BE5\u8FDC\u7AEF\u9875\u9762\uFF0C\u672A\u5220\u9664\u672C\u5730\u6587\u4EF6"
    }));
    return { localPath: item.localPath, remotePath: item.remotePath, action: "remote-missing", message: "\u8FDC\u7AEF\u9875\u9762\u7F3A\u5931\uFF0C\u672C\u5730\u6587\u4EF6\u5DF2\u4FDD\u7559" };
  }
  if (item.action === "error") {
    return { localPath: item.localPath, remotePath: item.remotePath, action: "error", message: reasonMessage(item.reason) };
  }
  const resolution = input.resolution ?? defaultResolution(item.action);
  if (item.action === "conflict" || item.action === "adopt-conflict") {
    if (resolution === "defer" || resolution === "keep-local") {
      upsertPullRecord(records, pendingPullRecord({
        previous,
        siteId: item.siteId,
        remotePageId: item.remotePageId,
        remotePath: item.remotePath,
        locale: item.locale,
        localPath: item.localPath,
        status: "conflict",
        observedRemoteHash: item.remoteHash,
        message: "\u51B2\u7A81\u5C1A\u672A\u5904\u7406"
      }));
      return { localPath: item.localPath, remotePath: item.remotePath, action: resolution === "keep-local" ? "kept" : "conflict", message: resolution === "keep-local" ? "\u5DF2\u4FDD\u7559\u672C\u5730" : "\u5DF2\u6682\u4E0D\u5904\u7406\uFF0C\u4FDD\u6301\u51B2\u7A81" };
    }
    if (resolution === "save-remote-copy") {
      return writeRemoteCopy(input, previous);
    }
    if (resolution === "overwrite-local") {
      if (!input.confirmOverwriteLocal) {
        return { localPath: item.localPath, remotePath: item.remotePath, action: "error", message: "\u7528\u8FDC\u7AEF\u8986\u76D6\u672C\u5730\u9700\u8981\u4E8C\u6B21\u786E\u8BA4" };
      }
      const stale = await assertLocalStillMatchesPlan(input);
      if (stale) return stale;
      return writeLocal(input, previous, "updated");
    }
  }
  if (item.action === "create-local" || item.action === "update-local") {
    const stale = await assertLocalStillMatchesPlan(input);
    if (stale) return stale;
    const existed = await vault.exists(item.localPath);
    return writeLocal(input, previous, existed ? "updated" : "created");
  }
  return { localPath: item.localPath, remotePath: item.remotePath, action: "skipped", message: item.reason };
}
async function assertLocalStillMatchesPlan(input) {
  const { item, vault, records } = input;
  const previous = findPullRecord(records, {
    siteId: item.siteId,
    remotePageId: item.remotePageId,
    locale: item.locale,
    localPath: item.localPath
  });
  const plannedExists = item.plannedLocalExists ?? item.localStatus !== "missing";
  const exists2 = await vault.exists(item.localPath);
  if (item.action === "create-local") {
    if (exists2) {
      const message = "\u9884\u89C8\u540E\u672C\u5730\u5DF2\u51FA\u73B0\u76EE\u6807\u6587\u4EF6\uFF0C\u5DF2\u963B\u6B62\u5199\u5165\u3002\u8BF7\u91CD\u65B0\u626B\u63CF\u5E76\u9884\u89C8\u3002";
      upsertPullRecord(records, pendingPullRecord({
        previous,
        siteId: item.siteId,
        remotePageId: item.remotePageId,
        remotePath: item.remotePath,
        locale: item.locale,
        localPath: item.localPath,
        status: "error",
        observedRemoteHash: item.remoteHash,
        message
      }));
      return { localPath: item.localPath, remotePath: item.remotePath, action: "error", message };
    }
    return null;
  }
  if (!plannedExists && exists2) {
    const message = "\u9884\u89C8\u540E\u672C\u5730\u6587\u4EF6\u72B6\u6001\u5DF2\u53D8\u5316\uFF08\u8BA1\u5212\u4E2D\u4E0D\u5B58\u5728\uFF09\uFF0C\u5DF2\u963B\u6B62\u5199\u5165\u3002\u8BF7\u91CD\u65B0\u626B\u63CF\u5E76\u9884\u89C8\u3002";
    upsertPullRecord(records, pendingPullRecord({
      previous,
      siteId: item.siteId,
      remotePageId: item.remotePageId,
      remotePath: item.remotePath,
      locale: item.locale,
      localPath: item.localPath,
      status: "conflict",
      observedRemoteHash: item.remoteHash,
      message
    }));
    return { localPath: item.localPath, remotePath: item.remotePath, action: "error", message };
  }
  if (plannedExists && !exists2) {
    const message = "\u9884\u89C8\u540E\u672C\u5730\u76EE\u6807\u6587\u4EF6\u5DF2\u6D88\u5931\uFF0C\u5DF2\u963B\u6B62\u5199\u5165\u3002\u8BF7\u91CD\u65B0\u626B\u63CF\u5E76\u9884\u89C8\u3002";
    upsertPullRecord(records, pendingPullRecord({
      previous,
      siteId: item.siteId,
      remotePageId: item.remotePageId,
      remotePath: item.remotePath,
      locale: item.locale,
      localPath: item.localPath,
      status: "error",
      observedRemoteHash: item.remoteHash,
      message
    }));
    return { localPath: item.localPath, remotePath: item.remotePath, action: "error", message };
  }
  if (plannedExists && exists2) {
    let currentHash;
    try {
      currentHash = await hashPullLocal(await vault.read(item.localPath));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { localPath: item.localPath, remotePath: item.remotePath, action: "error", message: `\u672C\u5730\u6587\u4EF6\u65E0\u6CD5\u8BFB\u53D6\uFF1A${message}` };
    }
    if (item.plannedLocalHash && currentHash !== item.plannedLocalHash) {
      const message = "\u9884\u89C8\u540E\u672C\u5730\u6587\u4EF6\u5185\u5BB9\u5DF2\u53D8\u5316\uFF0C\u5DF2\u963B\u6B62\u8986\u76D6\u3002\u8BF7\u91CD\u65B0\u626B\u63CF\u5E76\u9884\u89C8\u3002";
      upsertPullRecord(records, pendingPullRecord({
        previous,
        siteId: item.siteId,
        remotePageId: item.remotePageId,
        remotePath: item.remotePath,
        locale: item.locale,
        localPath: item.localPath,
        status: "conflict",
        observedRemoteHash: item.remoteHash,
        message
      }));
      return { localPath: item.localPath, remotePath: item.remotePath, action: "error", message };
    }
  }
  return null;
}
async function writeLocal(input, previous, action) {
  const { item, vault, records } = input;
  try {
    const existing = await vault.exists(item.localPath) ? await vault.read(item.localPath) : void 0;
    if (existing) {
      const fmMatch = /^---\r?\n([\s\S]*?)\r?\n---/.exec(existing);
      let fm = {};
      if (fmMatch) {
        try {
          const parsed = parse(fmMatch[1]);
          if (parsed && typeof parsed === "object") fm = parsed;
        } catch {
        }
      }
      const meta = migrateLegacyFrontmatter(fm);
      const localVersion = normalizeVersionCode(meta.versionCode) || normalizeVersionCode(meta.version);
      const remoteVersion = extractRemoteVersionCode(input.remoteContent);
      const documentId = meta.documentId || `path:` + item.remotePath;
      const pageKey = meta.pageKey || documentId + "/" + (localVersion || "1.0.0") + "/" + item.locale;
      const remoteIdentity = extractRemoteIdentityMeta(input.remoteContent);
      const remoteScope = remoteIdentity.documentId || remoteIdentity.pageKey || remoteIdentity.locale ? {
        siteId: item.siteId,
        documentId: remoteIdentity.documentId || documentId,
        pageKey: remoteIdentity.pageKey || pageKey,
        locale: remoteIdentity.locale || item.locale
      } : void 0;
      const gate = guardPullVersion({
        mode: normalizeSyncCoreMode(input.syncCoreMode),
        localVersion,
        remoteVersion: remoteIdentity.versionCode ?? remoteVersion,
        localFileExists: true,
        scope: {
          siteId: item.siteId,
          documentId,
          pageKey,
          locale: item.locale
        },
        remoteScope
      });
      if (!gate.ok) {
        upsertPullRecord(records, pendingPullRecord({
          previous,
          siteId: item.siteId,
          remotePageId: item.remotePageId,
          remotePath: item.remotePath,
          locale: item.locale,
          localPath: item.localPath,
          status: "conflict",
          observedRemoteHash: item.remoteHash,
          message: gate.message
        }));
        return { localPath: item.localPath, remotePath: item.remotePath, action: "error", message: gate.message };
      }
    }
    const merged = mergePulledMarkdown({
      remoteContent: input.remoteContent,
      existingMarkdown: existing,
      remotePath: item.remotePath,
      locale: item.locale,
      remotePageId: item.remotePageId,
      siteId: item.siteId,
      title: item.remoteTitle
    });
    await vault.write(item.localPath, merged.markdown);
    const localHash = await hashPullLocal(merged.markdown);
    if (input.documentSyncStates) {
      const remoteIdentity = extractRemoteIdentityMeta(input.remoteContent);
      upsertUnifiedAfterPull({
        states: input.documentSyncStates,
        baselines: input.baselineStore,
        siteId: item.siteId,
        remotePageId: item.remotePageId,
        remotePath: item.remotePath,
        locale: item.locale,
        localPath: item.localPath,
        localHash,
        remoteHash: item.remoteHash ?? "",
        baseContent: merged.markdown,
        documentId: remoteIdentity.documentId,
        versionCode: remoteIdentity.versionCode ?? void 0,
        pageKey: remoteIdentity.pageKey
      });
    }
    upsertPullRecord(records, pulledRecord({
      previous,
      siteId: item.siteId,
      remotePageId: item.remotePageId,
      remotePath: item.remotePath,
      locale: item.locale,
      localPath: item.localPath,
      remoteHash: item.remoteHash ?? "",
      localHash,
      at: (input.at ?? /* @__PURE__ */ new Date()).getTime()
    }));
    return {
      localPath: item.localPath,
      remotePath: item.remotePath,
      action,
      message: `${action === "created" ? "\u5DF2\u65B0\u5EFA" : "\u5DF2\u66F4\u65B0"} ${item.localPath}${merged.assetLinkCount ? `\uFF0C\u4FDD\u7559 ${merged.assetLinkCount} \u4E2A\u5916\u94FE\u9644\u4EF6` : ""}`
    };
  } catch (error) {
    const message = error instanceof PullFrontmatterError ? error.message : error instanceof Error ? error.message : String(error);
    upsertPullRecord(records, pendingPullRecord({
      previous,
      siteId: item.siteId,
      remotePageId: item.remotePageId,
      remotePath: item.remotePath,
      locale: item.locale,
      localPath: item.localPath,
      status: "error",
      observedRemoteHash: item.remoteHash,
      message
    }));
    return { localPath: item.localPath, remotePath: item.remotePath, action: "error", message };
  }
}
async function writeRemoteCopy(input, previous) {
  const { item, vault, records } = input;
  const desired = remoteCopyPath(item.localPath, input.at ?? /* @__PURE__ */ new Date());
  const dest = await uniquePath(vault, desired);
  const merged = mergePulledMarkdown({
    remoteContent: input.remoteContent,
    remotePath: item.remotePath,
    locale: item.locale,
    remotePageId: item.remotePageId,
    siteId: item.siteId,
    title: item.remoteTitle
  });
  await vault.write(dest, merged.markdown);
  upsertPullRecord(records, pendingPullRecord({
    previous,
    siteId: item.siteId,
    remotePageId: item.remotePageId,
    remotePath: item.remotePath,
    locale: item.locale,
    localPath: item.localPath,
    status: "conflict",
    observedRemoteHash: item.remoteHash,
    message: `\u5DF2\u53E6\u5B58\u8FDC\u7AEF\u526F\u672C ${dest}\uFF0C\u539F\u6587\u4EF6\u672A\u6539`
  }));
  return { localPath: dest, remotePath: item.remotePath, action: "copied", message: `\u5DF2\u53E6\u5B58\u8FDC\u7AEF\u526F\u672C ${dest}\uFF0C\u539F\u6587\u4EF6\u672A\u6539` };
}
function defaultResolution(action) {
  if (action === "conflict" || action === "adopt-conflict") return "defer";
  return "overwrite-local";
}
function reasonMessage(reason) {
  switch (reason) {
    case "push-pull-overlap":
      return "\u8BE5\u672C\u5730\u8DEF\u5F84\u5DF2\u7531\u63A8\u9001\u6620\u5C04\u7BA1\u7406\uFF0C\u7B2C\u4E00\u9636\u6BB5\u7981\u6B62\u4E0E\u62C9\u53D6\u91CD\u53E0";
    case "remote-content-unreadable":
      return "\u65E0\u6CD5\u8BFB\u53D6\u8FDC\u7AEF\u6B63\u6587\u6E90\u7801\uFF0C\u672A\u5199\u5165\u672C\u5730";
    case "local-unreadable":
      return "\u672C\u5730\u6587\u4EF6\u65E0\u6CD5\u8BFB\u53D6\uFF0C\u672A\u8986\u76D6";
    case "local-path-collision":
      return "\u591A\u4E2A\u8FDC\u7AEF\u9875\u9762\u6620\u5C04\u5230\u540C\u4E00\u672C\u5730\u8DEF\u5F84\uFF0C\u5DF2\u963B\u6B62\u5199\u5165\u3002\u8BF7\u8C03\u6574\u6620\u5C04\u540E\u91CD\u65B0\u626B\u63CF\u3002";
    case "preview-stale-local":
      return "\u9884\u89C8\u540E\u672C\u5730\u6587\u4EF6\u72B6\u6001\u5DF2\u53D8\u5316\uFF0C\u5DF2\u963B\u6B62\u5199\u5165\u3002\u8BF7\u91CD\u65B0\u626B\u63CF\u5E76\u9884\u89C8\u3002";
    case "preview-stale-remote":
      return "\u9884\u89C8\u540E\u8FDC\u7AEF\u9875\u9762\u5185\u5BB9\u6216\u8EAB\u4EFD\u5DF2\u53D8\u5316\uFF0C\u5DF2\u963B\u6B62\u5199\u5165\u3002\u8BF7\u91CD\u65B0\u626B\u63CF\u5E76\u9884\u89C8\u3002";
    default:
      return reason ?? "\u62C9\u53D6\u5931\u8D25";
  }
}

// src/pull/report.ts
function buildPullReport(startedAt, incomplete, items) {
  return {
    startedAt,
    finishedAt: Date.now(),
    created: count2(items, "created"),
    updated: count2(items, "updated"),
    skipped: count2(items, "skipped"),
    kept: count2(items, "kept"),
    conflicts: count2(items, "conflict"),
    copied: count2(items, "copied"),
    remoteMissing: count2(items, "remote-missing"),
    failed: count2(items, "error"),
    incomplete,
    items
  };
}
function count2(items, action) {
  return items.filter((item) => item.action === action).length;
}

// src/pull/engine.ts
var contentKey = (locale, pageId) => `${locale}::${pageId}`;
async function buildPullPlan(ctx) {
  const { request } = ctx;
  if (!request.localRoot.trim()) {
    throw new UnsafePullPathError("\u5FC5\u987B\u6307\u5B9A\u672C\u5730\u6839\u76EE\u5F55\uFF0C\u4E0D\u80FD\u5199\u5165\u5E93\u6839\u76EE\u5F55");
  }
  const locales = request.locales.length > 0 ? request.locales : [];
  if (locales.length === 0) throw new Error("\u8BF7\u81F3\u5C11\u9009\u62E9\u4E00\u79CD\u8BED\u8A00");
  if (request.localeLayout === "single" && locales.length !== 1) {
    throw new Error("single \u8BED\u8A00\u7B56\u7565\u53EA\u5141\u8BB8\u9009\u62E9\u4E00\u79CD Locale");
  }
  const catalog = new PageCatalogApi(ctx.client.http);
  const contents = ctx.contents ?? /* @__PURE__ */ new Map();
  const issues = [];
  const items = [];
  const seen = /* @__PURE__ */ new Set();
  let complete = true;
  for (const locale of locales) {
    ctx.onProgress?.({ phase: "scan", message: `\u6B63\u5728\u626B\u63CF ${locale} / ${request.remoteRoot || "/"}` });
    const scan = await catalog.scan(request.siteId, locale, request.remoteRoot, { signal: ctx.signal });
    if (!scan.complete) complete = false;
    issues.push(...scan.issues.map((issue) => `${locale}: ${issue.message}`));
    const fetched = await fetchContents(ctx, scan, contents);
    issues.push(...fetched.issues);
    if (!fetched.complete) complete = false;
    for (const entry of scan.entries) {
      try {
        const resolved = resolvePullPath({
          remotePath: entry.path,
          remoteRoot: request.remoteRoot,
          localRoot: request.localRoot,
          locale: entry.locale,
          localeLayout: request.localeLayout
        });
        const source = contents.get(contentKey(entry.locale, entry.pageId));
        const remoteReadable = typeof source === "string";
        const remoteHash = remoteReadable ? await hashPullRemote({ path: entry.path, locale: entry.locale, title: entry.title, content: source }) : void 0;
        const localExists = await ctx.vault.exists(resolved.localPath);
        let localHash;
        let localReadable;
        if (localExists) {
          try {
            localHash = await hashPullLocal(await ctx.vault.read(resolved.localPath));
            localReadable = true;
          } catch {
            localReadable = false;
          }
        }
        const item = decidePull({
          siteId: request.siteId,
          remotePageId: entry.pageId,
          remotePath: entry.path,
          locale: entry.locale,
          remoteTitle: entry.title,
          remoteHash,
          remoteReadable,
          localPath: resolved.localPath,
          localExists,
          localHash,
          localReadable,
          record: findPullRecord(ctx.pullRecords, {
            siteId: request.siteId,
            remotePageId: entry.pageId,
            locale: entry.locale,
            localPath: resolved.localPath
          }),
          pushRecord: pushRecordFor(ctx.pushRecords, resolved.localPath),
          assetLinkCount: 0
        });
        item.plannedLocalExists = localExists;
        item.plannedLocalHash = localHash;
        item.selected = isSafeDefaultSelection(item.action);
        items.push(item);
        seen.add(`${entry.locale}::${entry.pageId}`);
      } catch (error) {
        items.push({
          siteId: request.siteId,
          remotePageId: entry.pageId,
          remotePath: entry.path,
          locale: entry.locale,
          localPath: "",
          action: "error",
          localStatus: "missing",
          remoteStatus: "unreadable",
          strategy: "needs-review",
          reason: error instanceof Error ? error.message : String(error),
          selected: false,
          plannedLocalExists: false
        });
      }
    }
  }
  const inferDeletion = complete && issues.every((issue) => !/不完整|权限|取消|失败|上限/.test(issue));
  for (const record of Object.values(ctx.pullRecords)) {
    if (record.siteId !== request.siteId) continue;
    if (!locales.includes(record.locale)) continue;
    if (seen.has(`${record.locale}::${record.remotePageId}`)) continue;
    const inScope = isUnderRoot2(request.remoteRoot, record.remotePath);
    items.push(remoteMissingItem({ record, inScope, scanComplete: inferDeletion && canInferFromIssues(complete, issues) }));
  }
  markLocalPathCollisions(items);
  const plan = {
    builtAt: Date.now(),
    siteId: request.siteId,
    locales,
    remoteRoot: request.remoteRoot,
    localRoot: request.localRoot,
    localeLayout: request.localeLayout,
    mode: request.mode,
    complete,
    items,
    issues
  };
  return { plan, contents, scanComplete: complete };
}
function markLocalPathCollisions(items) {
  const groups = /* @__PURE__ */ new Map();
  for (const item of items) {
    if (!item.localPath) continue;
    if (item.action === "remote-missing" || item.action === "unknown") continue;
    const key = normalizeLocalPathKey(item.localPath);
    const list2 = groups.get(key) ?? [];
    list2.push(item);
    groups.set(key, list2);
  }
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const paths = [...new Set(group.map((item) => `${item.locale}:${item.remotePath}`))].join(", ");
    for (const item of group) {
      item.action = "error";
      item.strategy = "needs-review";
      item.reason = "local-path-collision";
      item.selected = false;
      item.message = `\u51B2\u7A81\u8DEF\u5F84\u6765\u81EA\uFF1A${paths}`;
    }
  }
}
async function executePullPlan(input) {
  const startedAt = Date.now();
  const selected = input.plan.items.filter((item) => item.selected || Boolean(input.resolutions?.[itemKey(item)]));
  const results = [];
  let index = 0;
  for (const item of selected) {
    if (input.signal?.aborted) break;
    input.onProgress?.({ phase: "write", total: selected.length, completed: index, message: item.localPath || item.remotePath });
    if (item.action === "error" && item.reason === "local-path-collision") {
      results.push({
        localPath: item.localPath,
        remotePath: item.remotePath,
        action: "error",
        message: "\u591A\u4E2A\u8FDC\u7AEF\u9875\u9762\u6620\u5C04\u5230\u540C\u4E00\u672C\u5730\u8DEF\u5F84\uFF0C\u5DF2\u963B\u6B62\u5199\u5165\u3002\u8BF7\u8C03\u6574\u6620\u5C04\u540E\u91CD\u65B0\u626B\u63CF\u3002"
      });
      index += 1;
      continue;
    }
    const needsContent = item.action === "create-local" || item.action === "update-local" || (item.action === "conflict" || item.action === "adopt-conflict") && (input.resolutions?.[itemKey(item)]?.resolution === "overwrite-local" || input.resolutions?.[itemKey(item)]?.resolution === "save-remote-copy");
    let source = input.contents.get(contentKey(item.locale, item.remotePageId)) ?? "";
    if (needsContent && input.client) {
      const remoteCheck = await revalidateRemoteContent(input, item);
      if (remoteCheck.error) {
        results.push(remoteCheck.error);
        index += 1;
        continue;
      }
      source = remoteCheck.content;
      input.contents.set(contentKey(item.locale, item.remotePageId), source);
    } else if (needsContent && !source && item.action !== "error") {
      results.push({
        localPath: item.localPath,
        remotePath: item.remotePath,
        action: "error",
        message: "\u627E\u4E0D\u5230\u9884\u89C8\u65F6\u7F13\u5B58\u7684\u8FDC\u7AEF\u6B63\u6587\uFF0C\u8BF7\u91CD\u65B0\u626B\u63CF\u5E76\u9884\u89C8\u3002"
      });
      index += 1;
      continue;
    }
    const resolution = input.resolutions?.[itemKey(item)];
    results.push(await executePullItem({
      item,
      remoteContent: source,
      vault: input.vault,
      records: input.pullRecords,
      resolution: resolution?.resolution,
      confirmOverwriteLocal: resolution?.confirmOverwriteLocal,
      at: input.at,
      documentSyncStates: input.documentSyncStates,
      baselineStore: input.baselineStore
    }));
    index += 1;
  }
  input.onProgress?.({ phase: input.signal?.aborted ? "cancelled" : "done", total: selected.length, completed: results.length });
  return buildPullReport(startedAt, !input.plan.complete || Boolean(input.signal?.aborted), results);
}
async function revalidateRemoteContent(input, item) {
  const client = input.client;
  const previous = findPullRecord(input.pullRecords, {
    siteId: item.siteId,
    remotePageId: item.remotePageId,
    locale: item.locale,
    localPath: item.localPath
  });
  try {
    const page = await client.getPage(item.siteId, item.remotePageId, { locale: item.locale, path: item.remotePath });
    const pageId = String(page.id ?? "");
    const pagePath = String(page.path ?? "").replace(/^\/+/, "");
    const pageLocale = String(page.locale ?? item.locale);
    if (pageId && pageId !== item.remotePageId) {
      return staleRemote(input, item, previous, "\u9884\u89C8\u540E\u8FDC\u7AEF\u9875\u9762 ID \u5DF2\u53D8\u5316\uFF0C\u5DF2\u963B\u6B62\u5199\u5165\u3002\u8BF7\u91CD\u65B0\u626B\u63CF\u5E76\u9884\u89C8\u3002");
    }
    if (pagePath && pagePath !== item.remotePath.replace(/^\/+/, "")) {
      return staleRemote(input, item, previous, "\u9884\u89C8\u540E\u8FDC\u7AEF\u9875\u9762\u8DEF\u5F84\u5DF2\u53D8\u5316\uFF0C\u5DF2\u963B\u6B62\u5199\u5165\u3002\u8BF7\u91CD\u65B0\u626B\u63CF\u5E76\u9884\u89C8\u3002");
    }
    if (page.locale && pageLocale !== item.locale) {
      return staleRemote(input, item, previous, "\u9884\u89C8\u540E\u8FDC\u7AEF\u9875\u9762\u8BED\u8A00\u5DF2\u53D8\u5316\uFF0C\u5DF2\u963B\u6B62\u5199\u5165\u3002\u8BF7\u91CD\u65B0\u626B\u63CF\u5E76\u9884\u89C8\u3002");
    }
    if (typeof page.content !== "string") {
      return staleRemote(input, item, previous, "\u91CD\u65B0\u83B7\u53D6\u8FDC\u7AEF\u9875\u9762\u65F6\u6CA1\u6709 content\uFF0C\u5DF2\u963B\u6B62\u5199\u5165\u3002\u8BF7\u91CD\u65B0\u626B\u63CF\u5E76\u9884\u89C8\u3002");
    }
    const remoteHash = await hashPullRemote({
      path: item.remotePath,
      locale: item.locale,
      title: item.remoteTitle ?? page.title,
      content: page.content
    });
    if (item.remoteHash && remoteHash !== item.remoteHash) {
      return staleRemote(input, item, previous, "\u9884\u89C8\u540E\u8FDC\u7AEF\u9875\u9762\u5185\u5BB9\u5DF2\u53D8\u5316\uFF0C\u5DF2\u963B\u6B62\u5199\u5165\u3002\u8BF7\u91CD\u65B0\u626B\u63CF\u5E76\u9884\u89C8\u3002");
    }
    return { content: page.content };
  } catch (error) {
    const message = `\u91CD\u65B0\u6821\u9A8C\u8FDC\u7AEF\u9875\u9762\u5931\u8D25\uFF1A${error instanceof Error ? error.message : String(error)}`;
    return staleRemote(input, item, previous, message);
  }
}
function staleRemote(input, item, previous, message) {
  upsertPullRecord(input.pullRecords, pendingPullRecord({
    previous,
    siteId: item.siteId,
    remotePageId: item.remotePageId,
    remotePath: item.remotePath,
    locale: item.locale,
    localPath: item.localPath,
    status: "error",
    observedRemoteHash: item.remoteHash,
    message
  }));
  return {
    error: {
      localPath: item.localPath,
      remotePath: item.remotePath,
      action: "error",
      message
    }
  };
}
function itemKey(item) {
  return `${item.locale}::${item.remotePageId}::${item.localPath}`;
}
async function fetchContents(ctx, scan, contents) {
  const issues = [];
  let complete = true;
  const queue = [...scan.entries];
  const workers = Math.max(1, Math.min(ctx.concurrency ?? 3, 8));
  const runWorker = async () => {
    while (queue.length > 0) {
      if (ctx.signal?.aborted) {
        complete = false;
        issues.push("\u8BFB\u53D6\u9875\u9762\u65F6\u4EFB\u52A1\u5DF2\u53D6\u6D88");
        return;
      }
      const entry = queue.shift();
      if (!entry) return;
      ctx.onProgress?.({ phase: "read", message: entry.path, total: scan.entries.length, completed: contents.size });
      try {
        const page = await ctx.client.getPage(ctx.request.siteId, entry.pageId, { locale: entry.locale, path: entry.path });
        if (typeof page.content === "string") {
          contents.set(contentKey(entry.locale, entry.pageId), page.content);
        } else {
          complete = false;
          issues.push(`${entry.path}: \u9875\u9762\u54CD\u5E94\u6CA1\u6709 content\uFF0C\u65E0\u6CD5\u4F5C\u4E3A\u6E90\u7801\u62C9\u53D6`);
        }
      } catch (error) {
        complete = false;
        issues.push(`${entry.path}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  };
  await Promise.all(Array.from({ length: workers }, () => runWorker()));
  return { complete, issues };
}
function pushRecordFor(records, localPath) {
  if (!records) return void 0;
  const key = normalizeLocalPathKey(localPath);
  return records[localPath] ?? Object.values(records).find((record) => normalizeLocalPathKey(record.localPath) === key);
}
function isUnderRoot2(root, path) {
  const remoteRoot = root.replace(/\\/g, "/").replace(/^\/+/, "").replace(/\/+$/, "");
  const remotePath = path.replace(/\\/g, "/").replace(/^\/+/, "").replace(/\/+$/, "");
  if (!remoteRoot) return true;
  return remotePath === remoteRoot || remotePath.startsWith(`${remoteRoot}/`);
}
function canInferFromIssues(complete, issues) {
  return complete && issues.length === 0;
}

// src/pull/v2-execute.ts
init_live_v2_sync();
function itemKey2(item) {
  return `${item.locale}::${item.remotePageId}`;
}
async function executePullPlanPreferV2(input) {
  if (!shouldUseLiveOrchestrator(input.settings) || !input.host.v2BaseStore) {
    return executePullPlan(input);
  }
  const mapperLoad = await loadLivePathMapper(input.host.app, input.settings);
  if ("error" in mapperLoad) {
    return executePullPlan(input);
  }
  const startedAt = Date.now();
  const chosen = input.plan.items.filter(
    (item) => item.selected || Boolean(input.resolutions?.[itemKey2(item)])
  );
  const results = [];
  for (const item of chosen) {
    if (input.signal?.aborted) break;
    const resolution = input.resolutions?.[itemKey2(item)]?.resolution;
    const needsWrite = item.action === "create-local" || item.action === "update-local" || (item.action === "conflict" || item.action === "adopt-conflict") && (resolution === "overwrite-local" || resolution === "save-remote-copy");
    if (!needsWrite) {
      const legacy = await executePullPlan({
        ...input,
        plan: { ...input.plan, items: input.plan.items.map((it) => ({ ...it, selected: it === item })) }
      });
      results.push(...legacy.items);
      continue;
    }
    let source = input.contents.get(itemKey2(item)) ?? "";
    if (!source && input.client) {
      try {
        const page = await input.client.getPage(item.siteId, item.remotePageId, {
          locale: item.locale,
          path: item.remotePath
        });
        source = page.content ?? "";
      } catch (error) {
        results.push({
          localPath: item.localPath,
          remotePath: item.remotePath,
          action: "error",
          message: error instanceof Error ? error.message : String(error)
        });
        continue;
      }
    }
    if (!source) {
      results.push({
        localPath: item.localPath,
        remotePath: item.remotePath,
        action: "error",
        message: "\u627E\u4E0D\u5230\u8FDC\u7AEF\u6B63\u6587"
      });
      continue;
    }
    const pulled = await pullOneViaOrchestrator({
      host: input.host,
      mapper: mapperLoad.mapper,
      siteId: item.siteId,
      remotePath: item.remotePath,
      remoteContent: source,
      title: item.remotePath.split("/").filter(Boolean).pop(),
      locale: item.locale,
      pageId: item.remotePageId
    });
    results.push({
      localPath: pulled.localPath || item.localPath,
      remotePath: item.remotePath,
      action: pulled.ok ? item.action === "create-local" ? "created" : "updated" : "error",
      message: pulled.message,
      code: pulled.ok ? void 0 : pulled.result.code
    });
  }
  return buildPullReport(startedAt, !input.plan.complete || Boolean(input.signal?.aborted), results);
}

// src/ui/pull-preview-modal.ts
var import_obsidian11 = require("obsidian");
var PullPreviewModal = class extends import_obsidian11.Modal {
  constructor(app, plan, onConfirm) {
    super(app);
    this.plan = plan;
    this.onConfirm = onConfirm;
    this.selected = /* @__PURE__ */ new Set();
    this.resolutions = {};
    this.confirmOverwrites = /* @__PURE__ */ new Set();
    for (const item of plan.items) {
      if (item.selected) this.selected.add(itemKey(item));
    }
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl("h3", { text: this.plan.mode === "full" ? "\u5168\u91CF\u62C9\u53D6\u9884\u89C8" : "\u6587\u4EF6\u5939\u62C9\u53D6\u9884\u89C8" });
    contentEl.createEl("p", {
      cls: "wiki-sync-muted",
      text: `${this.plan.siteId} \xB7 ${this.plan.locales.join("\u3001")} \xB7 \u8FDC\u7AEF ${this.plan.remoteRoot || "/"} \u2192 \u672C\u5730 ${this.plan.localRoot}\u3002\u9ED8\u8BA4\u53EA\u52FE\u9009\u5B89\u5168\u7684\u65B0\u5EFA\u548C\u300C\u672C\u5730\u672A\u6539\u3001\u8FDC\u7AEF\u5DF2\u6539\u300D\u7684\u66F4\u65B0\u3002\u51B2\u7A81\u4E0D\u4F1A\u9ED8\u8BA4\u8986\u76D6\u3002`
    });
    if (!this.plan.complete) {
      contentEl.createEl("p", { cls: "wiki-sync-error", text: "\u626B\u63CF\u4E0D\u5B8C\u6574\uFF0C\u4E0D\u4F1A\u628A\u7F3A\u5931\u9875\u9762\u63A8\u65AD\u4E3A\u8FDC\u7AEF\u5DF2\u5220\u9664\u3002" });
    }
    if (this.plan.issues.length > 0) {
      const list2 = contentEl.createEl("ul", { cls: "wiki-sync-log" });
      for (const issue of this.plan.issues) list2.createEl("li", { text: issue });
    }
    const table = contentEl.createEl("table", { cls: "wiki-sync-preview-table" });
    const head = table.createEl("thead").createEl("tr");
    for (const col of ["\u9009\u62E9", "\u8FDC\u7AEF", "\u672C\u5730", "\u52A8\u4F5C", "\u5904\u7406"]) {
      head.createEl("th", { text: col });
    }
    const body = table.createEl("tbody");
    for (const item of this.plan.items) {
      const key = itemKey(item);
      const tr = body.createEl("tr");
      const checkCell = tr.createEl("td");
      const box = checkCell.createEl("input");
      box.type = "checkbox";
      box.checked = this.selected.has(key);
      box.onchange = () => {
        if (box.checked) this.selected.add(key);
        else this.selected.delete(key);
      };
      tr.createEl("td", { text: `${item.remotePath} (${item.locale})` });
      tr.createEl("td", { text: item.localPath || "\uFF08\u65E0\u6CD5\u6620\u5C04\uFF09" });
      tr.createEl("td", { text: actionLabel(item) });
      const actionCell = tr.createEl("td");
      if (item.action === "conflict" || item.action === "adopt-conflict") {
        new import_obsidian11.Setting(actionCell).addDropdown((dropdown) => {
          dropdown.addOption("defer", "\u6682\u4E0D\u5904\u7406");
          dropdown.addOption("keep-local", "\u4FDD\u7559\u672C\u5730");
          dropdown.addOption("save-remote-copy", "\u53E6\u5B58\u8FDC\u7AEF\u526F\u672C");
          dropdown.addOption("overwrite-local", "\u7528\u8FDC\u7AEF\u8986\u76D6\u672C\u5730");
          dropdown.setValue(this.resolutions[key]?.resolution ?? "defer");
          dropdown.onChange((value) => {
            this.resolutions[key] = {
              resolution: value,
              confirmOverwriteLocal: this.confirmOverwrites.has(key)
            };
            if (value === "overwrite-local") this.selected.add(key);
          });
        }).addToggle((toggle) => {
          toggle.setTooltip("\u786E\u8BA4\u7528\u8FDC\u7AEF\u8986\u76D6\u672C\u5730");
          toggle.setValue(this.confirmOverwrites.has(key));
          toggle.onChange((value) => {
            if (value) this.confirmOverwrites.add(key);
            else this.confirmOverwrites.delete(key);
            const current = this.resolutions[key]?.resolution ?? "defer";
            this.resolutions[key] = { resolution: current, confirmOverwriteLocal: value };
          });
        });
      } else {
        actionCell.createEl("span", { cls: "wiki-sync-muted", text: item.strategy });
      }
    }
    const actions = contentEl.createDiv({ cls: "wiki-sync-actions" });
    new import_obsidian11.Setting(actions).addButton((button) => {
      button.setButtonText("\u53D6\u6D88").onClick(() => this.close());
    }).addButton((button) => {
      button.setButtonText("\u786E\u8BA4\u62C9\u53D6").setCta().onClick(() => {
        void this.confirm();
      });
    });
  }
  async confirm() {
    try {
      const resolutions = { ...this.resolutions };
      for (const key of this.confirmOverwrites) {
        const current = resolutions[key];
        if (current) resolutions[key] = { ...current, confirmOverwriteLocal: true };
      }
      await this.onConfirm({ selectedKeys: [...this.selected], resolutions });
      this.close();
    } catch (error) {
      new import_obsidian11.Notice(error instanceof Error ? error.message : String(error));
    }
  }
  onClose() {
    this.contentEl.empty();
  }
};
function actionLabel(item) {
  switch (item.action) {
    case "create-local":
      return "\u65B0\u5EFA\u672C\u5730\u6587\u4EF6";
    case "update-local":
      return "\u66F4\u65B0\u672C\u5730\u6587\u4EF6";
    case "keep-local":
      return "\u4FDD\u7559\u672C\u5730";
    case "skip":
      return "\u8DF3\u8FC7";
    case "conflict":
      return "\u53CC\u7AEF\u90FD\u6709\u4FEE\u6539";
    case "adopt-conflict":
      return "\u76EE\u6807\u5DF2\u5B58\u5728\uFF0C\u65E0\u62C9\u53D6\u57FA\u7EBF";
    case "remote-missing":
      return "\u8FDC\u7AEF\u7F3A\u5931\uFF08\u4E0D\u5220\u9664\u672C\u5730\uFF09";
    case "unknown":
      return "\u626B\u63CF\u4E0D\u5B8C\u6574\uFF0C\u672A\u63A8\u65AD\u5220\u9664";
    default:
      return item.reason ?? "\u5931\u8D25";
  }
}

// src/plugin/pull-commands.ts
async function previewPull(plugin, request) {
  plugin.assertConfigured();
  if (plugin.pulling || plugin.syncing) throw new Error("\u5DF2\u6709\u540C\u6B65\u6216\u62C9\u53D6\u4EFB\u52A1\u6B63\u5728\u8FDB\u884C");
  const notice = new import_obsidian12.Notice("\u6B63\u5728\u626B\u63CF Wiki.js \u5E76\u751F\u6210\u62C9\u53D6\u8BA1\u5212\u2026", 0);
  plugin.pulling = true;
  try {
    const client = new WikiJsClient(plugin.settings.baseUrl, plugin.settings.apiToken);
    const site = await client.getSite(request.siteId.trim() || plugin.settings.siteId.trim() || "current");
    const built = await buildPullPlan({
      client,
      vault: obsPullVault(plugin.app),
      pullRecords: plugin.pullRecords,
      pushRecords: plugin.records,
      request: { ...request, siteId: site.id }
    });
    plugin.lastPullPlan = built.plan;
    plugin.lastPullContents = built.contents;
    plugin.refreshView();
    notice.hide();
    new import_obsidian12.Notice(`\u5DF2\u751F\u6210\u62C9\u53D6\u8BA1\u5212\uFF1A${built.plan.items.length} \u9879${built.plan.complete ? "" : "\uFF08\u626B\u63CF\u4E0D\u5B8C\u6574\uFF09"}`);
    return built.plan;
  } catch (error) {
    notice.hide();
    throw error;
  } finally {
    plugin.pulling = false;
  }
}
async function runSelectedPull(plugin, plan) {
  if (!plugin.lastPullContents) throw new Error("\u627E\u4E0D\u5230\u62C9\u53D6\u9884\u89C8\u7684\u9875\u9762\u6E90\u7801\uFF0C\u8BF7\u91CD\u65B0\u626B\u63CF");
  await new Promise((resolve, reject) => {
    new PullPreviewModal(plugin.app, plan, async (choice) => {
      try {
        await executeChosen(plugin, plan, choice);
        resolve();
      } catch (error) {
        reject(error);
      }
    }).open();
  });
}
async function executeChosen(plugin, plan, choice) {
  if (plugin.pulling || plugin.syncing) throw new Error("\u5DF2\u6709\u540C\u6B65\u6216\u62C9\u53D6\u4EFB\u52A1\u6B63\u5728\u8FDB\u884C");
  plugin.pulling = true;
  const notice = new import_obsidian12.Notice("\u6B63\u5728\u5199\u5165\u672C\u5730\u7B14\u8BB0\u2026", 0);
  try {
    const selected = new Set(choice.selectedKeys);
    const scoped = {
      ...plan,
      items: plan.items.map((item) => ({ ...item, selected: selected.has(itemKey(item)) || Boolean(choice.resolutions[itemKey(item)]) }))
    };
    const client = new WikiJsClient(plugin.settings.baseUrl, plugin.settings.apiToken);
    const states = plugin.documentSyncStates;
    const baselines = plugin.baselineStore;
    const report = await executePullPlanPreferV2({
      plan: scoped,
      contents: plugin.lastPullContents ?? /* @__PURE__ */ new Map(),
      vault: obsPullVault(plugin.app),
      pullRecords: plugin.pullRecords,
      resolutions: choice.resolutions,
      client,
      documentSyncStates: states,
      baselineStore: baselines,
      settings: plugin.settings,
      host: { app: plugin.app, settings: plugin.settings, persist: () => plugin.persist(), v2BaseStore: plugin.v2BaseStore, assets: plugin.assets }
    });
    plugin.lastPullReport = report;
    if (states) {
      const collisions = findLocalPathCollisions(states);
      if (collisions.length) {
        new import_obsidian12.Notice(`\u7EDF\u4E00\u540C\u6B65\u72B6\u6001\u68C0\u6D4B\u5230\u91CD\u590D\u672C\u5730\u6620\u5C04\uFF1A${collisions.slice(0, 3).join(", ")}${collisions.length > 3 ? "\u2026" : ""}`);
      }
    }
    await plugin.persist();
    plugin.refreshView();
    notice.hide();
    new import_obsidian12.Notice(`\u62C9\u53D6\u5B8C\u6210\uFF1A\u65B0\u5EFA ${report.created}\uFF0C\u66F4\u65B0 ${report.updated}\uFF0C\u51B2\u7A81 ${report.conflicts}\uFF0C\u5931\u8D25 ${report.failed}`);
  } catch (error) {
    notice.hide();
    throw error;
  } finally {
    plugin.pulling = false;
  }
}
function obsPullVault(app) {
  return {
    async exists(path) {
      return Boolean(app.vault.getAbstractFileByPath(path));
    },
    async read(path) {
      const file = app.vault.getAbstractFileByPath(path);
      if (!(file instanceof import_obsidian12.TFile)) throw new Error(`\u627E\u4E0D\u5230\u672C\u5730\u6587\u4EF6 ${path}`);
      return app.vault.read(file);
    },
    async write(path, data) {
      const existing = app.vault.getAbstractFileByPath(path);
      if (existing instanceof import_obsidian12.TFile) {
        await app.vault.modify(existing, data);
        return;
      }
      if (existing instanceof import_obsidian12.TFolder) throw new Error(`${path} \u5DF2\u662F\u6587\u4EF6\u5939\uFF0C\u4E0D\u80FD\u5199\u6210\u7B14\u8BB0`);
      await ensureFolder(app, parentPath(path));
      await app.vault.create(path, data);
    }
  };
}
async function ensureFolder(app, folderPath) {
  if (!folderPath) return;
  const existing = app.vault.getAbstractFileByPath(folderPath);
  if (existing instanceof import_obsidian12.TFolder) return;
  if (existing) throw new Error(`${folderPath} \u5DF2\u5B58\u5728\u4E14\u4E0D\u662F\u6587\u4EF6\u5939`);
  await ensureFolder(app, parentPath(folderPath));
  await app.vault.createFolder(folderPath);
}
function parentPath(path) {
  const normalized = path.replace(/\\/g, "/");
  const slash = normalized.lastIndexOf("/");
  return slash === -1 ? "" : normalized.slice(0, slash);
}

// src/ui/pull-view.ts
var PULL_VIEW_TYPE = "wiki-sync-pull-view";
var PullView = class extends import_obsidian13.ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
    this.remoteRoot = "";
    this.localRoot = "Wiki-Remote";
    this.locales = "";
    this.mode = "folder";
    this.localeLayout = "folder";
  }
  getViewType() {
    return PULL_VIEW_TYPE;
  }
  getDisplayText() {
    return "\u4ECE Wiki.js \u62C9\u53D6";
  }
  getIcon() {
    return "download";
  }
  async onOpen() {
    this.locales = this.plugin.settings.locale || "zh-CN";
    this.render();
  }
  render() {
    const root = this.contentEl;
    root.empty();
    root.addClass("wiki-sync-view");
    root.createEl("h3", { text: "\u4ECE Wiki.js \u62C9\u53D6" });
    root.createEl("p", {
      cls: "wiki-sync-muted",
      text: "\u62C9\u53D6\u4E0E\u63A8\u9001\u662F\u4E0D\u540C\u65B9\u5411\u7684\u64CD\u4F5C\u3002\u5148\u626B\u63CF\u5E76\u9884\u89C8\uFF0C\u518D\u786E\u8BA4\u5199\u5165\u3002\u672C\u5730\u6709\u672A\u63A8\u9001\u4FEE\u6539\u65F6\u4E0D\u4F1A\u88AB\u8FDC\u7AEF\u9759\u9ED8\u8986\u76D6\u3002\u9644\u4EF6\u94FE\u63A5\u5728 0.5.0 \u4FDD\u7559\u539F Wiki.js URL\u3002"
    });
    new import_obsidian13.Setting(root).setName("\u8FDC\u7AEF\u76EE\u5F55").setDesc("\u7559\u7A7A\u5E76\u9009\u62E9\u300C\u5168\u91CF\u300D\u65F6\u626B\u63CF\u6240\u9009\u7AD9\u70B9\u4E0E\u8BED\u8A00\u4E0B\u7684\u5168\u90E8\u9875\u9762\u3002\u6587\u4EF6\u5939\u6A21\u5F0F\u53EA\u626B\u63CF\u8BE5\u76EE\u5F55\u53CA\u5B50\u76EE\u5F55\u3002").addText((text) => {
      text.setPlaceholder("engineering/api");
      text.setValue(this.remoteRoot);
      text.onChange((value) => {
        this.remoteRoot = value.trim();
      });
    });
    new import_obsidian13.Setting(root).setName("\u672C\u5730\u6839\u76EE\u5F55").setDesc("\u5FC5\u987B\u6307\u5B9A\uFF0C\u4E0D\u80FD\u5199\u5165\u5E93\u6839\u76EE\u5F55\u3002").addText((text) => {
      text.setPlaceholder("Wiki-Remote");
      text.setValue(this.localRoot);
      text.onChange((value) => {
        this.localRoot = value.trim();
      });
    });
    new import_obsidian13.Setting(root).setName("\u8BED\u8A00").setDesc("\u9017\u53F7\u5206\u9694\u3002single \u7B56\u7565\u53EA\u80FD\u586B\u4E00\u79CD\u8BED\u8A00\u3002").addText((text) => {
      text.setValue(this.locales);
      text.onChange((value) => {
        this.locales = value;
      });
    });
    new import_obsidian13.Setting(root).setName("\u8303\u56F4").addDropdown((dropdown) => {
      dropdown.addOption("folder", "\u6307\u5B9A\u8FDC\u7AEF\u6587\u4EF6\u5939");
      dropdown.addOption("full", "\u6240\u9009\u7AD9\u70B9\u4E0E\u8BED\u8A00\u7684\u5168\u91CF\u626B\u63CF");
      dropdown.setValue(this.mode);
      dropdown.onChange((value) => {
        this.mode = value === "full" ? "full" : "folder";
      });
    });
    new import_obsidian13.Setting(root).setName("\u8BED\u8A00\u76EE\u5F55\u7B56\u7565").addDropdown((dropdown) => {
      dropdown.addOption("folder", "\u72EC\u7ACB\u8BED\u8A00\u76EE\u5F55\uFF08\u63A8\u8350\uFF09");
      dropdown.addOption("suffix", "\u6587\u4EF6\u540D\u540E\u7F00");
      dropdown.addOption("single", "\u5355\u4E00\u8BED\u8A00\uFF0C\u4E0D\u52A0\u76EE\u5F55");
      dropdown.setValue(this.localeLayout);
      dropdown.onChange((value) => {
        this.localeLayout = value;
      });
    });
    const actions = root.createDiv({ cls: "wiki-sync-actions" });
    new import_obsidian13.Setting(actions).addButton((button) => {
      button.setButtonText("\u626B\u63CF\u5E76\u9884\u89C8").setCta().onClick(() => {
        void this.scan();
      });
    });
    this.renderReport(root);
  }
  async scan() {
    try {
      const locales = this.locales.split(/[,，]/).map((item) => item.trim()).filter(Boolean);
      const plan = await previewPull(this.plugin, {
        siteId: this.plugin.settings.siteId.trim() || "current",
        locales,
        mode: this.mode,
        remoteRoot: this.mode === "full" ? this.remoteRoot : this.remoteRoot,
        localRoot: this.localRoot,
        localeLayout: this.localeLayout
      });
      await runSelectedPull(this.plugin, plan);
      this.render();
    } catch (error) {
      new import_obsidian13.Notice(error instanceof Error ? error.message : String(error));
    }
  }
  renderReport(root) {
    const report = this.plugin.lastPullReport;
    const section = root.createDiv();
    section.createEl("h4", { text: "\u6700\u8FD1\u4E00\u6B21\u62C9\u53D6" });
    if (!report) {
      section.createEl("p", { cls: "wiki-sync-muted", text: "\u8FD8\u6CA1\u6709\u62C9\u53D6\u62A5\u544A\u3002" });
      return;
    }
    section.createEl("p", {
      text: `\u65B0\u5EFA ${report.created}\uFF0C\u66F4\u65B0 ${report.updated}\uFF0C\u8DF3\u8FC7 ${report.skipped}\uFF0C\u4FDD\u7559\u672C\u5730 ${report.kept}\uFF0C\u51B2\u7A81 ${report.conflicts}\uFF0C\u53E6\u5B58\u526F\u672C ${report.copied}\uFF0C\u8FDC\u7AEF\u7F3A\u5931 ${report.remoteMissing}\uFF0C\u5931\u8D25 ${report.failed}${report.incomplete ? "\uFF08\u626B\u63CF\u6216\u4E0D\u5B8C\u6574\uFF0C\u672A\u63A8\u65AD\u5220\u9664\uFF09" : ""}`
    });
    const list2 = section.createEl("ul", { cls: "wiki-sync-log" });
    for (const item of report.items) {
      list2.createEl("li", { text: `${item.action} \xB7 ${item.localPath}${item.message ? `\uFF1A${item.message}` : ""}` });
    }
  }
};

// src/ui/document-center-view.ts
var import_obsidian19 = require("obsidian");

// src/document-center/model.ts
function countDocumentCenterRows(rows) {
  return {
    total: rows.length,
    mapped: rows.filter((row) => row.pushStatus !== "unmapped" || Boolean(row.remotePath)).length,
    synced: rows.filter((row) => row.pushStatus === "synced").length,
    pendingPush: rows.filter((row) => row.pushStatus === "local-changed" || row.pushStatus === "new").length,
    remoteChanged: rows.filter(
      (row) => row.pushStatus === "remote-changed" || row.pullStatus === "remote-changed"
    ).length,
    conflict: rows.filter((row) => row.pushStatus === "conflict" || row.pullStatus === "conflict" || row.pushStatus === "error").length,
    pendingReview: rows.filter((row) => row.reviewStatus === "pending-review").length,
    translationStale: rows.filter((row) => row.translationStale).length,
    unmanaged: rows.filter((row) => row.pushStatus === "unmapped" && !row.remotePath).length,
    diagnosticIssues: rows.filter(
      (row) => (row.diagnostics ?? []).some((d) => d.severity === "warn" || d.severity === "error")
    ).length
  };
}

// src/document-center/diagnostics.ts
init_frontmatter_parser();
init_metadata_codec();
init_metadata_display();
init_identity_resolver();
init_path_mapper();
function diagnoseDocument(input) {
  const diagnostics = [];
  const mappingStatus = input.mappingStatus ?? (input.mappedRemotePath ? "mapped" : "unmapped");
  if (mappingStatus === "conflict" || mappingStatus === "invalid") {
    diagnostics.push({
      code: "mapping-ambiguous",
      message: mappingStatus === "conflict" ? "mapping conflict" : "mapping invalid",
      severity: "error"
    });
  } else if (mappingStatus === "unmapped" && !input.mappedRemotePath) {
    if (input.pathMapper) {
      const resolved = input.pathMapper.resolveLocal(input.localPath, input.siteId);
      if (isMappingError(resolved)) {
        diagnostics.push({
          code: resolved.code === "ambiguous" ? "mapping-ambiguous" : "mapping-missing",
          message: resolved.message,
          severity: resolved.code === "ambiguous" ? "error" : "warn"
        });
      } else {
        diagnostics.push({
          code: "mapping-ok",
          message: `mapped \u2192 ${resolved.remotePath}`,
          severity: "info"
        });
      }
    } else {
      diagnostics.push({
        code: "mapping-missing",
        message: "no mapping hit for this note",
        severity: "warn"
      });
    }
  } else if (input.mappedRemotePath) {
    diagnostics.push({
      code: "mapping-ok",
      message: `mapped \u2192 ${input.mappedRemotePath}`,
      severity: "info"
    });
  }
  const markdown = input.markdown ?? (input.frontmatter ? wrapFrontmatter(input.frontmatter) : void 0);
  if (markdown) {
    const classified = classifyFrontmatter(markdown);
    const legacyPath = classified.wiki.legacyPath || (typeof classified.legacy.wikiPath === "string" ? classified.legacy.wikiPath : void 0) || (typeof input.frontmatter?.wikiPath === "string" ? input.frontmatter.wikiPath : void 0);
    if (legacyPath && input.mappedRemotePath) {
      if (normalizePath2(legacyPath) !== normalizePath2(input.mappedRemotePath)) {
        diagnostics.push({
          code: "legacy-path-mismatch",
          message: `legacy path ${legacyPath} \u2260 mapped ${input.mappedRemotePath}`,
          severity: "warn"
        });
      }
    }
    const identity = resolveDocumentIdentity({
      siteId: input.siteId || "default-site",
      documentId: classified.wiki.documentId,
      versionCode: classified.wiki.versionCode,
      locale: classified.wiki.locale,
      localPath: input.localPath,
      remotePath: input.mappedRemotePath
    });
    if (identity.status === "conflict" || identity.status === "ambiguous") {
      diagnostics.push({
        code: "identity-conflict",
        message: identity.message,
        severity: "error"
      });
    } else if (identity.status === "unclaimed") {
      diagnostics.push({
        code: "identity-unclaimed",
        message: identity.message,
        severity: "warn"
      });
    } else if (identity.status === "needs-version-initialization") {
      diagnostics.push({
        code: "needs-version-initialization",
        message: identity.message,
        severity: "warn"
      });
    } else {
      diagnostics.push({
        code: "identity-ok",
        message: `documentId=${identity.identity?.documentId}`,
        severity: "info"
      });
      if (!classified.wiki.versionCode) {
        diagnostics.push({
          code: "needs-version-initialization",
          message: "versionCode missing",
          severity: "warn"
        });
      }
    }
  }
  if (input.markdown) {
    const meta = decodeMetadataBlock(stripMetadataDisplay(input.markdown).content);
    const code = meta.status === "ok" ? "metadata-ok" : meta.status === "missing" ? "metadata-missing" : meta.status === "duplicated" ? "metadata-duplicated" : meta.status === "unsupported" ? "metadata-unsupported" : "metadata-invalid";
    diagnostics.push({
      code,
      message: meta.diagnostics[0]?.message || `metadata block status=${meta.status}`,
      severity: meta.status === "ok" ? "info" : meta.status === "missing" ? "warn" : "error"
    });
  }
  if (input.hasBaseSnapshot === false) {
    diagnostics.push({
      code: "base-missing",
      message: "no Base snapshot for three-way merge",
      severity: "warn"
    });
  }
  if (input.conflictPending) {
    diagnostics.push({
      code: "conflict-pending",
      message: "unresolved sync conflict",
      severity: "error"
    });
  }
  return diagnostics;
}
function formatDiagnosticsSummary(diagnostics) {
  const notable = diagnostics.filter((d) => d.severity !== "info");
  if (!notable.length) return "";
  return notable.map((d) => d.code).join(", ");
}
function wrapFrontmatter(data) {
  const wiki = data.wiki && typeof data.wiki === "object" && !Array.isArray(data.wiki) ? data.wiki : {};
  const lines = ["---"];
  if (Object.keys(wiki).length > 0) {
    lines.push("wiki:");
    for (const [k, v] of Object.entries(wiki)) {
      if (v == null) continue;
      if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") {
        lines.push(`  ${k}: ${JSON.stringify(v)}`);
      }
    }
  }
  if (typeof data.wikiPath === "string") {
    lines.push(`wikiPath: ${JSON.stringify(data.wikiPath)}`);
  }
  if (typeof data.title === "string") {
    lines.push(`title: ${JSON.stringify(data.title)}`);
  }
  if (lines.length === 1) lines.push("{}");
  lines.push("---", "");
  return lines.join("\n");
}
function normalizePath2(path) {
  return path.trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
}

// src/document-center/aggregate.ts
function normalizePath3(path) {
  return path.replace(/\\/g, "/").replace(/^\.\//, "");
}
function titleFromPath(localPath) {
  const base = normalizePath3(localPath).split("/").pop() ?? localPath;
  return base.replace(/\.md$/i, "");
}
function wikiField(frontmatter, key) {
  if (!frontmatter) return void 0;
  const wiki = frontmatter.wiki;
  if (wiki && typeof wiki === "object") {
    const value = wiki[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  const dotted = frontmatter[`wiki.${key}`] ?? frontmatter[`wikiPath`];
  if (key === "path" && typeof frontmatter.wikiPath === "string" && frontmatter.wikiPath.trim()) {
    return String(frontmatter.wikiPath).trim();
  }
  if (typeof dotted === "string" && dotted.trim()) return dotted.trim();
  return void 0;
}
function mappingByPath(rows) {
  const map2 = /* @__PURE__ */ new Map();
  for (const row of rows ?? []) map2.set(normalizePath3(row.localPath), row);
  return map2;
}
function pullByPath(records) {
  const map2 = /* @__PURE__ */ new Map();
  for (const record of Object.values(records ?? {})) map2.set(normalizePath3(record.localPath), record);
  return map2;
}
function manifestIndex(manifests) {
  const map2 = /* @__PURE__ */ new Map();
  for (const loaded of manifests ?? []) {
    const manifest = loaded.manifest;
    for (const version of manifest.versions) {
      for (const page of version.pages) {
        for (const locale of Object.values(page.locales)) {
          map2.set(normalizePath3(locale.localPath), {
            documentId: manifest.documentId,
            title: manifest.title,
            version: version.id,
            versionStatus: version.status,
            pageKey: page.pageKey,
            locale: locale.locale,
            remotePath: locale.remotePath,
            owner: manifest.localeOwners?.[locale.locale] ?? manifest.owner,
            translationStale: locale.stale
          });
        }
      }
    }
  }
  return map2;
}
function reviewForPath(localPath, batches) {
  const path = normalizePath3(localPath);
  const matches = (batches ?? []).filter((batch2) => batch2.items.some((item2) => normalizePath3(item2.localPath) === path)).sort((a, b) => (b.reviewedAt ?? b.requestedAt) - (a.reviewedAt ?? a.requestedAt));
  const batch = matches[0];
  if (!batch) return "none";
  const item = batch.items.find((entry) => normalizePath3(entry.localPath) === path);
  if (item?.stale || batch.stale) return "stale";
  return item?.reviewStatus ?? batch.status;
}
function verifiedOperator(localPath, history, fallback) {
  const path = normalizePath3(localPath);
  const entries = (history ?? []).filter((entry) => normalizePath3(entry.localPath) === path && entry.operatorVerified && entry.operator?.name).sort((a, b) => b.at - a.at);
  return entries[0]?.operator?.name ?? fallback;
}
function pushStatusFor(record, mapped, mappingInvalid) {
  if (mappingInvalid) return "error";
  if (record) return record.status;
  if (mapped) return "new";
  return "unmapped";
}
function pullStatusFor(record) {
  if (!record) return "not-pulled";
  if (record.status === "error") return "conflict";
  return record.status;
}
function aggregateDocumentCenter(input) {
  const mappings = mappingByPath(input.mappingRows);
  const pulls = pullByPath(input.pullRecords);
  const manifests = manifestIndex(input.manifests);
  const seen = /* @__PURE__ */ new Set();
  const rows = [];
  for (const file of input.files) {
    const localPath = normalizePath3(file.localPath);
    seen.add(localPath);
    const mapping = mappings.get(localPath);
    const record = input.pushRecords?.[localPath] ?? Object.values(input.pushRecords ?? {}).find((item) => normalizePath3(item.localPath) === localPath);
    const pull = pulls.get(localPath);
    const manifest = manifests.get(localPath);
    const fmPath = wikiField(file.frontmatter, "path");
    const mapped = Boolean(mapping || record || manifest?.remotePath || fmPath);
    const mappingInvalid = mapping?.status === "conflict" || mapping?.status === "invalid";
    const title = typeof file.frontmatter?.title === "string" && file.frontmatter.title.trim() || file.title || titleFromPath(localPath);
    const siteId = mapping?.siteId ?? record?.siteId ?? wikiField(file.frontmatter, "siteId");
    const remotePath = mapping?.remotePath ?? record?.remotePath ?? manifest?.remotePath ?? fmPath;
    const pushStatus = pushStatusFor(record, mapped, Boolean(mappingInvalid));
    const pullStatus = pullStatusFor(pull);
    const conflictPending = pushStatus === "conflict" || pullStatus === "conflict";
    const mappingStatus = mapping?.status === "conflict" || mapping?.status === "invalid" ? mapping.status : mapping || remotePath ? "mapped" : "unmapped";
    const hasBase = input.basePresence && Object.prototype.hasOwnProperty.call(input.basePresence, localPath) ? input.basePresence[localPath] : void 0;
    const diagnostics = diagnoseDocument({
      localPath,
      frontmatter: file.frontmatter,
      markdown: file.markdown,
      siteId,
      mappedRemotePath: remotePath,
      mappingStatus,
      hasBaseSnapshot: hasBase,
      conflictPending
    });
    rows.push({
      localPath,
      title,
      siteId,
      remotePath,
      locale: mapping?.locale ?? record?.identity.locale ?? manifest?.locale ?? wikiField(file.frontmatter, "locale"),
      mappingSource: mapping?.source ?? (fmPath ? "frontmatter" : record ? "record" : manifest ? "collection" : void 0),
      documentId: mapping?.documentId ?? record?.identity.documentId ?? manifest?.documentId,
      version: mapping?.version ?? record?.identity.version ?? manifest?.version,
      versionStatus: manifest?.versionStatus,
      pageKey: mapping?.pageKey ?? record?.identity.pageKey ?? manifest?.pageKey,
      pushStatus,
      pullStatus,
      reviewStatus: reviewForPath(localPath, input.reviewBatches),
      translationStale: manifest?.translationStale ?? false,
      owner: manifest?.owner,
      lastSyncedAt: record?.lastSyncedAt,
      lastOperator: verifiedOperator(localPath, input.history, void 0),
      lastPulledAt: pull?.lastPulledAt,
      remotePageId: record?.remotePageId ?? pull?.remotePageId ?? wikiField(file.frontmatter, "pageId"),
      lastError: record?.lastError ?? pull?.lastError,
      pushLocalHash: record?.lastSyncedLocalHash,
      pushRemoteHash: record?.observedRemoteHash ?? record?.lastSyncedRemoteHash,
      pullLocalHash: pull?.lastPulledLocalHash,
      pullRemoteHash: pull?.observedRemoteHash ?? pull?.lastPulledRemoteHash,
      diagnostics,
      diagnosticsSummary: formatDiagnosticsSummary(diagnostics)
    });
  }
  return rows.sort((a, b) => a.localPath.localeCompare(b.localPath));
}

// src/document-center/query.ts
function includesNormalized(haystack, needle) {
  return (haystack ?? "").toLowerCase().includes(needle);
}
function filterDocumentCenterRows(rows, filter = {}) {
  const query = filter.query?.trim().toLowerCase();
  return rows.filter((row) => {
    if (query) {
      const hit = includesNormalized(row.title, query) || includesNormalized(row.localPath, query) || includesNormalized(row.documentId, query) || includesNormalized(row.pageKey, query) || includesNormalized(row.remotePath, query);
      if (!hit) return false;
    }
    if (filter.siteId && row.siteId !== filter.siteId) return false;
    if (filter.documentId && row.documentId !== filter.documentId) return false;
    if (filter.version && row.version !== filter.version) return false;
    if (filter.locale && row.locale !== filter.locale) return false;
    if (filter.pushStatus && row.pushStatus !== filter.pushStatus) return false;
    if (filter.pullStatus && (row.pullStatus ?? "not-pulled") !== filter.pullStatus) return false;
    if (filter.reviewStatus && (row.reviewStatus ?? "none") !== filter.reviewStatus) return false;
    if (filter.owner && row.owner !== filter.owner) return false;
    if (filter.failedOnly && !(row.pushStatus === "error" || Boolean(row.lastError))) return false;
    if (filter.conflictOnly && !(row.pushStatus === "conflict" || row.pullStatus === "conflict")) return false;
    return true;
  });
}
function sortDocumentCenterRows(rows, key = "localPath") {
  const copy = [...rows];
  copy.sort((left, right) => {
    if (key === "lastSyncedAt") {
      return (right.lastSyncedAt ?? 0) - (left.lastSyncedAt ?? 0) || left.localPath.localeCompare(right.localPath);
    }
    const a = String(left[key] ?? "");
    const b = String(right[key] ?? "");
    return a.localeCompare(b) || left.localPath.localeCompare(right.localPath);
  });
  return copy;
}

// src/document-center/tree.ts
function normalizePath4(path) {
  return path.replace(/\\/g, "/").replace(/^\.\//, "");
}
function folderOf(localPath) {
  const normalized = normalizePath4(localPath);
  const slash = normalized.lastIndexOf("/");
  return slash === -1 ? "" : normalized.slice(0, slash);
}
function emptyCounts() {
  return { files: 0, conflicts: 0, errors: 0 };
}
function bump(counts, row) {
  counts.files += 1;
  if (row.pushStatus === "conflict" || row.pullStatus === "conflict") counts.conflicts += 1;
  if (row.pushStatus === "error") counts.errors += 1;
}
function buildDocumentCenterTree(rows) {
  const byDoc = /* @__PURE__ */ new Map();
  for (const row of rows) {
    const docId = row.documentId?.trim() || "(\u672A\u5F52\u96C6)";
    const list2 = byDoc.get(docId) ?? [];
    list2.push(row);
    byDoc.set(docId, list2);
  }
  const docs = [];
  for (const [documentId, docRows] of [...byDoc.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const versionMap = /* @__PURE__ */ new Map();
    for (const row of docRows) {
      const version = row.version?.trim() || "(\u65E0\u7248\u672C)";
      const list2 = versionMap.get(version) ?? [];
      list2.push(row);
      versionMap.set(version, list2);
    }
    const versionNodes = [];
    const docCounts = emptyCounts();
    for (const [version, versionRows] of [...versionMap.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      const folderMap = /* @__PURE__ */ new Map();
      for (const row of versionRows) {
        const folder = folderOf(row.localPath) || "(\u6839\u76EE\u5F55)";
        const list2 = folderMap.get(folder) ?? [];
        list2.push(row);
        folderMap.set(folder, list2);
      }
      const folderNodes = [];
      const versionCounts = emptyCounts();
      for (const [folder, folderRows] of [...folderMap.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
        const folderCounts = emptyCounts();
        const files = [...folderRows].sort((a, b) => a.localPath.localeCompare(b.localPath)).map((row) => {
          bump(folderCounts, row);
          return {
            id: `file:${row.localPath}`,
            kind: "file",
            label: row.title,
            path: row.localPath,
            documentId,
            version,
            row,
            children: [],
            counts: {
              files: 1,
              conflicts: row.pushStatus === "conflict" || row.pullStatus === "conflict" ? 1 : 0,
              errors: row.pushStatus === "error" ? 1 : 0
            }
          };
        });
        versionCounts.files += folderCounts.files;
        versionCounts.conflicts += folderCounts.conflicts;
        versionCounts.errors += folderCounts.errors;
        folderNodes.push({
          id: `folder:${documentId}:${version}:${folder}`,
          kind: "folder",
          label: folder,
          path: folder === "(\u6839\u76EE\u5F55)" ? void 0 : folder,
          documentId,
          version,
          children: files,
          counts: folderCounts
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
        counts: versionCounts
      });
    }
    docs.push({
      id: `document:${documentId}`,
      kind: "document",
      label: documentId,
      documentId,
      children: versionNodes,
      counts: docCounts
    });
  }
  return docs;
}

// src/document-center/virtual-list.ts
function computeVirtualWindow(input) {
  const itemHeight = Math.max(1, input.itemHeight);
  const overscan = input.overscan ?? 8;
  const total = Math.max(0, input.total);
  const scrollHeight = total * itemHeight;
  if (total === 0) return { start: 0, end: 0, offset: 0, total: 0, itemHeight, scrollHeight: 0 };
  const visible = Math.ceil(Math.max(1, input.viewportHeight) / itemHeight);
  const start = Math.max(0, Math.floor(Math.max(0, input.scrollTop) / itemHeight) - overscan);
  const end = Math.min(total, start + visible + overscan * 2);
  return { start, end, offset: start * itemHeight, total, itemHeight, scrollHeight };
}
function sliceVirtualWindow(items, window2) {
  return items.slice(window2.start, window2.end);
}

// src/document-center/recycle.ts
function buildRecycleBinRows(input) {
  const out = [];
  const seenLocal = /* @__PURE__ */ new Set();
  for (const record of Object.values(input.deletionRecords ?? {})) {
    const plan = record.plan;
    let status = "pending-confirm";
    if (plan.status === "deleted" || plan.status === "already-absent") status = "deleted-local-kept";
    else if (plan.status === "failed") status = "delete-failed";
    else if (plan.status === "blocked-hash-mismatch") status = "remote-changed-blocked";
    else if (plan.status.startsWith("blocked-")) status = "blocked";
    else if (plan.status === "pending-confirm") status = "pending-confirm";
    out.push({
      id: record.id,
      localPath: plan.localPath,
      remotePath: plan.remotePath,
      remotePageId: plan.remotePageId,
      documentId: plan.documentId,
      versionCode: plan.versionCode,
      locale: plan.locale,
      status,
      message: record.lastError || plan.message,
      updatedAt: record.finishedAt ?? record.confirmedAt ?? record.createdAt
    });
    seenLocal.add(plan.localPath);
  }
  for (const stone of Object.values(input.tombstones ?? {})) {
    if (seenLocal.has(stone.localPath)) continue;
    out.push({
      id: `tomb:${stone.siteId}:${stone.remotePageId}`,
      localPath: stone.localPath,
      remotePath: stone.remotePath,
      remotePageId: stone.remotePageId,
      documentId: stone.documentId,
      versionCode: stone.versionCode,
      locale: stone.locale,
      status: "deleted-local-kept",
      message: stone.result === "already-absent" ? "\u8FDC\u7AEF\u5DF2\u4E0D\u5B58\u5728\uFF08\u5E42\u7B49\uFF09" : "\u8FDC\u7AEF\u5DF2\u5220\u9664\uFF0C\u672C\u5730\u4FDD\u7559",
      updatedAt: stone.deletedAt
    });
    seenLocal.add(stone.localPath);
  }
  for (const row of input.rows ?? []) {
    if (seenLocal.has(row.localPath)) continue;
    if (row.lastError && /drop|回收|删除/.test(row.lastError)) {
      out.push({
        id: `hint:${row.localPath}`,
        localPath: row.localPath,
        remotePath: row.remotePath,
        remotePageId: row.remotePageId,
        documentId: row.documentId,
        versionCode: row.version,
        locale: row.locale,
        status: "pending-drop",
        message: row.lastError,
        updatedAt: row.lastSyncedAt
      });
    }
  }
  return out.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0) || a.localPath.localeCompare(b.localPath));
}

// src/document-center/batch.ts
function buildBatchPlanPreview(rows) {
  const items = rows.map((row) => {
    if (row.pushStatus === "conflict" || row.pullStatus === "conflict") {
      return {
        localPath: row.localPath,
        title: row.title,
        action: "open-merge",
        reason: "\u5B58\u5728\u51B2\u7A81\uFF0C\u9700\u5148\u4E09\u65B9\u5408\u5E76"
      };
    }
    if (row.pushStatus === "error") {
      return {
        localPath: row.localPath,
        title: row.title,
        action: "skip",
        reason: row.lastError || "\u4E0A\u6B21\u5931\u8D25\uFF0C\u9700\u5355\u72EC\u6062\u590D/\u91CD\u8BD5"
      };
    }
    if (row.pushStatus === "local-changed" || row.pushStatus === "new") {
      return {
        localPath: row.localPath,
        title: row.title,
        action: "push-preview",
        reason: "\u672C\u5730\u6709\u5F85\u63A8\u9001\u53D8\u66F4"
      };
    }
    if (row.pullStatus === "remote-changed") {
      return {
        localPath: row.localPath,
        title: row.title,
        action: "pull-preview",
        reason: "\u8FDC\u7AEF\u6709\u5F85\u62C9\u53D6\u53D8\u66F4"
      };
    }
    return {
      localPath: row.localPath,
      title: row.title,
      action: "skip",
      reason: `\u5F53\u524D\u72B6\u6001 ${row.pushStatus}/${row.pullStatus ?? "not-pulled"}\uFF0C\u65E0\u9700\u6279\u91CF\u5199\u5165`
    };
  });
  const actionable = items.filter((item) => item.action !== "skip").length;
  return {
    selected: rows.length,
    items,
    modeLabel: "\u6279\u91CF\u9884\u89C8 / \u6253\u5F00\u5355\u9879\u5904\u7406\uFF08\u4E0D\u4F1A\u4E00\u952E\u5199\u5165\u8FDC\u7AEF\u6216\u8986\u76D6\u672C\u5730\uFF09",
    summary: `\u5DF2\u9009 ${rows.length} \u9879\uFF0C\u5176\u4E2D ${actionable} \u9879\u53EF\u8FDB\u5165\u5355\u9879\u9884\u89C8\uFF1B\u672C\u9762\u677F\u4E0D\u4F1A\u81EA\u52A8\u6267\u884C\u5199\u5165`
  };
}
async function runBatchOpenSingleItemFlows(input) {
  const actionable = input.preview.items.filter((item) => item.action !== "skip");
  const results = [];
  let cancelled = false;
  let done = 0;
  for (const item of actionable) {
    if (input.shouldCancel?.()) {
      cancelled = true;
      results.push({ localPath: item.localPath, action: item.action, status: "cancelled" });
      break;
    }
    input.onProgress?.(done, actionable.length, item);
    try {
      await input.openItem(item);
      results.push({ localPath: item.localPath, action: item.action, status: "opened" });
    } catch (error) {
      results.push({
        localPath: item.localPath,
        action: item.action,
        status: "failed",
        message: error instanceof Error ? error.message : String(error)
      });
    }
    done += 1;
  }
  for (const item of input.preview.items) {
    if (item.action === "skip") {
      results.push({ localPath: item.localPath, action: "skip", status: "skipped", message: item.reason });
    }
  }
  return { results, cancelled };
}

// src/document-center/conflict-todo.ts
function listConflictTodos(rows) {
  return rows.filter((row) => row.pushStatus === "conflict" || row.pullStatus === "conflict").map((row) => {
    const push2 = row.pushStatus === "conflict";
    const pull = row.pullStatus === "conflict";
    return {
      localPath: row.localPath,
      title: row.title,
      documentId: row.documentId,
      version: row.version,
      source: push2 && pull ? "both" : push2 ? "push" : "pull",
      message: row.lastError
    };
  }).sort((a, b) => a.localPath.localeCompare(b.localPath));
}
function listFailedTasks(rows) {
  return rows.filter((row) => row.pushStatus === "error" || Boolean(row.lastError)).slice().sort((a, b) => a.localPath.localeCompare(b.localPath));
}

// src/document-center/incremental.ts
function mergeDocumentCenterIndex(previous, updated, removedPaths = []) {
  const map2 = new Map(previous.map((row) => [row.localPath.replace(/\\/g, "/"), row]));
  for (const path of removedPaths) map2.delete(path.replace(/\\/g, "/"));
  for (const row of updated) map2.set(row.localPath.replace(/\\/g, "/"), row);
  return [...map2.values()].sort((a, b) => a.localPath.localeCompare(b.localPath));
}

// src/plugin/deletion-commands.ts
init_wiki_client();
init_http_client();
var import_obsidian15 = require("obsidian");

// src/sync/remote-hash.ts
init_paths();
function remoteSnapshotFromPage(page) {
  if (typeof page.content !== "string") return null;
  return {
    path: page.path,
    title: page.title ?? "",
    description: page.description ?? "",
    locale: page.locale ?? "",
    publishState: page.publishState ?? "",
    tags: normalizeTags(page.tags),
    content: page.content
  };
}
function remoteSnapshotFromWrite(page, path = page.path) {
  return {
    path,
    title: page.title,
    description: page.description ?? "",
    locale: page.locale,
    publishState: page.publishState,
    tags: normalizeTags(page.tags),
    content: page.content
  };
}
async function hashRemoteSnapshot(snapshot) {
  return sha256Text(
    JSON.stringify({
      v: 1,
      path: snapshot.path,
      title: snapshot.title,
      description: snapshot.description,
      locale: snapshot.locale,
      publishState: snapshot.publishState,
      tags: snapshot.tags,
      content: snapshot.content
    })
  );
}
function normalizeTags(tags) {
  return [...tags ?? []].map((tag2) => tag2.trim()).filter(Boolean).sort();
}

// src/ui/deletion-preview-modal.ts
var import_obsidian14 = require("obsidian");
var DeletionPreviewModal = class extends import_obsidian14.Modal {
  constructor(app, plan, onConfirm) {
    super(app);
    this.plan = plan;
    this.onConfirm = onConfirm;
    this.confirmed = false;
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl("h3", { text: "\u5220\u9664\u9884\u89C8\uFF08\u56DE\u6536\uFF09" });
    contentEl.createEl("p", {
      cls: "wiki-sync-muted",
      text: "drop \u53EA\u5220\u9664 Wiki.js \u8FDC\u7AEF\u9875\u9762\uFF0C\u4E0D\u4F1A\u5220\u9664\u672C\u5730\u6587\u4EF6\u3002\u786E\u8BA4\u524D\u8BF7\u6838\u5BF9 Page ID\u3001\u8DEF\u5F84\u4E0E\u7248\u672C\u3002"
    });
    const list2 = contentEl.createEl("ul");
    const rows = [
      ["\u672C\u5730\u6587\u4EF6", this.plan.localPath],
      ["\u8FDC\u7AEF\u8DEF\u5F84", this.plan.remotePath],
      ["Page ID", this.plan.remotePageId],
      ["locale", this.plan.locale],
      ["documentId", this.plan.documentId],
      ["pageKey", this.plan.pageKey],
      ["versionCode", this.plan.versionCode ?? "(\u65E0)"],
      ["\u57FA\u7EBF Hash", this.plan.baselineRemoteHash ?? "(\u65E0)"],
      ["\u5F53\u524D\u8FDC\u7AEF Hash", this.plan.observedRemoteHash ?? "(\u65E0)"],
      ["\u72B6\u6001", this.plan.status]
    ];
    for (const [k, v] of rows) {
      list2.createEl("li", { text: `${k}: ${v}` });
    }
    if (this.plan.message) contentEl.createEl("p", { text: this.plan.message });
    new import_obsidian14.Setting(contentEl).addButton((btn) => {
      btn.setButtonText("\u53D6\u6D88").onClick(() => this.close());
    }).addButton((btn) => {
      btn.setButtonText("\u786E\u8BA4\u5220\u9664\u8FDC\u7AEF").setWarning().setDisabled(!this.plan.selected || this.plan.status !== "pending-confirm").onClick(async () => {
        if (this.confirmed) return;
        this.confirmed = true;
        try {
          const result = await this.onConfirm();
          if (!result) {
            new import_obsidian14.Notice("\u5220\u9664\u672A\u6267\u884C");
            return;
          }
          if (result.plan.status === "deleted" || result.plan.status === "already-absent") {
            new import_obsidian14.Notice(result.plan.message || "\u8FDC\u7AEF\u5220\u9664\u5B8C\u6210\uFF1B\u672C\u5730\u6587\u4EF6\u5DF2\u4FDD\u7559");
            this.close();
          } else {
            new import_obsidian14.Notice(result.lastError || result.plan.message || "\u5220\u9664\u5931\u8D25");
            this.confirmed = false;
          }
        } catch (error) {
          this.confirmed = false;
          new import_obsidian14.Notice(error instanceof Error ? error.message : String(error));
        }
      });
    });
  }
};

// src/plugin/deletion-commands.ts
init_identity2();
init_version_code();

// src/documents/publish-state.ts
var PLUGIN_PUBLISH_STATES = ["published", "drop", "draft", "scheduled"];
function normalizePluginPublishState(value) {
  if (typeof value !== "string") return null;
  const text = value.trim().toLowerCase();
  if (PLUGIN_PUBLISH_STATES.includes(text)) return text;
  return null;
}
function readPluginPublishState(frontmatter) {
  const source = frontmatter ?? {};
  const wiki = isRecord10(source.wiki) ? source.wiki : {};
  const nested = scalar2(wiki.publishState) ?? scalar2(wiki.status);
  const legacy = scalar2(source.wikiPublishState) ?? scalar2(source.wikiStatus);
  const nestedNorm = normalizePluginPublishState(nested);
  const legacyNorm = normalizePluginPublishState(legacy);
  if (nestedNorm && legacyNorm && nestedNorm !== legacyNorm) {
    return {
      state: null,
      conflict: true,
      sources: { nested: nestedNorm, legacy: legacyNorm },
      message: `wiki.publishState=${nestedNorm} \u4E0E wikiPublishState=${legacyNorm} \u51B2\u7A81\uFF0C\u8BF7\u624B\u52A8\u7EDF\u4E00\u540E\u518D\u540C\u6B65`
    };
  }
  const state = nestedNorm ?? legacyNorm;
  if (state) {
    return {
      state,
      conflict: false,
      sources: { nested: nestedNorm ?? void 0, legacy: legacyNorm ?? void 0 }
    };
  }
  if (source.wikiPublished === true) return { state: "published", conflict: false, sources: {} };
  if (source.wikiPublished === false) return { state: "draft", conflict: false, sources: {} };
  return { state: null, conflict: false, sources: {} };
}
function isDropRequested(state) {
  return state === "drop";
}
function scalar2(value) {
  if (typeof value === "string" && value.trim()) return value.trim();
  return void 0;
}
function isRecord10(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// src/plugin/deletion-commands.ts
async function openDeletionPreviewForActiveFile(plugin) {
  const file = plugin.app.workspace.getActiveFile();
  if (!file) {
    new import_obsidian15.Notice("\u8BF7\u5148\u6253\u5F00\u8981\u56DE\u6536\u7684\u7B14\u8BB0");
    return;
  }
  await openDeletionPreviewForPath(plugin, file.path);
}
async function openDeletionPreviewForPath(plugin, localPath) {
  const file = plugin.app.vault.getAbstractFileByPath(localPath);
  if (!(file instanceof import_obsidian15.TFile)) {
    new import_obsidian15.Notice(`\u627E\u4E0D\u5230\u672C\u5730\u6587\u4EF6\uFF1A${localPath}`);
    return;
  }
  const cache = plugin.app.metadataCache.getFileCache(file);
  const fm = cache?.frontmatter ?? {};
  const publish = readPluginPublishState(fm);
  if (publish.conflict) {
    new import_obsidian15.Notice(publish.message || "\u53D1\u5E03\u72B6\u6001\u51B2\u7A81");
    return;
  }
  if (!isDropRequested(publish.state)) {
    new import_obsidian15.Notice("\u5F53\u524D\u7B14\u8BB0\u672A\u6807\u8BB0 wiki.publishState/wikiPublishState \u4E3A drop");
    return;
  }
  const siteId = plugin.settings.siteId;
  if (!siteId) {
    new import_obsidian15.Notice("\u8BF7\u5148\u914D\u7F6E siteId");
    return;
  }
  const meta = migrateLegacyFrontmatter(fm);
  const pageKey = meta.pageKey || `${meta.documentId || file.path}/${meta.versionCode || meta.version || "1"}/${meta.locale || plugin.settings.locale}`;
  const documentId = meta.documentId || "";
  const versionCode = normalizeVersionCode(meta.versionCode) || normalizeVersionCode(meta.version) || meta.versionCode || meta.version;
  const locale = meta.locale || plugin.settings.locale || "en";
  const key = documentSyncKey(siteId, pageKey, locale, documentId, versionCode);
  let state = plugin.documentSyncStates?.[key];
  if (!state && plugin.documentSyncStates) {
    const needle = localPath.replace(/\\/g, "/").toLowerCase();
    const found = Object.values(plugin.documentSyncStates).find(
      (item) => item.localPath.replace(/\\/g, "/").toLowerCase() === needle && item.siteId === siteId
    );
    if (found) state = found;
  }
  const push2 = plugin.records[localPath];
  if (!state && push2) {
    state = {
      siteId: push2.siteId || siteId,
      documentId: push2.identity.documentId,
      versionCode: normalizeVersionCode(push2.identity.version) || push2.identity.version,
      locale: push2.identity.locale || plugin.settings.locale || "en",
      pageKey: push2.identity.pageKey,
      localPath: push2.localPath,
      remotePath: push2.remotePath,
      remotePageId: push2.remotePageId,
      baseHash: push2.lastSyncedRemoteHash || push2.lastSyncedLocalHash || "",
      localHash: push2.lastSyncedLocalHash,
      remoteHash: push2.observedRemoteHash || push2.lastSyncedRemoteHash,
      lastSyncedAt: push2.lastSyncedAt,
      lastDirection: "push",
      conflictStatus: "none",
      publishState: "drop"
    };
  }
  if (!state) {
    new import_obsidian15.Notice("\u6CA1\u6709\u7EDF\u4E00\u540C\u6B65\u72B6\u6001\u6216\u63A8\u9001\u8BB0\u5F55\uFF0C\u65E0\u6CD5\u5B89\u5168\u5220\u9664\u672A\u8BA4\u9886\u9875\u9762");
    return;
  }
  const client = new WikiJsClient(plugin.settings.baseUrl, plugin.settings.apiToken);
  let observedRemoteHash;
  let remoteVersionCode = null;
  if (state.remotePageId) {
    try {
      const page = await client.getPage(state.siteId, state.remotePageId, {
        locale: state.locale,
        path: state.remotePath
      });
      const snap = remoteSnapshotFromPage(page);
      observedRemoteHash = snap ? await hashRemoteSnapshot(snap) : void 0;
      remoteVersionCode = extractRemoteVersionCode(page.content);
    } catch (error) {
      new import_obsidian15.Notice(`\u8BFB\u53D6\u8FDC\u7AEF\u5931\u8D25\uFF1A${error instanceof Error ? error.message : String(error)}`);
      return;
    }
  }
  const plan = buildDeletionPlanItem({
    state: { ...state, publishState: "drop" },
    claimed: Boolean(state.remotePageId),
    observedRemoteHash,
    remoteVersionCode
  });
  const modal = new DeletionPreviewModal(plugin.app, plan, async () => {
    if (plan.status !== "pending-confirm") return null;
    let revalidate;
    try {
      const page = await client.getPage(plan.siteId, plan.remotePageId, {
        locale: plan.locale,
        path: plan.remotePath
      });
      const snap = remoteSnapshotFromPage(page);
      const contentHash = snap ? await hashRemoteSnapshot(snap) : "";
      revalidate = {
        remotePageId: page.id,
        remotePath: page.path || plan.remotePath,
        locale: page.locale || plan.locale,
        documentId: plan.documentId,
        pageKey: plan.pageKey,
        versionCode: extractRemoteVersionCode(page.content),
        contentHash
      };
    } catch (error) {
      if (error instanceof WikiHttpError && error.status === 404) {
        new import_obsidian15.Notice("\u786E\u8BA4\u524D\u590D\u67E5\uFF1A\u8FDC\u7AEF\u9875\u9762\u5DF2\u4E0D\u5B58\u5728");
      } else {
        new import_obsidian15.Notice(`\u786E\u8BA4\u524D\u590D\u67E5\u5931\u8D25\uFF1A${error instanceof Error ? error.message : String(error)}`);
        return null;
      }
    }
    const record = await executeDeletion({
      plan,
      revalidate,
      client: {
        deletePage: (sid, pid) => client.deletePage(sid, pid),
        // P1-05: only map explicit 404 to not-found; other errors stay errors.
        getPage: async (sid, pid) => {
          try {
            const page = await client.getPage(sid, pid);
            return { kind: "exists", id: page.id, path: page.path, locale: page.locale, content: page.content };
          } catch (error) {
            if (error instanceof WikiHttpError && error.status === 404) {
              return { kind: "not-found" };
            }
            return {
              kind: "error",
              message: error instanceof Error ? error.message : String(error),
              status: error instanceof WikiHttpError ? error.status : void 0
            };
          }
        }
      },
      operatorLabel: "local-user"
    });
    if (!plugin.deletionRecords) plugin.deletionRecords = {};
    plugin.deletionRecords[record.id] = record;
    if (record.tombstone) {
      if (!plugin.deletionTombstones) plugin.deletionTombstones = {};
      plugin.deletionTombstones[tombstoneKey(record.tombstone.siteId, record.tombstone.remotePageId)] = record.tombstone;
    }
    if (plugin.documentSyncStates && state) {
      const syncKey = documentSyncKey(
        state.siteId,
        state.pageKey,
        state.locale,
        state.documentId,
        state.versionCode
      );
      const current = plugin.documentSyncStates[syncKey] || state;
      if (current) {
        current.publishState = "drop";
        if (record.plan.status === "deleted" || record.plan.status === "already-absent") {
          delete current.remotePageId;
        }
        current.lastError = record.lastError;
        current.lastSyncedAt = Date.now();
        current.lastDirection = "none";
        plugin.documentSyncStates[syncKey] = current;
      }
    }
    await plugin.persist();
    return record;
  });
  modal.open();
}

// src/ui/document-center-view.ts
init_config();
init_vault();

// src/plugin/document-center-commands.ts
var import_obsidian16 = require("obsidian");
init_vault();
async function openDocumentCenterFile(plugin, localPath) {
  const file = plugin.app.vault.getAbstractFileByPath(localPath);
  if (!(file instanceof import_obsidian16.TFile)) {
    new import_obsidian16.Notice(`\u627E\u4E0D\u5230\u6587\u4EF6\uFF1A${localPath}`);
    return;
  }
  await plugin.app.workspace.getLeaf(true).openFile(file);
}
async function openMappingConfig(plugin) {
  for (const path of MAPPING_CONFIG_PATHS) {
    const file = plugin.app.vault.getAbstractFileByPath(path);
    if (file instanceof import_obsidian16.TFile) {
      await plugin.app.workspace.getLeaf(true).openFile(file);
      return;
    }
  }
  new import_obsidian16.Notice("\u672A\u627E\u5230 .wiki-sync/config.yaml\uFF0C\u672A\u5728\u8868\u683C\u4E2D\u76F4\u63A5\u4FEE\u6539\u6620\u5C04\u3002");
}
function historyLinesForPath(plugin, localPath) {
  const entries = (plugin.syncHistory ?? []).filter((entry) => entry.localPath === localPath).sort((a, b) => b.at - a.at).slice(0, 20);
  if (!entries.length) return ["\u6CA1\u6709\u672C\u5730\u540C\u6B65\u5386\u53F2\u3002\u5F53\u524D\u6CA1\u6709\u53D7\u652F\u6301\u7684\u8FDC\u7AEF\u4FEE\u8BA2\u5386\u53F2 API\uFF0C\u56E0\u6B64\u4E0D\u5C55\u793A\u4F2A\u88C5\u7684\u8FDC\u7AEF\u5386\u53F2\u3002"];
  return entries.map((entry) => {
    const time = new Date(entry.at).toISOString();
    const actor = entry.operatorVerified && entry.operator?.name ? `  \xB7  ${entry.operator.name}` : "";
    return `${time}  ${entry.action}${actor}${entry.message ? `  \xB7  ${entry.message}` : ""}`;
  });
}

// src/plugin/merge-commands.ts
var import_obsidian18 = require("obsidian");
init_wiki_client();

// src/merge/apply-merge.ts
init_marked_esm();

// src/merge/session.ts
init_markdown_blocks();
async function buildMergeSession(input) {
  const { state } = input;
  if (!state.remotePageId) throw new Error("\u7F3A\u5C11\u8FDC\u7AEF pageId\uFF0C\u65E0\u6CD5\u4E09\u65B9\u5408\u5E76");
  const snapshot = state.baseSnapshotId ? input.baselines.get(state.baseSnapshotId) : void 0;
  const baseContent = snapshot?.content;
  if (!baseContent || !state.baseHash) {
    throw new Error("\u6CA1\u6709\u53EF\u7528\u7684\u5171\u540C Base \u5FEB\u7167\uFF0C\u4E0D\u80FD\u5047\u88C5\u4E09\u65B9\u5408\u5E76\u3002\u8BF7\u5148\u8BA4\u9886\u5E76\u5EFA\u7ACB\u57FA\u7EBF\u3002");
  }
  const localContent = await input.readLocal();
  const remote = await input.fetchRemote();
  if (!remote.content && remote.content !== "") throw new Error("\u8FDC\u7AEF\u9875\u9762\u6CA1\u6709 content\uFF0C\u65E0\u6CD5\u5408\u5E76");
  const localHash = await hashPullLocal(localContent);
  const remoteHash = await hashPullLocal(remote.content);
  const baseHash = await hashPullLocal(baseContent);
  const merge2 = mergeMarkdownThreeWay({ base: baseContent, local: localContent, remote: remote.content });
  return {
    siteId: state.siteId,
    localPath: state.localPath,
    remotePath: state.remotePath || remote.path,
    remotePageId: String(remote.id || state.remotePageId),
    locale: state.locale,
    documentId: state.documentId,
    pageKey: state.pageKey,
    versionCode: state.versionCode,
    baseSnapshotId: state.baseSnapshotId,
    baseContent,
    localContent,
    remoteContent: remote.content,
    baseHash,
    localHash,
    remoteHash,
    merge: merge2
  };
}
async function revalidateMergeSession(input) {
  const localContent = await input.readLocal();
  const localHash = await hashPullLocal(localContent);
  if (localHash !== input.session.localHash) {
    return { ok: false, reason: "\u9884\u89C8\u540E\u672C\u5730\u6587\u4EF6\u5DF2\u53D8\u5316\uFF0C\u5DF2\u963B\u6B62\u5199\u5165\u3002\u8BF7\u91CD\u65B0\u6253\u5F00\u51B2\u7A81\u89E3\u51B3\u3002" };
  }
  const remote = await input.fetchRemote();
  if (String(remote.id) !== input.session.remotePageId) {
    return { ok: false, reason: "\u9884\u89C8\u540E\u8FDC\u7AEF\u9875\u9762 ID \u5DF2\u53D8\u5316\uFF0C\u5DF2\u963B\u6B62\u5199\u5165\u3002" };
  }
  const remotePath = String(remote.path || "").replace(/^\/+/, "");
  if (remotePath && remotePath !== input.session.remotePath.replace(/^\/+/, "")) {
    return { ok: false, reason: "\u9884\u89C8\u540E\u8FDC\u7AEF\u9875\u9762\u8DEF\u5F84\u5DF2\u53D8\u5316\uFF0C\u5DF2\u963B\u6B62\u5199\u5165\u3002" };
  }
  const remoteHash = await hashPullLocal(remote.content ?? "");
  if (remoteHash !== input.session.remoteHash) {
    return { ok: false, reason: "\u9884\u89C8\u540E\u8FDC\u7AEF\u9875\u9762\u5185\u5BB9\u5DF2\u53D8\u5316\uFF0C\u5DF2\u963B\u6B62\u5199\u5165\u3002" };
  }
  return { ok: true };
}
function buildMergedMarkdown(merge2, resolutions, manuals) {
  if (merge2.clean && merge2.merged != null) return { ok: true, markdown: merge2.merged };
  const applied = applyMergeDecisions(merge2.blocks, resolutions, manuals);
  if (applied.deferred) return { ok: false, deferred: true, reason: "\u4ECD\u6709\u51B2\u7A81\u5757\u6682\u672A\u5904\u7406" };
  if (!applied.ok || applied.markdown == null) return { ok: false, reason: "\u65E0\u6CD5\u5E94\u7528\u51B2\u7A81\u51B3\u8BAE" };
  return { ok: true, markdown: applied.markdown };
}
function conflictBlockIndexes(blocks) {
  const indexes = [];
  for (let i = 0; i < blocks.length; i++) {
    if (blocks[i]?.status === "conflict") indexes.push(i);
  }
  return indexes;
}

// src/merge/apply-merge.ts
marked.use({ gfm: true, breaks: false });
async function applyConfirmedMerge(ctx) {
  const check = await revalidateMergeSession({
    session: ctx.session,
    readLocal: ctx.readLocal,
    fetchRemote: ctx.fetchRemote
  });
  if (!check.ok) throw new Error(check.reason);
  const markdown = ctx.finalMarkdown.replace(/\r\n/g, "\n");
  const expectedHash = await hashPullLocal(markdown);
  const preMergeLocalMarkdown = await ctx.readLocal();
  const now = Date.now();
  const journal = {
    sessionId: ctx.session.siteId + "::" + ctx.session.remotePageId + "::" + ctx.session.localPath,
    siteId: ctx.session.siteId,
    localPath: ctx.session.localPath,
    remotePageId: ctx.session.remotePageId,
    phase: "revalidated",
    preMergeLocalMarkdown,
    expectedMarkdown: markdown,
    expectedHash,
    createdAt: now,
    updatedAt: now
  };
  emit(ctx, journal);
  try {
    await ctx.writeLocal(markdown);
    journal.phase = "local-written";
    journal.updatedAt = Date.now();
    emit(ctx, journal);
  } catch (error) {
    journal.phase = "partial-apply";
    journal.error = error instanceof Error ? error.message : String(error);
    journal.updatedAt = Date.now();
    emit(ctx, journal);
    markPartial(ctx, journal.error);
    throw error;
  }
  try {
    const html2 = await marked.parse(markdown);
    await ctx.client.updatePage(ctx.session.siteId, ctx.session.remotePageId, {
      path: ctx.session.remotePath,
      title: ctx.title || ctx.session.localPath.split("/").pop()?.replace(/\.md$/i, "") || ctx.session.remotePath,
      editor: "markdown",
      content: markdown,
      render: typeof html2 === "string" ? html2 : String(html2),
      description: ctx.description,
      locale: ctx.session.locale,
      publishState: ctx.publishState ?? "published"
    });
    journal.phase = "remote-written";
    journal.updatedAt = Date.now();
    emit(ctx, journal);
  } catch (error) {
    let restored = false;
    try {
      await ctx.writeLocal(preMergeLocalMarkdown);
      restored = true;
      journal.phase = "rolled-back-local";
    } catch (rollbackError) {
      journal.phase = "partial-apply";
      journal.error = "\u8FDC\u7AEF\u5199\u5165\u5931\u8D25\u4E14\u672C\u5730\u56DE\u6EDA\u5931\u8D25\uFF1A" + (error instanceof Error ? error.message : String(error)) + " / " + (rollbackError instanceof Error ? rollbackError.message : String(rollbackError));
    }
    if (restored) {
      journal.error = error instanceof Error ? error.message : String(error);
    }
    journal.updatedAt = Date.now();
    emit(ctx, journal);
    markPartial(ctx, journal.error || "merge-partial-apply");
    throw new Error(
      restored ? "\u5408\u5E76\u8FDC\u7AEF\u5199\u5165\u5931\u8D25\uFF0C\u5DF2\u56DE\u6EDA\u672C\u5730\u5185\u5BB9\uFF1A" + journal.error : journal.error || "\u5408\u5E76\u90E8\u5206\u5B8C\u6210"
    );
  }
  let actualRemoteHash;
  try {
    const remote = await ctx.fetchRemote();
    actualRemoteHash = await hashPullLocal((remote.content || "").replace(/\r\n/g, "\n"));
    journal.actualRemoteHash = actualRemoteHash;
    journal.phase = "remote-verified";
    journal.updatedAt = Date.now();
    emit(ctx, journal);
  } catch (error) {
    journal.phase = "partial-apply";
    journal.error = "\u8FDC\u7AEF\u5DF2\u5199\u5165\u4F46\u56DE\u8BFB\u5931\u8D25\uFF1A" + (error instanceof Error ? error.message : String(error));
    journal.updatedAt = Date.now();
    emit(ctx, journal);
    markPartial(ctx, journal.error);
    throw new Error(journal.error);
  }
  if (actualRemoteHash !== expectedHash) {
    journal.phase = "partial-apply";
    journal.error = "\u8FDC\u7AEF\u5B9E\u9645\u4FDD\u5B58\u5185\u5BB9\u4E0E\u5408\u5E76\u7ED3\u679C\u4E0D\u4E00\u81F4\uFF0C\u672A\u66F4\u65B0 Base";
    journal.updatedAt = Date.now();
    emit(ctx, journal);
    markPartial(ctx, journal.error);
    throw new Error(journal.error);
  }
  const localHash = expectedHash;
  const remoteHash = actualRemoteHash;
  const snap = ctx.baselines.putSuccess({
    siteId: ctx.session.siteId,
    documentId: ctx.session.documentId,
    pageKey: ctx.session.pageKey,
    locale: ctx.session.locale,
    versionCode: ctx.session.versionCode,
    contentHash: remoteHash,
    content: markdown
  });
  if (ctx.session.baseSnapshotId) ctx.baselines.unfreeze(ctx.session.baseSnapshotId);
  const key = documentSyncKey(
    ctx.session.siteId,
    ctx.session.pageKey,
    ctx.session.locale,
    ctx.session.documentId,
    ctx.session.versionCode
  );
  ctx.states[key] = {
    siteId: ctx.session.siteId,
    documentId: ctx.session.documentId,
    versionCode: ctx.session.versionCode,
    locale: ctx.session.locale,
    pageKey: ctx.session.pageKey,
    localPath: ctx.session.localPath,
    remotePath: ctx.session.remotePath,
    remotePageId: ctx.session.remotePageId,
    baseHash: remoteHash,
    localHash,
    remoteHash,
    baseSnapshotId: snap.id,
    lastSyncedAt: Date.now(),
    lastDirection: "merge",
    conflictStatus: "none"
  };
  journal.phase = "committed";
  journal.updatedAt = Date.now();
  emit(ctx, journal);
  return { localHash, remoteHash, journal };
}
function emit(ctx, journal) {
  ctx.onJournal?.(journal);
}
function markPartial(ctx, message) {
  const key = documentSyncKey(
    ctx.session.siteId,
    ctx.session.pageKey,
    ctx.session.locale,
    ctx.session.documentId,
    ctx.session.versionCode
  );
  const current = ctx.states[key];
  if (current) {
    current.conflictStatus = "resolved-pending-write";
    current.lastError = message;
    current.lastDirection = "merge";
    current.lastSyncedAt = Date.now();
  } else {
    ctx.states[key] = {
      siteId: ctx.session.siteId,
      documentId: ctx.session.documentId,
      versionCode: ctx.session.versionCode,
      locale: ctx.session.locale,
      pageKey: ctx.session.pageKey,
      localPath: ctx.session.localPath,
      remotePath: ctx.session.remotePath,
      remotePageId: ctx.session.remotePageId,
      baseHash: ctx.session.baseHash || "",
      lastSyncedAt: Date.now(),
      lastDirection: "merge",
      conflictStatus: "resolved-pending-write",
      lastError: message
    };
  }
}

// src/ui/merge-conflict-modal.ts
var import_obsidian17 = require("obsidian");
var MergeConflictModal = class extends import_obsidian17.Modal {
  constructor(app, session, onConfirm) {
    super(app);
    this.session = session;
    this.onConfirm = onConfirm;
    this.resolutions = [];
    this.manuals = [];
    this.preview = "";
    this.previewArea = null;
    this.resolutions = this.session.merge.blocks.map(
      (block2) => block2.status === "conflict" ? "defer" : "local"
    );
    this.manuals = this.session.merge.blocks.map(() => void 0);
    this.preview = this.computePreview() ?? this.session.localContent;
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("wiki-sync-merge-modal");
    contentEl.createEl("h3", { text: "\u4E09\u65B9\u5408\u5E76\u51B2\u7A81\u89E3\u51B3" });
    contentEl.createEl("p", {
      cls: "wiki-sync-muted",
      text: `${this.session.localPath}  \xB7  ${this.session.remotePath}  \xB7  ${this.session.locale}`
    });
    contentEl.createEl("p", {
      text: `documentId ${this.session.documentId}  \xB7  pageKey ${this.session.pageKey}${this.session.versionCode ? `  \xB7  version ${this.session.versionCode}` : ""}`
    });
    contentEl.createEl("p", {
      cls: "wiki-sync-muted",
      text: `Base ${shortHash(this.session.baseHash)}  \xB7  Local ${shortHash(this.session.localHash)}  \xB7  Remote ${shortHash(this.session.remoteHash)}`
    });
    if (this.session.merge.clean) {
      contentEl.createEl("p", { text: "\u5757\u7EA7\u5DEE\u5F02\u4E0D\u91CD\u53E0\uFF0C\u5DF2\u81EA\u52A8\u5408\u5E76\u3002\u8BF7\u9884\u89C8\u7ED3\u679C\u540E\u786E\u8BA4\u5199\u56DE\u3002" });
    } else {
      contentEl.createEl("p", { text: `\u5171 ${conflictBlockIndexes(this.session.merge.blocks).length} \u4E2A\u51B2\u7A81\u5757\u9700\u8981\u5904\u7406\u3002\u786E\u8BA4\u524D\u4E0D\u4F1A\u5199\u5165\u672C\u5730\u6216\u8FDC\u7AEF\u3002` });
    }
    const list2 = contentEl.createDiv({ cls: "wiki-sync-merge-blocks" });
    this.session.merge.blocks.forEach((block2, index) => this.renderBlock(list2, block2, index));
    contentEl.createEl("h4", { text: "\u5408\u5E76\u7ED3\u679C\u9884\u89C8\uFF08\u53EF\u7F16\u8F91\uFF09" });
    new import_obsidian17.Setting(contentEl).addTextArea((area) => {
      this.previewArea = area;
      area.setValue(this.preview);
      area.inputEl.rows = 12;
      area.inputEl.style.width = "100%";
      area.onChange((value) => {
        this.preview = value;
      });
    });
    const pageActions = contentEl.createDiv({ cls: "wiki-sync-actions" });
    new import_obsidian17.Setting(pageActions).addButton((button) => {
      button.setButtonText("\u5168\u90E8\u91C7\u7528\u672C\u5730").setWarning().onClick(() => {
        this.bulk("local");
      });
    }).addButton((button) => {
      button.setButtonText("\u5168\u90E8\u91C7\u7528\u8FDC\u7AEF").setWarning().onClick(() => {
        this.bulk("remote");
      });
    }).addButton((button) => {
      button.setButtonText("\u5237\u65B0\u9884\u89C8").onClick(() => this.refreshPreview());
    });
    new import_obsidian17.Setting(pageActions).addButton((button) => {
      button.setButtonText("\u53D6\u6D88").onClick(() => this.close());
    }).addButton((button) => {
      button.setButtonText("\u786E\u8BA4\u5408\u5E76\u5E76\u540C\u6B65").setCta().onClick(() => {
        void this.confirm();
      });
    });
  }
  renderBlock(parent, block2, index) {
    const box = parent.createDiv({ cls: "wiki-sync-merge-block" });
    if (block2.status !== "conflict") {
      box.createEl("p", {
        cls: "wiki-sync-muted",
        text: `#${index + 1} ${block2.status === "auto" ? `\u81EA\u52A8\u4FDD\u7559\uFF08${block2.from}\uFF09` : "\u672A\u53D8\u5316"}`
      });
      box.createEl("pre", { text: truncate2(block2.text, 240) });
      return;
    }
    box.createEl("p", { text: `#${index + 1} \u51B2\u7A81\u5757` });
    const cols = box.createDiv({ cls: "wiki-sync-merge-cols" });
    cols.createEl("pre", { text: `Base:
${truncate2(block2.base, 400)}` });
    cols.createEl("pre", { text: `Local:
${truncate2(block2.local, 400)}` });
    cols.createEl("pre", { text: `Remote:
${truncate2(block2.remote, 400)}` });
    new import_obsidian17.Setting(box).setName("\u5904\u7406\u65B9\u5F0F").addDropdown((dropdown) => {
      dropdown.addOption("defer", "\u6682\u4E0D\u5904\u7406");
      dropdown.addOption("local", "\u91C7\u7528\u672C\u5730");
      dropdown.addOption("remote", "\u91C7\u7528\u8FDC\u7AEF");
      dropdown.addOption("both", "\u4FDD\u7559\u53CC\u65B9");
      dropdown.addOption("manual", "\u624B\u52A8\u7F16\u8F91");
      dropdown.setValue(this.resolutions[index] ?? "defer");
      dropdown.onChange((value) => {
        this.resolutions[index] = value;
        this.refreshPreview();
      });
    });
    new import_obsidian17.Setting(box).setName("\u624B\u52A8\u5185\u5BB9").addTextArea((area) => {
      area.setPlaceholder("\u9009\u62E9\u300C\u624B\u52A8\u7F16\u8F91\u300D\u65F6\u586B\u5199");
      area.setValue(this.manuals[index] ?? "");
      area.inputEl.rows = 4;
      area.inputEl.style.width = "100%";
      area.onChange((value) => {
        this.manuals[index] = value;
        if (this.resolutions[index] === "manual") this.refreshPreview();
      });
    });
  }
  bulk(choice) {
    this.session.merge.blocks.forEach((block2, index) => {
      if (block2.status === "conflict") this.resolutions[index] = choice;
    });
    this.refreshPreview();
    new import_obsidian17.Notice(choice === "local" ? "\u5DF2\u5C06\u51B2\u7A81\u5757\u5168\u90E8\u8BBE\u4E3A\u91C7\u7528\u672C\u5730\uFF08\u4ECD\u9700\u786E\u8BA4\uFF09" : "\u5DF2\u5C06\u51B2\u7A81\u5757\u5168\u90E8\u8BBE\u4E3A\u91C7\u7528\u8FDC\u7AEF\uFF08\u4ECD\u9700\u786E\u8BA4\uFF09");
  }
  computePreview() {
    const built = buildMergedMarkdown(this.session.merge, this.resolutions, this.manuals);
    return built.ok ? built.markdown : null;
  }
  refreshPreview() {
    const next = this.computePreview();
    if (next == null) {
      new import_obsidian17.Notice("\u4ECD\u6709\u672A\u5904\u7406\u7684\u51B2\u7A81\u5757\uFF0C\u65E0\u6CD5\u751F\u6210\u5B8C\u6574\u9884\u89C8\u3002");
      return;
    }
    this.preview = next;
    this.previewArea?.setValue(next);
  }
  async confirm() {
    const built = buildMergedMarkdown(this.session.merge, this.resolutions, this.manuals);
    if (!built.ok) {
      new import_obsidian17.Notice(built.reason);
      return;
    }
    const finalMarkdown = this.previewArea?.getValue() ?? this.preview ?? built.markdown;
    try {
      await this.onConfirm({
        resolutions: [...this.resolutions],
        manuals: [...this.manuals],
        finalMarkdown
      });
      this.close();
    } catch (error) {
      new import_obsidian17.Notice(error instanceof Error ? error.message : String(error));
    }
  }
};
function shortHash(value) {
  return value ? `${value.slice(0, 8)}\u2026` : "\u65E0";
}
function truncate2(value, max) {
  return value.length <= max ? value : `${value.slice(0, max)}\u2026`;
}

// src/plugin/merge-commands.ts
async function openMergeForPath(plugin, localPath) {
  plugin.assertConfigured();
  const state = findUnifiedByLocalPath(plugin.documentSyncStates, localPath);
  if (!state) {
    new import_obsidian18.Notice("\u627E\u4E0D\u5230\u8BE5\u6587\u4EF6\u7684\u7EDF\u4E00\u540C\u6B65\u72B6\u6001\uFF0C\u8BF7\u5148\u5B8C\u6210\u4E00\u6B21\u6210\u529F\u63A8\u9001\u6216\u62C9\u53D6\u4EE5\u5EFA\u7ACB\u57FA\u7EBF\u3002");
    return;
  }
  if (!state.baseSnapshotId || !state.baseHash) {
    new import_obsidian18.Notice("\u6CA1\u6709\u5171\u540C Base \u5FEB\u7167\uFF0C\u4E0D\u80FD\u6253\u5F00\u4E09\u65B9\u5408\u5E76\u3002\u8BF7\u5148\u8BA4\u9886\u8FDC\u7AEF\u6216\u5B8C\u6210\u4E00\u6B21\u6210\u529F\u540C\u6B65\u3002");
    return;
  }
  const file = plugin.app.vault.getAbstractFileByPath(localPath);
  if (!(file instanceof import_obsidian18.TFile)) {
    new import_obsidian18.Notice(`\u627E\u4E0D\u5230\u672C\u5730\u6587\u4EF6\uFF1A${localPath}`);
    return;
  }
  const client = new WikiJsClient(plugin.settings.baseUrl, plugin.settings.apiToken);
  const notice = new import_obsidian18.Notice("\u6B63\u5728\u51C6\u5907\u4E09\u65B9\u5408\u5E76\u2026", 0);
  try {
    const session = await buildMergeSession({
      state,
      baselines: plugin.baselineStore,
      readLocal: () => plugin.app.vault.read(file),
      fetchRemote: async () => {
        if (!state.remotePageId) throw new Error("\u7F3A\u5C11 remotePageId");
        const page = await client.getPage(state.siteId, state.remotePageId, {
          locale: state.locale,
          path: state.remotePath
        });
        if (typeof page.content !== "string") throw new Error("\u8FDC\u7AEF\u9875\u9762\u6CA1\u6709 content");
        return { id: String(page.id), path: String(page.path || state.remotePath), content: page.content, title: page.title };
      }
    });
    notice.hide();
    if (state.baseSnapshotId) plugin.baselineStore.freeze(state.baseSnapshotId);
    state.conflictStatus = "needs-merge";
    await plugin.persist();
    new MergeConflictModal(plugin.app, session, async (choice) => {
      const working = new import_obsidian18.Notice("\u6B63\u5728\u6821\u9A8C\u5E76\u5199\u56DE\u5408\u5E76\u7ED3\u679C\u2026", 0);
      try {
        const result = await applyConfirmedMerge({
          session,
          finalMarkdown: choice.finalMarkdown,
          states: plugin.documentSyncStates,
          baselines: plugin.baselineStore,
          client,
          readLocal: () => plugin.app.vault.read(file),
          writeLocal: async (markdown) => {
            await plugin.app.vault.modify(file, markdown);
          },
          fetchRemote: async () => {
            const page = await client.getPage(session.siteId, session.remotePageId, {
              locale: session.locale,
              path: session.remotePath
            });
            if (typeof page.content !== "string") throw new Error("\u8FDC\u7AEF\u9875\u9762\u6CA1\u6709 content");
            return { id: String(page.id), path: String(page.path || session.remotePath), content: page.content };
          },
          publishState: plugin.settings.publishState === "draft" ? "draft" : "published"
        });
        const pageRecord = plugin.records[localPath];
        if (pageRecord) {
          pageRecord.lastSyncedLocalHash = result.localHash;
          pageRecord.lastSyncedRemoteHash = result.remoteHash;
          pageRecord.status = "synced";
          pageRecord.lastSyncedAt = Date.now();
          delete pageRecord.lastError;
          delete pageRecord.observedRemoteHash;
        }
        for (const pull of Object.values(plugin.pullRecords)) {
          if (pull.localPath.replace(/\\/g, "/").toLowerCase() !== localPath.replace(/\\/g, "/").toLowerCase()) continue;
          pull.lastPulledLocalHash = result.localHash;
          pull.lastPulledRemoteHash = result.remoteHash;
          pull.status = "pulled";
          pull.lastPulledAt = Date.now();
          delete pull.lastError;
          delete pull.observedRemoteHash;
        }
        await plugin.persist();
        plugin.refreshDocumentCenterView();
        plugin.refreshView();
        working.hide();
        new import_obsidian18.Notice("\u5408\u5E76\u5DF2\u5199\u56DE\u672C\u5730\u4E0E\u8FDC\u7AEF\uFF0C\u7EDF\u4E00\u57FA\u7EBF\u5DF2\u66F4\u65B0\u3002");
      } catch (error) {
        working.hide();
        throw error;
      }
    }).open();
  } catch (error) {
    notice.hide();
    new import_obsidian18.Notice(error instanceof Error ? error.message : String(error));
  }
}

// src/ui/document-filter-bar.ts
function describeDocumentCenterCounts(counts) {
  return [
    `\u6587\u6863 ${counts.total}`,
    `\u5DF2\u6620\u5C04 ${counts.mapped}`,
    `\u5DF2\u540C\u6B65 ${counts.synced}`,
    `\u5F85\u63A8\u9001 ${counts.pendingPush}`,
    `\u8FDC\u7AEF\u6709\u53D8\u5316 ${counts.remoteChanged}`,
    `\u51B2\u7A81 ${counts.conflict}`,
    `\u5F85\u5BA1\u6838 ${counts.pendingReview}`,
    `\u7FFB\u8BD1\u8FC7\u671F ${counts.translationStale}`,
    `\u672A\u7EB3\u5165\u7BA1\u7406 ${counts.unmanaged}`
  ].join("  \xB7  ");
}

// src/ui/document-row.ts
function documentCenterTargetLabel(row) {
  const parts = [row.siteId, row.locale, row.remotePath].filter(Boolean);
  return parts.length ? parts.join(" / ") : "\u672A\u6620\u5C04";
}
function documentCenterDiagnosticsLabel(row) {
  if (row.diagnosticsSummary) return row.diagnosticsSummary;
  const notable = (row.diagnostics ?? []).filter((d) => d.severity !== "info");
  if (!notable.length) return "\u2014";
  return notable.map((d) => d.code).join(", ");
}

// src/ui/document-center-view.ts
var DOCUMENT_CENTER_VIEW_TYPE = "wiki-sync-document-center-view";
var DocumentCenterView = class extends import_obsidian19.ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
    this.filter = {};
    this.sortKey = "localPath";
    this.rows = [];
    this.checkingRemote = false;
    this.panel = "files";
    this.selected = /* @__PURE__ */ new Set();
    this.listScrollTop = 0;
    this.listViewportHeight = 640;
    this.batchPreview = null;
    this.batchCancelRequested = false;
    this.batchRunning = false;
    this.expanded = /* @__PURE__ */ new Set();
  }
  getViewType() {
    return DOCUMENT_CENTER_VIEW_TYPE;
  }
  getDisplayText() {
    return "\u6587\u6863\u7BA1\u7406\u4E2D\u5FC3";
  }
  getIcon() {
    return "layout-dashboard";
  }
  async onOpen() {
    await this.refreshLocalIndex();
  }
  async refreshLocalIndex() {
    const files = [];
    for (const file of this.plugin.app.vault.getMarkdownFiles()) {
      const cache = this.plugin.app.metadataCache.getFileCache(file);
      const frontmatter = cache?.frontmatter ?? {};
      const title = typeof frontmatter.title === "string" ? frontmatter.title : file.basename;
      let markdown;
      try {
        markdown = await this.plugin.app.vault.cachedRead(file);
      } catch {
        markdown = void 0;
      }
      files.push({ localPath: file.path, title, frontmatter, markdown });
    }
    const mappingRows = await this.loadLocalMappingRows(files);
    const basePresence = {};
    for (const f of files) {
      const states = this.plugin.documentSyncStates ?? {};
      basePresence[f.localPath] = Object.values(states).some(
        (s) => (s.localPath || "").replace(/\\/g, "/") === f.localPath.replace(/\\/g, "/")
      );
    }
    this.rows = aggregateDocumentCenter({
      files,
      mappingRows,
      manifests: this.plugin.documentManifests,
      pushRecords: this.plugin.records,
      pullRecords: this.plugin.pullRecords,
      reviewBatches: this.plugin.reviewBatches,
      history: this.plugin.syncHistory,
      basePresence
    });
    this.render();
  }
  /**
   * P2-03: update only changed/removed paths via mergeDocumentCenterIndex.
   * Mapping-config changes fall back to a full rebuild.
   */
  async refreshLocalIndexPartial(changedPaths, removedPaths = []) {
    const changed = changedPaths.map((path) => path.replace(/\\/g, "/"));
    const removed = removedPaths.map((path) => path.replace(/\\/g, "/"));
    if (changed.some((path) => MAPPING_CONFIG_PATHS.includes(path)) || !this.rows.length) {
      await this.refreshLocalIndex();
      return;
    }
    const files = [];
    for (const path of changed) {
      if (removed.includes(path)) continue;
      const file = this.plugin.app.vault.getAbstractFileByPath(path);
      if (!(file instanceof import_obsidian19.TFile) || file.extension !== "md") continue;
      const cache = this.plugin.app.metadataCache.getFileCache(file);
      const frontmatter = cache?.frontmatter ?? {};
      const title = typeof frontmatter.title === "string" ? frontmatter.title : file.basename;
      files.push({ localPath: file.path, title, frontmatter, markdown: await this.plugin.app.vault.cachedRead(file) });
    }
    const mappingRows = files.length ? await this.loadLocalMappingRows(files) : [];
    const updated = files.length ? aggregateDocumentCenter({
      files,
      mappingRows,
      manifests: this.plugin.documentManifests,
      pushRecords: this.plugin.records,
      pullRecords: this.plugin.pullRecords,
      reviewBatches: this.plugin.reviewBatches,
      history: this.plugin.syncHistory,
      basePresence: Object.fromEntries(files.map((f) => [f.localPath, false]))
    }) : [];
    this.rows = mergeDocumentCenterIndex(this.rows, updated, removed);
    this.render();
  }
  async loadLocalMappingRows(files) {
    if (this.plugin.lastMappingPreview?.rows?.length) {
    }
    for (const path of MAPPING_CONFIG_PATHS) {
      if (!await this.plugin.app.vault.adapter.exists(path)) continue;
      try {
        const text = await this.plugin.app.vault.adapter.read(path);
        const config = parseMappingConfig(text);
        const notes = files.map((file) => ({
          localPath: file.localPath,
          frontmatter: file.frontmatter
        }));
        return buildMappingPreview(notes, config).rows;
      } catch (error) {
        new import_obsidian19.Notice(`\u8BFB\u53D6\u6620\u5C04\u914D\u7F6E\u5931\u8D25\uFF1A${error instanceof Error ? error.message : String(error)}`);
        return this.plugin.lastMappingPreview?.rows ?? [];
      }
    }
    return this.plugin.lastMappingPreview?.rows ?? [];
  }
  render() {
    const root = this.contentEl;
    root.empty();
    root.addClass("wiki-sync-view");
    root.addClass("wiki-sync-document-center");
    root.createEl("h3", { text: "\u6587\u6863\u7BA1\u7406\u4E2D\u5FC3" });
    root.createEl("p", {
      cls: "wiki-sync-muted",
      text: "\u9ED8\u8BA4\u53EA\u6C47\u603B\u672C\u5730 Vault\u3001\u6E05\u5355\u548C\u672C\u673A\u8BB0\u5F55\uFF0C\u6253\u5F00\u672C\u89C6\u56FE\u4E0D\u4F1A\u8BBF\u95EE Wiki.js\u3002"
    });
    const tabs = root.createDiv({ cls: "wiki-sync-doc-tabs" });
    for (const [id, label2] of [
      ["files", "\u6587\u4EF6\u5217\u8868"],
      ["tree", "\u6587\u6863\u96C6\u6811"],
      ["conflicts", "\u51B2\u7A81\u5F85\u529E"],
      ["recycle", "\u56DE\u6536\u7AD9"],
      ["failed", "\u5931\u8D25\u4EFB\u52A1"]
    ]) {
      const btn = tabs.createEl("button", { text: label2, cls: this.panel === id ? "is-active" : "" });
      btn.addEventListener("click", () => {
        this.panel = id;
        if (id === "conflicts") this.filter = { ...this.filter, conflictOnly: true, failedOnly: void 0 };
        else if (id === "failed") this.filter = { ...this.filter, failedOnly: true, conflictOnly: void 0 };
        else this.filter = { ...this.filter, failedOnly: void 0, conflictOnly: void 0 };
        this.render();
      });
    }
    const progress = root.createDiv({ cls: "wiki-sync-muted" });
    const report = this.plugin.lastReport;
    if (report) {
      progress.setText(
        `\u6700\u8FD1\u63A8\u9001\u8FDB\u5EA6\uFF1A\u5171 ${report.items.length} \u9879 \xB7 created/updated/skipped/error \u89C1\u540C\u6B65\u9762\u677F\uFF08\u672C\u89C6\u56FE\u53EA\u5C55\u793A\u72B6\u6001\uFF0C\u4E0D\u81EA\u52A8\u5199\u5165\uFF09`
      );
    } else {
      progress.setText("\u5C1A\u65E0\u672C\u673A\u4F1A\u8BDD\u540C\u6B65\u8FDB\u5EA6\u3002\u5237\u65B0\u672C\u5730\u7D22\u5F15\u4E0D\u4F1A\u8BBF\u95EE\u7F51\u7EDC\u3002");
    }
    const visible = sortDocumentCenterRows(filterDocumentCenterRows(this.rows, this.filter), this.sortKey);
    const counts = countDocumentCenterRows(this.rows);
    root.createEl("p", { text: describeDocumentCenterCounts(counts) });
    new import_obsidian19.Setting(root).setName("\u641C\u7D22").setDesc("\u6309\u6807\u9898\u3001\u8DEF\u5F84\u3001documentId\u3001pageKey \u6216 Wiki \u8DEF\u5F84\u7B5B\u9009\u3002\u4E0D\u4F1A\u6539\u6587\u6863\uFF0C\u4E5F\u4E0D\u4F1A\u8BBF\u95EE\u7F51\u7EDC\u3002").addText((text) => {
      text.setPlaceholder("\u641C\u7D22");
      text.setValue(this.filter.query ?? "");
      text.onChange((value) => {
        this.filter = { ...this.filter, query: value };
        this.listScrollTop = 0;
        this.render();
      });
    });
    new import_obsidian19.Setting(root).setName("\u6587\u6863\u96C6").addText((text) => {
      text.setValue(this.filter.documentId ?? "");
      text.onChange((value) => {
        this.filter = { ...this.filter, documentId: value.trim() || void 0 };
        this.render();
      });
    });
    new import_obsidian19.Setting(root).setName("\u6280\u672F\u7248\u672C").addText((text) => {
      text.setValue(this.filter.version ?? "");
      text.onChange((value) => {
        this.filter = { ...this.filter, version: value.trim() || void 0 };
        this.render();
      });
    });
    new import_obsidian19.Setting(root).setName("Locale").addText((text) => {
      text.setValue(this.filter.locale ?? "");
      text.onChange((value) => {
        this.filter = { ...this.filter, locale: value.trim() || void 0 };
        this.render();
      });
    });
    new import_obsidian19.Setting(root).setName("\u63A8\u9001\u72B6\u6001").addText((text) => {
      text.setPlaceholder("synced / conflict / unmapped \u2026");
      text.setValue(this.filter.pushStatus ?? "");
      text.onChange((value) => {
        this.filter = { ...this.filter, pushStatus: value.trim() || void 0 };
        this.render();
      });
    });
    new import_obsidian19.Setting(root).setName("\u5BA1\u6838\u72B6\u6001").addText((text) => {
      text.setValue(this.filter.reviewStatus ?? "");
      text.onChange((value) => {
        this.filter = { ...this.filter, reviewStatus: value.trim() || void 0 };
        this.render();
      });
    });
    new import_obsidian19.Setting(root).setName("\u6392\u5E8F").addDropdown((dropdown) => {
      dropdown.addOption("localPath", "\u8DEF\u5F84");
      dropdown.addOption("title", "\u6807\u9898");
      dropdown.addOption("pushStatus", "\u63A8\u9001\u72B6\u6001");
      dropdown.addOption("lastSyncedAt", "\u6700\u8FD1\u540C\u6B65");
      dropdown.setValue(this.sortKey);
      dropdown.onChange((value) => {
        this.sortKey = value;
        this.listScrollTop = 0;
        this.render();
      });
    });
    const actions = root.createDiv({ cls: "wiki-sync-actions" });
    this.button(actions, "\u5237\u65B0\u672C\u5730\u7D22\u5F15", () => {
      void this.refreshLocalIndex();
    });
    this.button(actions, "\u68C0\u67E5\u8FDC\u7AEF", () => {
      void this.checkRemote();
    });
    this.button(actions, "\u6253\u5F00\u6620\u5C04\u914D\u7F6E", () => {
      void openMappingConfig(this.plugin);
    });
    this.button(actions, "\u6279\u91CF\u8BA1\u5212\u9884\u89C8\uFF08\u4E0D\u81EA\u52A8\u5199\u5165\uFF09", () => {
      this.showBatchPreview(visible);
    });
    this.button(actions, "\u5168\u9009\u5F53\u524D\u5217\u8868", () => {
      for (const row of visible) this.selected.add(row.localPath);
      new import_obsidian19.Notice(`\u5DF2\u9009 ${this.selected.size} \u9879\uFF08\u4EC5\u672C\u5730\u9009\u62E9\uFF0C\u4E0D\u4F1A\u5199\u5165\uFF09`);
      this.render();
    });
    this.button(actions, "\u6E05\u7A7A\u9009\u62E9", () => {
      this.selected.clear();
      this.render();
    });
    if (this.batchPreview) this.renderBatchPreviewPanel(root, this.batchPreview);
    if (this.panel === "tree") {
      this.renderTree(root, buildDocumentCenterTree(visible));
      return;
    }
    if (this.panel === "conflicts") {
      this.renderConflictTodos(root, visible);
      return;
    }
    if (this.panel === "recycle") {
      this.renderRecycleBin(root);
      return;
    }
    if (this.panel === "failed") {
      this.renderFailed(root, listFailedTasks(visible));
      return;
    }
    const narrow = root.clientWidth > 0 && root.clientWidth < 720;
    if (narrow) this.renderCards(root, visible);
    else this.renderTable(root, visible);
  }
  showBatchPreview(rows) {
    const selectedRows = rows.filter((row) => this.selected.has(row.localPath));
    const target = selectedRows.length ? selectedRows : rows.slice(0, 50);
    this.batchPreview = buildBatchPlanPreview(target);
    this.batchCancelRequested = false;
    this.render();
  }
  renderBatchPreviewPanel(root, preview) {
    const panel = root.createDiv({ cls: "wiki-sync-batch-preview" });
    panel.createEl("h3", { text: "\u6279\u91CF\u8BA1\u5212\u9884\u89C8" });
    panel.createEl("p", { cls: "wiki-sync-muted", text: preview.modeLabel });
    panel.createEl("p", { text: preview.summary });
    const list2 = panel.createEl("ul");
    for (const item of preview.items.slice(0, 100)) {
      list2.createEl("li", { text: `${item.action}: ${item.localPath} \u2014 ${item.reason}` });
    }
    if (preview.items.length > 100) {
      panel.createEl("p", { cls: "wiki-sync-muted", text: `\u2026\u53E6\u6709 ${preview.items.length - 100} \u9879\u672A\u5C55\u5F00\u663E\u793A` });
    }
    const actions = panel.createDiv({ cls: "wiki-sync-actions" });
    this.button(actions, "\u9010\u9879\u6253\u5F00\u9884\u89C8/\u5408\u5E76\uFF08\u5B89\u5168\u95E8\u7981\u590D\u7528\u5355\u9879\u6D41\u7A0B\uFF09", () => {
      void this.runBatchOpenFlows(preview);
    });
    this.button(actions, this.batchRunning ? "\u8BF7\u6C42\u53D6\u6D88" : "\u5173\u95ED\u9884\u89C8", () => {
      if (this.batchRunning) {
        this.batchCancelRequested = true;
        new import_obsidian19.Notice("\u5DF2\u8BF7\u6C42\u53D6\u6D88\u6279\u91CF\u6253\u5F00");
        return;
      }
      this.batchPreview = null;
      this.render();
    });
  }
  async runBatchOpenFlows(preview) {
    if (this.batchRunning) {
      new import_obsidian19.Notice("\u6279\u91CF\u6253\u5F00\u4ECD\u5728\u8FDB\u884C");
      return;
    }
    this.batchRunning = true;
    this.batchCancelRequested = false;
    const notice = new import_obsidian19.Notice("\u6B63\u5728\u6309\u8BA1\u5212\u9010\u9879\u6253\u5F00\u2026", 0);
    try {
      const { results, cancelled } = await runBatchOpenSingleItemFlows({
        preview,
        shouldCancel: () => this.batchCancelRequested,
        onProgress: (done, total, item) => {
          notice.setMessage(`\u6279\u91CF\u6253\u5F00 ${done + 1}/${total}\uFF1A${item.localPath}`);
        },
        openItem: async (item) => {
          const row = this.rows.find((entry) => entry.localPath === item.localPath);
          if (!row) throw new Error(`\u627E\u4E0D\u5230\u884C ${item.localPath}`);
          if (item.action === "open-merge") {
            this.openConflict(row);
            return;
          }
          if (item.action === "push-preview") {
            await this.previewPush(row);
            return;
          }
          if (item.action === "pull-preview") {
            await this.previewPull(row);
            return;
          }
        }
      });
      const opened = results.filter((item) => item.status === "opened").length;
      const failed = results.filter((item) => item.status === "failed").length;
      notice.hide();
      new import_obsidian19.Notice(
        cancelled ? `\u6279\u91CF\u6253\u5F00\u5DF2\u53D6\u6D88\uFF1A\u6210\u529F\u6253\u5F00 ${opened}\uFF0C\u5931\u8D25 ${failed}` : `\u6279\u91CF\u6253\u5F00\u5B8C\u6210\uFF1A\u6210\u529F\u6253\u5F00 ${opened}\uFF0C\u5931\u8D25 ${failed}\uFF08\u5747\u4E3A\u5355\u9879\u9884\u89C8\u5165\u53E3\uFF0C\u672A\u7ED5\u8FC7\u5B89\u5168\u95E8\u7981\uFF09`
      );
    } catch (error) {
      notice.hide();
      new import_obsidian19.Notice(`\u6279\u91CF\u6253\u5F00\u5931\u8D25\uFF1A${error instanceof Error ? error.message : String(error)}`);
    } finally {
      this.batchRunning = false;
      this.render();
    }
  }
  renderTree(root, nodes) {
    const box = root.createDiv({ cls: "wiki-sync-doc-tree" });
    const walk = (list2, depth) => {
      for (const node of list2) {
        const row = box.createDiv({ cls: "wiki-sync-doc-tree-row" });
        row.style.paddingLeft = `${depth * 14}px`;
        const expandable = node.children.length > 0;
        const open = this.expanded.has(node.id) || depth < 1;
        const mark = expandable ? open ? "\u25BC" : "\u25B6" : "\u2022";
        const label2 = row.createEl("button", {
          text: `${mark} ${node.label}  (${node.counts.files} \u6587\u4EF6${node.counts.conflicts ? ` \xB7 ${node.counts.conflicts} \u51B2\u7A81` : ""}${node.counts.errors ? ` \xB7 ${node.counts.errors} \u5931\u8D25` : ""})`
        });
        label2.addEventListener("click", () => {
          if (expandable) {
            if (this.expanded.has(node.id)) this.expanded.delete(node.id);
            else this.expanded.add(node.id);
            this.render();
            return;
          }
          if (node.row) void openDocumentCenterFile(this.plugin, node.row.localPath);
        });
        if (node.row) {
          this.button(row, "\u89E3\u51B3\u51B2\u7A81", () => this.openConflict(node.row));
        }
        if (expandable && open) walk(node.children, depth + 1);
      }
    };
    walk(nodes, 0);
  }
  renderConflictTodos(root, rows) {
    const todos = listConflictTodos(rows);
    root.createEl("p", { text: `\u51B2\u7A81\u5F85\u529E ${todos.length} \u9879` });
    for (const item of todos) {
      const card = root.createDiv({ cls: "wiki-sync-doc-card" });
      card.createEl("strong", { text: item.title });
      card.createEl("div", { text: `${item.localPath} \xB7 ${item.source}`, cls: "wiki-sync-muted" });
      if (item.message) card.createEl("div", { text: item.message });
      const actions = card.createDiv({ cls: "wiki-sync-actions" });
      this.button(actions, "\u6253\u5F00", () => void openDocumentCenterFile(this.plugin, item.localPath));
      this.button(actions, "\u89E3\u51B3\u51B2\u7A81", () => void openMergeForPath(this.plugin, item.localPath));
    }
  }
  renderRecycleBin(root) {
    const recycle = buildRecycleBinRows({
      rows: this.rows,
      deletionRecords: this.plugin.deletionRecords,
      tombstones: this.plugin.deletionTombstones
    });
    root.createEl("p", {
      text: `\u56DE\u6536\u7AD9 ${recycle.length} \u6761\uFF08drop \u4E0D\u5220\u672C\u5730\uFF1B\u53EF\u6253\u5F00\u5220\u9664\u9884\u89C8\u786E\u8BA4\u8FDC\u7AEF\u5220\u9664\uFF09`
    });
    for (const item of recycle) {
      const card = root.createDiv({ cls: "wiki-sync-doc-card" });
      card.createEl("strong", { text: item.localPath });
      card.createEl("div", {
        text: `${item.status} \xB7 ${item.remotePath ?? "\u2014"} \xB7 ${item.remotePageId ?? "\u2014"}`,
        cls: "wiki-sync-muted"
      });
      if (item.message) card.createEl("div", { text: item.message });
      const actions = card.createDiv({ cls: "wiki-sync-actions" });
      this.button(actions, "\u6253\u5F00\u672C\u5730", () => void openDocumentCenterFile(this.plugin, item.localPath));
      this.button(actions, "\u5220\u9664\u9884\u89C8", () => void openDeletionPreviewForPath(this.plugin, item.localPath));
    }
  }
  renderFailed(root, rows) {
    root.createEl("p", { text: `\u5931\u8D25/\u5F85\u6062\u590D ${rows.length} \u9879\uFF08\u53EF\u91CD\u8BD5\u6253\u5F00\u63A8\u9001/\u62C9\u53D6\u9762\u677F\uFF0C\u4E0D\u4F1A\u81EA\u52A8\u5199\u5165\uFF09` });
    for (const row of rows) {
      const card = root.createDiv({ cls: "wiki-sync-doc-card" });
      card.createEl("strong", { text: row.title });
      card.createEl("div", { text: row.localPath, cls: "wiki-sync-muted" });
      card.createEl("div", { text: row.lastError || row.pushStatus });
      const actions = card.createDiv({ cls: "wiki-sync-actions" });
      this.button(actions, "\u6253\u5F00", () => void openDocumentCenterFile(this.plugin, row.localPath));
      this.button(actions, "\u91CD\u8BD5\u63A8\u9001\u9884\u89C8", () => void this.previewPush(row));
      this.button(actions, "\u91CD\u8BD5\u62C9\u53D6\u9884\u89C8", () => void this.previewPull(row));
      this.button(actions, "\u89E3\u51B3\u51B2\u7A81", () => this.openConflict(row));
    }
  }
  renderTable(root, rows) {
    const useVirtual = rows.length > 200;
    const scroller = root.createDiv({ cls: "wiki-sync-virtual-scroll" });
    scroller.style.maxHeight = "640px";
    scroller.style.overflow = "auto";
    scroller.style.position = "relative";
    const table = scroller.createEl("table", { cls: "wiki-sync-doc-table" });
    const head = table.createEl("thead").createEl("tr");
    for (const label2 of ["\u9009", "\u6587\u6863", "\u76EE\u6807", "\u6587\u6863\u96C6", "\u6280\u672F\u7248\u672C", "\u63A8\u9001", "\u62C9\u53D6", "\u5BA1\u6838", "\u7FFB\u8BD1", "\u8BCA\u65AD", "\u6700\u8FD1\u64CD\u4F5C", "\u64CD\u4F5C"]) {
      head.createEl("th", { text: label2 });
    }
    const body = table.createEl("tbody");
    const viewportHeight = Math.max(120, scroller.clientHeight || this.listViewportHeight);
    this.listViewportHeight = viewportHeight;
    const itemHeight = 44;
    const window2 = computeVirtualWindow({
      total: rows.length,
      scrollTop: this.listScrollTop,
      viewportHeight,
      itemHeight
    });
    if (useVirtual) {
      root.createEl("p", {
        cls: "wiki-sync-muted",
        text: `\u865A\u62DF\u5217\u8868\uFF1A\u663E\u793A ${window2.start + 1}-${window2.end} / ${rows.length}\uFF08\u6EDA\u52A8 ${Math.round(this.listScrollTop)}px\uFF09`
      });
      const topPad = body.createEl("tr");
      const topCell = topPad.createEl("td");
      topCell.colSpan = 12;
      topCell.style.height = `${window2.offset}px`;
      topCell.style.padding = "0";
      topCell.style.border = "none";
    }
    const visibleRows = useVirtual ? sliceVirtualWindow(rows, window2) : rows;
    for (const row of visibleRows) {
      const tr = body.createEl("tr");
      const selectTd = tr.createEl("td");
      const checkbox = selectTd.createEl("input");
      checkbox.type = "checkbox";
      checkbox.checked = this.selected.has(row.localPath);
      checkbox.addEventListener("change", () => {
        if (checkbox.checked) this.selected.add(row.localPath);
        else this.selected.delete(row.localPath);
      });
      const doc = tr.createEl("td");
      doc.createEl("div", { text: row.title, cls: "wiki-sync-doc-title" });
      doc.createEl("div", { text: row.localPath, cls: "wiki-sync-muted" });
      tr.createEl("td", { text: documentCenterTargetLabel(row) });
      tr.createEl("td", { text: row.documentId ?? "\u2014" });
      tr.createEl("td", { text: row.version ? `${row.version}${row.versionStatus ? ` (${row.versionStatus})` : ""}` : "\u2014" });
      tr.createEl("td", { text: row.pushStatus });
      tr.createEl("td", { text: row.pullStatus ?? "not-pulled" });
      tr.createEl("td", { text: row.reviewStatus ?? "none" });
      tr.createEl("td", { text: row.translationStale ? "\u6E90\u8BED\u8A00\u5DF2\u66F4\u65B0/\u7FFB\u8BD1\u8FC7\u671F" : "\u6700\u65B0" });
      const diagTd = tr.createEl("td");
      diagTd.createEl("div", { text: documentCenterDiagnosticsLabel(row), cls: row.diagnosticsSummary ? "wiki-sync-error" : "wiki-sync-muted" });
      if (row.diagnostics?.length) {
        diagTd.title = row.diagnostics.map((d) => `${d.severity}: ${d.code} \u2014 ${d.message}`).join("\n");
      }
      tr.createEl("td", { text: this.recentLabel(row) });
      this.renderRowActions(tr.createEl("td"), row);
    }
    if (useVirtual) {
      const bottomPad = body.createEl("tr");
      const bottomCell = bottomPad.createEl("td");
      bottomCell.colSpan = 12;
      const bottomHeight = Math.max(0, window2.scrollHeight - window2.offset - visibleRows.length * itemHeight);
      bottomCell.style.height = `${bottomHeight}px`;
      bottomCell.style.padding = "0";
      bottomCell.style.border = "none";
      scroller.scrollTop = this.listScrollTop;
      scroller.addEventListener("scroll", () => {
        const next = scroller.scrollTop;
        if (Math.abs(next - this.listScrollTop) < 1) return;
        this.listScrollTop = next;
        this.listViewportHeight = scroller.clientHeight || this.listViewportHeight;
        this.render();
      }, { passive: true });
    }
  }
  renderCards(root, rows) {
    const list2 = root.createDiv({ cls: "wiki-sync-doc-cards" });
    for (const row of rows) {
      const card = list2.createDiv({ cls: "wiki-sync-doc-card" });
      card.createEl("strong", { text: row.title });
      card.createEl("div", { text: row.localPath, cls: "wiki-sync-muted" });
      card.createEl("div", { text: documentCenterTargetLabel(row) });
      card.createEl("div", {
        text: `\u63A8\u9001 ${row.pushStatus}  \xB7  \u62C9\u53D6 ${row.pullStatus ?? "not-pulled"}  \xB7  \u5BA1\u6838 ${row.reviewStatus ?? "none"}  \xB7  \u7FFB\u8BD1 ${row.translationStale ? "\u8FC7\u671F" : "\u6700\u65B0"}`
      });
      card.createEl("div", {
        cls: row.diagnosticsSummary ? "wiki-sync-error" : "wiki-sync-muted",
        text: `\u8BCA\u65AD\uFF1A${documentCenterDiagnosticsLabel(row)}`
      });
      this.renderRowActions(card.createDiv({ cls: "wiki-sync-actions" }), row);
    }
  }
  renderRowActions(parent, row) {
    this.button(parent, "\u6253\u5F00", () => void openDocumentCenterFile(this.plugin, row.localPath));
    this.button(parent, "\u63A8\u9001", () => void this.previewPush(row));
    this.button(parent, "\u62C9\u53D6", () => void this.previewPull(row));
    this.button(parent, "\u67E5\u770B\u8BB0\u5F55", () => this.showHistory(row));
    this.button(parent, "\u89E3\u51B3\u51B2\u7A81", () => this.openConflict(row));
  }
  recentLabel(row) {
    const at = row.lastSyncedAt ?? row.lastPulledAt;
    if (!at) return row.lastOperator ?? "\u2014";
    const stamp = new Date(at).toLocaleString();
    return row.lastOperator ? `${stamp}  \xB7  ${row.lastOperator}` : stamp;
  }
  button(parent, label2, onClick) {
    const button = parent.createEl("button", { text: label2 });
    button.addEventListener("click", onClick);
  }
  async previewPush(row) {
    const file = this.plugin.app.vault.getAbstractFileByPath(row.localPath);
    if (!(file instanceof import_obsidian19.TFile)) {
      new import_obsidian19.Notice(`\u627E\u4E0D\u5230\u6587\u4EF6\uFF1A${row.localPath}`);
      return;
    }
    await this.plugin.app.workspace.getLeaf(true).openFile(file);
    await this.plugin.activateView();
    new import_obsidian19.Notice(`\u5DF2\u6253\u5F00\u63A8\u9001\u9762\u677F\uFF0C\u8BF7\u5148\u67E5\u770B ${row.localPath} \u7684\u540C\u6B65\u8BA1\u5212\u518D\u6267\u884C\u3002\u4E0D\u4F1A\u6279\u91CF\u8986\u76D6\u3002`);
  }
  async previewPull(row) {
    await this.plugin.activatePullView();
    new import_obsidian19.Notice(`\u5DF2\u6253\u5F00\u62C9\u53D6\u9762\u677F\u3002\u9ED8\u8BA4\u53EA\u5E94\u66F4\u65B0\u672C\u5730\u672A\u53D8\u5316\u7684\u9875\u9762\uFF1A${row.localPath}`);
  }
  showHistory(row) {
    const lines = historyLinesForPath(this.plugin, row.localPath);
    const remote = [row.remotePageId ? `\u8FDC\u7AEF Page ID\uFF1A${row.remotePageId}` : "", row.remotePath ? `\u8FDC\u7AEF\u8DEF\u5F84\uFF1A${row.remotePath}` : ""].filter(Boolean);
    new import_obsidian19.Notice(["\u672C\u5730\u540C\u6B65\u8BB0\u5F55\uFF1A", ...remote, ...lines].join("\n"), 0);
  }
  openConflict(row) {
    void openMergeForPath(this.plugin, row.localPath);
  }
  async checkRemote() {
    if (this.checkingRemote) return;
    const visible = filterDocumentCenterRows(this.rows, this.filter);
    new import_obsidian19.Notice(`\u68C0\u67E5\u8FDC\u7AEF\u53EA\u4F1A\u9488\u5BF9\u5F53\u524D\u7B5B\u9009\u7684 ${visible.length} \u7BC7\u6587\u6863\u8BBF\u95EE Wiki.js\uFF0C\u4E0D\u4F1A\u5728\u6253\u5F00\u89C6\u56FE\u65F6\u81EA\u52A8\u6267\u884C\u3002`);
    try {
      this.plugin.assertConfigured();
    } catch (error) {
      new import_obsidian19.Notice(error instanceof Error ? error.message : String(error));
      return;
    }
    this.checkingRemote = true;
    try {
      const siteId = this.plugin.settings.siteId;
      const { WikiJsClient: WikiJsClient2 } = await Promise.resolve().then(() => (init_wiki_client(), wiki_client_exports));
      const { PageCatalogApi: PageCatalogApi2 } = await Promise.resolve().then(() => (init_page_catalog(), page_catalog_exports));
      const client = new WikiJsClient2(this.plugin.settings.baseUrl, this.plugin.settings.apiToken);
      const catalog = new PageCatalogApi2(client.http);
      const locales = [...new Set(visible.map((row) => row.locale).filter((item) => Boolean(item)))];
      const codes = locales.length ? locales : this.plugin.settings.locale ? [this.plugin.settings.locale] : ["en"];
      let complete = true;
      const remotePaths = /* @__PURE__ */ new Set();
      for (const locale of codes) {
        const result = await catalog.scan(siteId, locale);
        complete = complete && result.complete;
        for (const page of result.entries) remotePaths.add(`${page.locale}::${page.path}`);
      }
      const missing = visible.filter((row) => row.remotePath && !remotePaths.has(`${row.locale ?? ""}::${row.remotePath}`));
      new import_obsidian19.Notice(
        complete ? `\u8FDC\u7AEF\u68C0\u67E5\u5B8C\u6210\uFF1A\u7B5B\u9009\u8303\u56F4\u5185 ${visible.length} \u7BC7\uFF0C\u76EE\u5F55\u547D\u4E2D ${remotePaths.size} \u6761\u8DEF\u5F84\uFF0C\u672A\u547D\u4E2D ${missing.length} \u7BC7\u3002\u672A\u4FEE\u6539\u672C\u5730\u6587\u4EF6\u3002` : `\u8FDC\u7AEF\u76EE\u5F55\u4E0D\u5B8C\u6574\uFF0C\u672A\u63A8\u65AD\u5220\u9664\u3002\u76EE\u5F55\u547D\u4E2D ${remotePaths.size} \u6761\u8DEF\u5F84\u3002\u672A\u4FEE\u6539\u672C\u5730\u6587\u4EF6\u3002`,
        0
      );
    } catch (error) {
      new import_obsidian19.Notice(`\u68C0\u67E5\u8FDC\u7AEF\u5931\u8D25\uFF1A${error instanceof Error ? error.message : String(error)}`);
    } finally {
      this.checkingRemote = false;
    }
  }
};

// src/plugin/sync-commands.ts
var import_obsidian22 = require("obsidian");
init_wiki_client();

// src/content/frontmatter.ts
init_browser();
function parseMarkdownFrontmatter(markdown) {
  const match = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) return void 0;
  try {
    const parsed = parse(match[1]);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed;
    }
  } catch {
    return void 0;
  }
  return void 0;
}

// src/plugin/sync-commands.ts
init_markdown();
init_sections();
init_links2();
init_vault();

// src/storage/records.ts
init_identity2();
function syncedPageRecord(input) {
  return {
    identity: input.identity ?? input.previous?.identity ?? legacyDocumentIdentity(input.localPath, input.remotePath),
    localPath: input.localPath,
    siteId: input.siteId,
    remotePath: input.remotePath,
    remotePageId: input.remotePageId,
    lastSyncedLocalHash: input.localHash,
    lastSyncedRemoteHash: input.remoteHash,
    ...input.remoteRevisionId ? { remoteRevisionId: input.remoteRevisionId } : {},
    lastSyncedAt: input.syncedAt,
    status: "synced"
  };
}
function captureRemoteBaseline(input) {
  return {
    ...input.previous,
    siteId: input.siteId,
    remotePath: input.remotePath,
    remotePageId: input.remotePageId,
    lastSyncedRemoteHash: input.remoteHash,
    lastSyncedAt: input.capturedAt,
    status: "synced",
    lastError: void 0
  };
}
function pendingPageRecord(input) {
  const sameSite = input.previous?.siteId === input.siteId;
  const record = {
    identity: input.identity ?? input.previous?.identity ?? legacyDocumentIdentity(input.localPath, input.remotePath),
    localPath: input.localPath,
    siteId: input.siteId,
    remotePath: input.remotePath,
    remotePageId: input.remotePageId ?? (sameSite ? input.previous?.remotePageId : void 0),
    lastSyncedLocalHash: input.previous?.lastSyncedLocalHash ?? "",
    lastSyncedRemoteHash: sameSite ? input.previous?.lastSyncedRemoteHash ?? "" : "",
    remoteRevisionId: sameSite ? input.previous?.remoteRevisionId : void 0,
    lastSyncedAt: input.previous?.lastSyncedAt ?? 0,
    status: input.status,
    lastError: input.message
  };
  if (input.observedRemoteHash) record.observedRemoteHash = input.observedRemoteHash;
  return record;
}
function errorPageRecord(input) {
  return pendingPageRecord({ ...input, status: "error" });
}

// src/sync/claim.ts
function applyClaimDecision(input) {
  const { proposal, choice } = input;
  if (choice === "defer") {
    return { choice: "defer", action: "skipped", message: "\u5DF2\u6682\u4E0D\u5904\u7406\uFF0C\u672A\u6539\u5199\u672C\u5730\u7B14\u8BB0\u6216\u8FDC\u7AEF\u9875\u9762" };
  }
  if (choice === "accept-local") {
    if (!input.confirmOverwriteRemote) {
      throw new Error("\u4EE5\u672C\u5730\u4E3A\u51C6\u4F1A\u628A\u672C\u5730\u5185\u5BB9\u63A8\u9001\u5230 Wiki.js \u5E76\u8986\u76D6\u8FDC\u7AEF\u9875\u9762\uFF0C\u8BF7\u518D\u6B21\u786E\u8BA4");
    }
    return {
      choice: "accept-local",
      shouldWrite: true,
      message: "\u5DF2\u786E\u8BA4\u4EE5\u672C\u5730\u4E3A\u51C6\uFF0C\u5C06\u628A\u672C\u5730\u5185\u5BB9\u63A8\u9001\u5230 Wiki.js"
    };
  }
  if (choice === "record-state-only") {
    const status = proposal.previous?.lastSyncedLocalHash && proposal.previous.lastSyncedRemoteHash ? "remote-changed" : "adopt";
    return {
      choice: "record-state-only",
      record: pendingPageRecord({
        previous: proposal.previous,
        identity: proposal.identity,
        localPath: proposal.localPath,
        siteId: proposal.siteId,
        remotePath: proposal.remotePath,
        remotePageId: proposal.remotePageId,
        observedRemoteHash: proposal.remoteHash ?? void 0,
        status,
        message: "\u5DF2\u8BB0\u5F55\u5F53\u524D\u672C\u5730\u4E0E\u8FDC\u7AEF\u72B6\u6001\uFF0C\u672A\u62C9\u53D6\u6B63\u6587\uFF0C\u4E5F\u672A\u5EFA\u7ACB\u65E0\u6B67\u4E49\u7684\u540C\u6B65\u57FA\u7EBF"
      }),
      action: "skipped",
      message: "\u5DF2\u8BB0\u5F55\u5F53\u524D\u72B6\u6001\uFF08\u4E0D\u62C9\u53D6\uFF09\u3002\u672C\u5730\u7B14\u8BB0\u672A\u6539\u5199\uFF0C\u540C\u6B65\u8BB0\u5F55\u4FDD\u6301\u4FDD\u62A4\u72B6\u6001\uFF0C\u540E\u7EED\u4E0D\u4F1A\u628A\u5185\u5BB9\u4ECD\u4E0D\u540C\u7684\u4E24\u7AEF\u5F53\u4F5C\u5DF2\u540C\u6B65\u800C\u8DF3\u8FC7"
    };
  }
  if (!proposal.remotePageId) {
    throw new Error("\u65E0\u6CD5\u8BFB\u53D6\u8FDC\u7AEF\u9875\u9762\uFF0C\u4E0D\u80FD\u4ECE\u8FDC\u7AEF\u8986\u76D6\u672C\u5730");
  }
  if (!proposal.remoteContent && proposal.remoteContent !== "") {
    throw new Error("\u65E0\u6CD5\u8BFB\u53D6\u8FDC\u7AEF\u6B63\u6587\uFF0C\u4E0D\u80FD\u4ECE\u8FDC\u7AEF\u8986\u76D6\u672C\u5730\u3002\u5199\u5165\u524D\u4E8C\u6B21 GET \u9700\u8981 withContent=true \u4E14\u5177\u5907\u8BFB\u53D6\u6E90\u7801\u6743\u9650");
  }
  if (!input.confirmOverwriteLocal) {
    throw new Error("\u4ECE\u8FDC\u7AEF\u8986\u76D6\u672C\u5730\u4F1A\u6539\u5199\u5F53\u524D\u7B14\u8BB0\uFF0C\u8BF7\u518D\u6B21\u786E\u8BA4");
  }
  if (input.unsavedLocalChanges) {
    throw new Error("\u5F53\u524D\u7B14\u8BB0\u6709\u672A\u4FDD\u5B58\u7684\u4FEE\u6539\uFF0C\u5DF2\u963B\u6B62\u4ECE\u8FDC\u7AEF\u8986\u76D6\u672C\u5730\u3002\u8BF7\u5148\u4FDD\u5B58\u6216\u653E\u5F03\u672C\u5730\u7F16\u8F91\u540E\u518D\u8BD5");
  }
  if (input.targetOccupiedByOther) {
    throw new Error("\u76EE\u6807\u8DEF\u5F84\u5DF2\u88AB\u5176\u4ED6\u7B14\u8BB0\u5360\u7528\uFF0C\u5DF2\u963B\u6B62\u4ECE\u8FDC\u7AEF\u8986\u76D6\u672C\u5730\uFF0C\u907F\u514D\u5199\u9519\u6587\u4EF6");
  }
  return {
    choice: "overwrite-local-from-remote",
    shouldPull: true,
    message: "\u5DF2\u786E\u8BA4\u4ECE\u8FDC\u7AEF\u8986\u76D6\u672C\u5730\uFF0C\u5C06\u4E0B\u8F7D Wiki.js \u6B63\u6587\u5E76\u5199\u5165\u5F53\u524D\u7B14\u8BB0\uFF0C\u518D\u5EFA\u7ACB\u540C\u6B65\u57FA\u7EBF"
  };
}
function claimOverwriteMarkdown(input) {
  const remote = input.remoteContent.replace(/\r\n/g, "\n");
  if (looksLikeFrontmatter(remote)) return remote.endsWith("\n") ? remote : `${remote}
`;
  const lines = [
    "---",
    ...input.title ? [`title: ${yamlQuote(input.title)}`] : [],
    "wikiPath: " + yamlQuote(input.remotePath),
    "wikiLocale: " + yamlQuote(input.locale),
    ...input.remotePageId ? [`wikiPageId: ${yamlQuote(input.remotePageId)}`] : [],
    ...input.siteId ? [`wikiSiteId: ${yamlQuote(input.siteId)}`] : [],
    "---",
    "",
    remote.replace(/^\n+/, "")
  ];
  const text = lines.join("\n");
  return text.endsWith("\n") ? text : `${text}
`;
}
function excerptForClaim(text, limit = 280) {
  const normalized = (text ?? "").replace(/\r\n/g, "\n").trim();
  if (!normalized) return "\uFF08\u7A7A\uFF09";
  return normalized.length <= limit ? normalized : `${normalized.slice(0, limit)}\u2026`;
}
function buildSyncedRecordAfterOverwrite(input) {
  if (!input.proposal.remotePageId) {
    throw new Error("\u8986\u76D6\u672C\u5730\u540E\u7F3A\u5C11\u8FDC\u7AEF\u9875\u9762 ID\uFF0C\u4E0D\u80FD\u5EFA\u7ACB\u540C\u6B65\u57FA\u7EBF");
  }
  return syncedPageRecord({
    previous: input.proposal.previous,
    identity: input.proposal.identity,
    localPath: input.proposal.localPath,
    siteId: input.proposal.siteId,
    remotePath: input.proposal.remotePath,
    remotePageId: input.proposal.remotePageId,
    localHash: input.localHash,
    remoteHash: input.remoteHash,
    syncedAt: input.at ?? Date.now()
  });
}
function looksLikeFrontmatter(text) {
  return text.startsWith("---\n") || text.startsWith("---\r\n");
}
function yamlQuote(value) {
  if (/^[\w./-]+$/u.test(value)) return value;
  return JSON.stringify(value);
}

// src/sync/engine.ts
var import_obsidian20 = require("obsidian");
init_marked_esm();
init_wiki_client();

// src/content/locale.ts
function resolveWikiLocale(requested, locales) {
  const active = unique2(locales?.active ?? []);
  const primary = locales?.primary?.trim() ?? "";
  const wanted = requested.trim();
  if (active.length === 0) {
    return { locale: wanted || primary || "zh" };
  }
  if (!wanted) {
    return { locale: matchCode(primary, active) ?? (primary || active[0]) };
  }
  const exact = matchCode(wanted, active);
  if (exact) {
    return exact === wanted ? { locale: exact } : { locale: exact, remappedFrom: wanted };
  }
  const language = wanted.split("-")[0].toLowerCase();
  const matches = active.filter((code) => code.split("-")[0].toLowerCase() === language);
  if (matches.length === 1) {
    return { locale: matches[0], remappedFrom: wanted };
  }
  if (matches.length > 1) {
    throw new Error(
      `\u8BED\u8A00 ${wanted} \u5BF9\u5E94\u591A\u4E2A\u5DF2\u542F\u7528\u8BED\u8A00\uFF08${matches.join("\u3001")}\uFF09\u3002\u8BF7\u628A wikiLocale \u5199\u6210\u5176\u4E2D\u4E4B\u4E00\uFF0C\u5426\u5219\u9875\u9762\u4E0D\u4F1A\u51FA\u73B0\u5728\u7F51\u7AD9\u4E0A\u3002`
    );
  }
  throw new Error(
    `\u7AD9\u70B9\u542F\u7528\u7684\u8BED\u8A00\u662F ${active.join("\u3001")}\uFF0C\u5F53\u524D\u5199\u7684\u662F ${wanted}\u3002Wiki.js \u53EA\u5C55\u793A\u5DF2\u542F\u7528\u8BED\u8A00\u7684\u9875\u9762\uFF0C\u6240\u4EE5\u8FD9\u6B21\u6CA1\u6709\u540C\u6B65\u3002\u8BF7\u628A\u63D2\u4EF6\u9ED8\u8BA4\u8BED\u8A00\u6216\u7B14\u8BB0\u7684 wikiLocale \u6539\u6210 ${primary || active[0]}\u3002`
  );
}
function publicPagePath(wikiPath, locale, locales) {
  const primary = locales?.primary?.trim() ?? "";
  const prefixed = Boolean(locales?.forcePrefix) || primary !== "" && locale !== primary;
  if (wikiPath === "home" || wikiPath === "") {
    return prefixed ? `/${locale}` : "/";
  }
  return prefixed ? `/${locale}/${wikiPath}` : `/${wikiPath}`;
}
function matchCode(wanted, active) {
  if (!wanted) return void 0;
  return active.find((code) => code.toLowerCase() === wanted.toLowerCase());
}
function unique2(values) {
  const seen = /* @__PURE__ */ new Set();
  const result = [];
  for (const value of values) {
    const trimmed = value.trim();
    const key = trimmed.toLowerCase();
    if (!trimmed || seen.has(key)) continue;
    seen.add(key);
    result.push(trimmed);
  }
  return result;
}

// src/sync/engine.ts
init_version_code();
init_core_bridge();
init_live_v2_sync();
init_mapping_v2();
init_markdown();
init_paths();
init_vault();
init_links2();
init_types();
init_types();

// src/sync/content-hash.ts
init_paths();
var LOCAL_HASH_FORMAT_VERSION = 2;
async function hashLocalSyncContent(input) {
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
      assetHashes: input.assetHashes
    })
  );
}

// src/sync/executor.ts
function planMessage(plan, extras = []) {
  const detail = reasonMessage2(plan);
  return [detail, ...extras].filter(Boolean).join("\uFF1B");
}
function reasonMessage2(plan) {
  switch (plan.reason) {
    case "unchanged":
      return "\u672C\u5730\u548C\u8FDC\u7AEF\u90FD\u6CA1\u6709\u53D8\u5316";
    case "legacy-baseline-capture":
      return "\u5DF2\u8BB0\u5F55\u8FDC\u7AEF\u57FA\u7EBF\uFF0C\u672A\u8986\u76D6\u9875\u9762";
    case "local-changed":
      return "\u4EC5\u672C\u5730\u6709\u53D8\u5316";
    case "legacy-local-changed":
      return "\u5347\u7EA7\u540E\u9996\u6B21\u540C\u6B65\uFF1A\u672C\u5730\u6709\u53D8\u5316\uFF0C\u5DF2\u53D1\u5E03\u5E76\u5F00\u59CB\u8BB0\u5F55\u8FDC\u7AEF\u57FA\u7EBF";
    case "remote-changed":
      return "\u8FDC\u7AEF\u9875\u9762\u5DF2\u53D8\u5316\uFF0C\u672A\u8986\u76D6 Wiki.js \u4E0A\u7684\u5185\u5BB9";
    case "remote-missing":
      return "\u8FDC\u7AEF\u9875\u9762\u5DF2\u4E0D\u5B58\u5728\uFF0C\u672A\u81EA\u52A8\u91CD\u5EFA\u6216\u8986\u76D6";
    case "remote-hash-unknown":
    case "legacy-remote-hash-unknown":
      return "\u65E0\u6CD5\u8BFB\u53D6\u8FDC\u7AEF\u5185\u5BB9\u54C8\u5E0C\uFF0C\u672A\u8986\u76D6\u5DF2\u6709\u9875\u9762";
    case "both-changed":
      return "\u672C\u5730\u548C\u8FDC\u7AEF\u90FD\u5DF2\u4FEE\u6539\uFF0C\u5DF2\u963B\u6B62\u8986\u76D6";
    case "unresolved-pending":
      return "\u4E0A\u6B21\u51B2\u7A81\u6216\u8FDC\u7AEF\u53D8\u66F4\u5C1A\u672A\u89E3\u51B3\uFF0C\u5DF2\u963B\u6B62\u8986\u76D6";
    case "adopt-existing":
      return "Wiki.js \u4E0A\u5DF2\u6709\u6B64\u8DEF\u5F84\u7684\u9875\u9762\uFF0C\u4E14\u6CA1\u6709\u53EF\u9760\u540C\u6B65\u57FA\u7EBF\uFF0C\u672A\u8986\u76D6";
    case "create":
      return "\u5C06\u65B0\u5EFA\u9875\u9762";
    case "claimed-local":
      return "\u5DF2\u786E\u8BA4\u4EE5\u672C\u5730\u4E3A\u51C6\uFF0C\u5C06\u63A8\u9001\u5230 Wiki.js";
    case "missing-local-hash":
      return "\u65E0\u6CD5\u8BA1\u7B97\u672C\u5730\u5185\u5BB9\u54C8\u5E0C";
    default:
      return plan.reason ?? "";
  }
}

// src/sync/planner.ts
function decideSync(input) {
  const base = {
    identity: input.identity,
    localPath: input.localPath,
    remotePath: input.remotePath,
    localHash: input.localHash,
    remoteHash: input.remoteHash ?? void 0
  };
  const finish3 = (plan) => lockUnresolvedPending(input, plan);
  if (!input.localHash) {
    return { ...base, action: "error", reason: "missing-local-hash" };
  }
  const baseline = input.baseline;
  if (baseline && isLegacyLocalBaseline(baseline)) {
    const localHash = baseline.lastSyncedLocalHash;
    if (!input.remoteExists) {
      return finish3({
        ...base,
        action: input.localHash === localHash ? "remote-changed" : "conflict",
        reason: "remote-missing"
      });
    }
    if (input.remoteHash == null) {
      return finish3({ ...base, action: "adopt", reason: "legacy-remote-hash-unknown" });
    }
    if (input.localHash === localHash) {
      return finish3({ ...base, action: "skip", reason: "legacy-baseline-capture" });
    }
    return finish3({ ...base, action: "update", reason: "legacy-local-changed" });
  }
  if (!isReliableBaseline(baseline)) {
    if (!input.remoteExists) return finish3({ ...base, action: "create", reason: "create" });
    return finish3({ ...base, action: "adopt", reason: "adopt-existing" });
  }
  const localChanged = input.localHash !== baseline.lastSyncedLocalHash;
  const remoteChanged = !input.remoteExists || input.remoteHash == null || input.remoteHash !== baseline.lastSyncedRemoteHash;
  const action = !localChanged && !remoteChanged ? "skip" : localChanged && !remoteChanged ? "update" : !localChanged && remoteChanged ? "remote-changed" : "conflict";
  const reason = action === "skip" ? "unchanged" : action === "update" ? "local-changed" : action === "conflict" ? "both-changed" : !input.remoteExists ? "remote-missing" : input.remoteHash == null ? "remote-hash-unknown" : "remote-changed";
  return finish3({ ...base, action, reason });
}
function lockUnresolvedPending(input, plan) {
  if (!isUnresolvedPending(input.previousStatus)) return plan;
  if (plan.action === "update" || plan.action === "create" || plan.action === "skip") {
    const locked = input.previousStatus === "remote-changed" ? "remote-changed" : input.previousStatus === "adopt" ? "adopt" : "conflict";
    return {
      ...plan,
      action: locked,
      reason: "unresolved-pending"
    };
  }
  return plan;
}
function isUnresolvedPending(status) {
  return status === "conflict" || status === "remote-changed" || status === "adopt";
}
function isReliableBaseline(baseline) {
  if (!baseline) return false;
  return baseline.lastSyncedLocalHash.trim() !== "" && baseline.lastSyncedRemoteHash.trim() !== "" && baseline.remotePageId.trim() !== "";
}
function isLegacyLocalBaseline(baseline) {
  if (!baseline) return false;
  return baseline.lastSyncedLocalHash.trim() !== "" && baseline.remotePageId.trim() !== "" && baseline.lastSyncedRemoteHash.trim() === "";
}
function baselineFromRecord(record, siteId) {
  if (!record || record.siteId !== siteId || !record.remotePageId) return null;
  return {
    lastSyncedLocalHash: record.lastSyncedLocalHash,
    lastSyncedRemoteHash: record.lastSyncedRemoteHash,
    lastSyncedAt: record.lastSyncedAt,
    remotePageId: record.remotePageId,
    ...record.remoteRevisionId ? { remoteRevisionId: record.remoteRevisionId } : {}
  };
}

// src/sync/record-lookup.ts
function findRecordForNote(records, input) {
  const current = records[input.localPath];
  if (current) return { key: input.localPath, record: current };
  const occupied = new Set([...input.occupiedPaths ?? []].map((path) => path.replace(/\\/g, "/")));
  occupied.add(input.localPath.replace(/\\/g, "/"));
  let fallback;
  for (const [key, record] of Object.entries(records)) {
    if (occupied.has(key.replace(/\\/g, "/"))) continue;
    if (record.siteId && record.siteId !== input.siteId) continue;
    if (matchesMovedRecord(record, input)) {
      return { key, record, migratedFrom: key };
    }
    if (!fallback && looseIdentityMatch(record, input)) {
      fallback = { key, record, migratedFrom: key };
    }
  }
  return fallback;
}
function relocateRecord(records, found, localPath) {
  if (found.key === localPath) return found.record;
  const moved = { ...found.record, localPath };
  delete records[found.key];
  records[localPath] = moved;
  return moved;
}
function matchesMovedRecord(record, input) {
  if (input.remotePageId && record.remotePageId && record.remotePageId === input.remotePageId) return true;
  if (input.identity?.pageKey && record.identity?.pageKey && record.identity.pageKey === input.identity.pageKey) {
    return true;
  }
  return false;
}
function looseIdentityMatch(record, input) {
  if (!input.remotePath || !record.remotePath) return false;
  if (record.remotePath !== input.remotePath) return false;
  const recordLocale = record.identity?.locale;
  const inputLocale = input.identity?.locale;
  if (recordLocale && inputLocale && recordLocale !== inputLocale) return false;
  return true;
}

// src/sync/write-guard.ts
function evaluatePreWriteRemote(input) {
  if (input.action === "create") {
    return input.remoteExists ? { allow: false, reason: "appeared" } : { allow: true, reason: "unchanged" };
  }
  if (!input.remoteExists) return { allow: false, reason: "remote-missing" };
  if (input.latestRemoteHash == null || input.latestRemoteHash === "") {
    return { allow: false, reason: "remote-hash-unknown" };
  }
  if (input.plannedRemoteHash == null || input.plannedRemoteHash === "") {
    return { allow: false, reason: "remote-hash-unknown" };
  }
  if (input.latestRemoteHash !== input.plannedRemoteHash) {
    return { allow: false, reason: "remote-changed" };
  }
  return { allow: true, reason: "unchanged" };
}
async function revalidateRemoteForWrite(input) {
  const page = await input.loadRemote();
  const remoteHash = page ? await input.hashRemote(page) : null;
  const decision = evaluatePreWriteRemote({
    action: input.action,
    plannedRemoteHash: input.plannedRemoteHash,
    latestRemoteHash: remoteHash,
    remoteExists: Boolean(page)
  });
  return { ...decision, page, remoteHash };
}
function preWriteBlockMessage(reason) {
  switch (reason) {
    case "remote-changed":
      return "\u89C4\u5212\u4E4B\u540E\u8FDC\u7AEF\u9875\u9762\u5DF2\u88AB\u4ED6\u4EBA\u4FEE\u6539\uFF0C\u5DF2\u4E2D\u6B62\u5199\u5165";
    case "remote-missing":
      return "\u89C4\u5212\u4E4B\u540E\u8FDC\u7AEF\u9875\u9762\u5DF2\u4E0D\u5B58\u5728\uFF0C\u5DF2\u4E2D\u6B62\u5199\u5165";
    case "remote-hash-unknown":
      return "\u5199\u5165\u524D\u65E0\u6CD5\u518D\u6B21\u786E\u8BA4\u8FDC\u7AEF\u5185\u5BB9\u54C8\u5E0C\uFF0C\u5DF2\u4E2D\u6B62\u5199\u5165";
    case "appeared":
      return "\u89C4\u5212\u4E4B\u540E Wiki.js \u4E0A\u5DF2\u51FA\u73B0\u6B64\u8DEF\u5F84\u7684\u9875\u9762\uFF0C\u5DF2\u4E2D\u6B62\u5199\u5165";
    default:
      return "";
  }
}

// src/sync/engine.ts
init_write_lock();
marked.use({ gfm: true, breaks: false });
async function syncFiles(app, settings, store, files, options2) {
  const startedAt = Date.now();
  const config = options2?.mappingConfig ?? applyMappingDefaults(DEFAULT_MAPPING_CONFIG, {
    siteId: settings.siteId,
    locale: settings.locale
  });
  const items = [];
  if (shouldUseLiveOrchestrator(settings) && store.v2BaseStore) {
    const mapperLoad = await loadLivePathMapper(app, settings);
    if ("error" in mapperLoad) {
      items.push({ localPath: "", action: "error", message: `PathMapper: ${mapperLoad.error}` });
      return buildSyncReport(startedAt, 0, items);
    }
    const siteId = (settings.siteId || "current").trim() || "current";
    const client2 = new WikiJsClient(settings.baseUrl, settings.apiToken);
    const host = {
      app,
      settings,
      persist: () => store.persist(),
      v2BaseStore: store.v2BaseStore,
      assets: store.assets,
      records: store.records
    };
    const candidates = files.length ? files : listMappedMarkdownFiles(app, mapperLoad.mapper, siteId);
    const mapped = candidates.filter((f) => !isMappingError(mapperLoad.mapper.resolveLocal(f.path, siteId)));
    for (const file of mapped) {
      items.push(
        await pushOneViaOrchestrator({
          host,
          file,
          mapper: mapperLoad.mapper,
          client: client2,
          siteId
        })
      );
      if (options2?.failFast && items[items.length - 1]?.action === "error") break;
    }
    const ignored2 = Math.max(0, candidates.length - mapped.length);
    return buildSyncReport(startedAt, ignored2, items);
  }
  const notes = [];
  for (const file of files) {
    const frontmatter = await readFrontmatter(app, file);
    const meta = migrateLegacyFrontmatter(frontmatter);
    notes.push({ file, frontmatter, meta });
  }
  const resolved = resolveSyncTargets(
    notes.map((note) => ({
      localPath: note.file.path,
      frontmatter: note.frontmatter,
      pathHint: options2?.pathHints?.[note.file.path]
    })),
    config
  );
  const fileByPath = new Map(notes.map((note) => [note.file.path, note]));
  const ignored = resolved.skippedCount;
  for (const target of resolved.blocked) {
    items.push(await recordBlockedTarget(store, target));
  }
  const client = new WikiJsClient(settings.baseUrl, settings.apiToken);
  const sites = /* @__PURE__ */ new Map();
  for (const siteId of groupTargetsBySite(resolved.targets).keys()) {
    try {
      sites.set(siteId, await client.getSite(siteId.trim() || "current"));
    } catch (error) {
      sites.set(siteId, error instanceof Error ? error : new Error(String(error)));
    }
  }
  for (const target of resolved.targets) {
    const note = fileByPath.get(target.localPath);
    if (!note) continue;
    const loaded = sites.get(target.siteId);
    if (!loaded || loaded instanceof Error) {
      const message = loaded instanceof Error ? loaded.message : "\u65E0\u6CD5\u89E3\u6790\u76EE\u6807\u7AD9\u70B9";
      items.push(await recordBlockedTarget(store, {
        ...target,
        issue: "missing-site",
        message
      }));
      continue;
    }
    items.push(await syncOne(app, client, settings, store, loaded, config, {
      file: note.file,
      frontmatter: note.frontmatter,
      meta: note.meta,
      target,
      occupiedPaths: files.map((item) => item.path),
      claimWrite: options2?.claimWrites?.[note.file.path],
      publishSnapshot: options2?.publishSnapshot
    }));
    if (options2?.failFast && items[items.length - 1]?.action === "error") break;
  }
  return buildSyncReport(startedAt, ignored, items);
}
async function recordBlockedTarget(store, target) {
  const message = target.message ?? (target.issue ? issueMessage(target.issue, { conflictWith: target.conflictWith, message: target.message }) : "\u672A\u540C\u6B65");
  const result = {
    localPath: target.localPath,
    wikiPath: target.remotePath || void 0,
    action: target.issue === "mapping-conflict" ? "conflict" : "error",
    message
  };
  if (target.issue === "mapping-conflict") {
    store.records[target.localPath] = pendingPageRecord({
      previous: store.records[target.localPath],
      identity: target.identity,
      localPath: target.localPath,
      siteId: target.siteId,
      remotePath: target.remotePath,
      status: "conflict",
      message
    });
  } else {
    store.records[target.localPath] = errorPageRecord({
      previous: store.records[target.localPath],
      identity: target.identity,
      localPath: target.localPath,
      siteId: target.siteId || "unknown",
      remotePath: target.remotePath,
      message
    });
  }
  await store.persist();
  return result;
}
function withResolvedLocale(target, locale) {
  const previous = target.identity;
  const autoKey = `${previous.documentId}/${previous.version}/${previous.locale}`;
  const identity = {
    ...previous,
    locale,
    pageKey: previous.pageKey === autoKey ? `${previous.documentId}/${previous.version}/${locale}` : previous.pageKey
  };
  return {
    ...target,
    locale,
    identity,
    documentId: identity.documentId,
    version: identity.version,
    pageKey: identity.pageKey
  };
}
async function syncOne(app, client, settings, store, site, mappingConfig, job) {
  const { file, meta } = job;
  let target = job.target;
  let remappedFrom;
  try {
    const resolvedLocale = resolveWikiLocale(target.locale, site.locales);
    if (resolvedLocale.locale !== target.locale) {
      remappedFrom = resolvedLocale.remappedFrom ?? target.locale;
      target = withResolvedLocale(target, resolvedLocale.locale);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return recordBlockedTarget(store, {
      ...target,
      issue: "invalid-locale",
      message
    });
  }
  const wikiPath = target.remotePath;
  const locale = target.locale;
  const siteId = site.id;
  const identity = target.identity;
  try {
    if (wikiPath.length > MAX_WIKI_PATH_LENGTH) {
      throw new Error("wikiPath \u8D85\u8FC7 255 \u4E2A\u5B57\u7B26");
    }
    const source = await app.vault.read(file);
    const body = stripFrontmatter(source, app, file);
    const title = truncate(meta.title || file.basename, 255);
    const description = truncate(meta.description || "", 255);
    const tags = readTags(meta.tags);
    const publishState = readPublishState(meta.publishState, void 0, settings.publishState);
    const assetHashes = await hashReferencedAssets(app, file);
    const warnings = [];
    const contentHash = await hashLocalSyncContent({
      wikiPath,
      title,
      description,
      locale,
      publishState,
      tags: tags?.tags ?? null,
      body,
      assetHashes
    });
    const found = findRecordForNote(store.records, {
      localPath: file.path,
      siteId,
      identity,
      remotePath: wikiPath,
      occupiedPaths: job.occupiedPaths
    });
    const existing = found ? relocateRecord(store.records, found, file.path) : store.records[file.path];
    if (found?.migratedFrom) {
      warnings.push(`\u540C\u6B65\u8BB0\u5F55\u5DF2\u4ECE ${found.migratedFrom} \u8FC1\u79FB\u5230 ${file.path}`);
      await store.persist();
    }
    const baseline = baselineFromRecord(existing, siteId);
    const remote = await loadRemotePage(client, siteId, existing, wikiPath, locale);
    const remoteSnapshot = remote ? remoteSnapshotFromPage(remote) : null;
    const remoteHash = remoteSnapshot ? await hashRemoteSnapshot(remoteSnapshot) : null;
    const cache = app.metadataCache.getFileCache(file);
    const fm = cache?.frontmatter ?? {};
    const pluginPublish = readPluginPublishState(fm);
    if (pluginPublish.conflict) {
      return {
        localPath: file.path,
        wikiPath,
        action: "error",
        message: pluginPublish.message || "\u53D1\u5E03\u72B6\u6001\u5B57\u6BB5\u51B2\u7A81"
      };
    }
    if (isDropRequested(pluginPublish.state)) {
      return {
        localPath: file.path,
        wikiPath,
        action: "skipped",
        message: "\u672C\u5730\u5DF2\u6807\u8BB0 drop\uFF1A\u8BF7\u4F7F\u7528\u56DE\u6536\u5220\u9664\u9884\u89C8\u786E\u8BA4\u540E\u5220\u9664\u8FDC\u7AEF\u9875\u9762\uFF08\u4E0D\u4F1A\u5220\u9664\u672C\u5730\u6587\u4EF6\uFF09"
      };
    }
    let plan = decideSync({
      identity,
      localPath: file.path,
      remotePath: wikiPath,
      localHash: contentHash,
      remoteHash,
      remoteExists: Boolean(remote),
      baseline,
      previousStatus: existing?.status
    });
    if (remappedFrom) {
      warnings.push(`\u8BED\u8A00 ${remappedFrom} \u672A\u5728\u7AD9\u70B9\u542F\u7528\uFF0C\u5DF2\u6539\u5199\u6210 ${locale}\u3002\u7F51\u7AD9\u53EA\u663E\u793A\u5DF2\u542F\u7528\u7684\u8BED\u8A00`);
    }
    if (tags?.rejected.length) {
      warnings.push(`\u5DF2\u5FFD\u7565\u4E0D\u7B26\u5408 Wiki.js \u89C4\u5219\u7684\u6807\u7B7E\uFF1A${tags.rejected.join("\u3001")}`);
    }
    if (plan.action === "skip") {
      if (plan.reason === "legacy-baseline-capture" && existing && remote && remoteHash) {
        store.records[file.path] = captureRemoteBaseline({
          previous: existing,
          siteId,
          remotePath: remote.path || wikiPath,
          remotePageId: remote.id,
          remoteHash,
          capturedAt: Date.now()
        });
        await store.persist();
      }
      return {
        localPath: file.path,
        wikiPath,
        action: "skipped",
        message: planMessage(plan, warnings)
      };
    }
    let action = plan.action;
    if (job.claimWrite?.confirm && (action === "remote-changed" || action === "conflict" || action === "adopt")) {
      action = remote ? "update" : "create";
      plan = { ...plan, action, reason: "claimed-local" };
      warnings.push("\u5DF2\u786E\u8BA4\u4EE5\u672C\u5730\u4E3A\u51C6\uFF0C\u5C06\u63A8\u9001\u5230 Wiki.js");
    }
    if (action === "remote-changed" || action === "conflict" || action === "adopt") {
      const message = planMessage(plan, warnings);
      store.records[file.path] = pendingPageRecord({
        previous: existing,
        identity,
        localPath: file.path,
        siteId,
        remotePath: wikiPath,
        remotePageId: remote?.id,
        observedRemoteHash: remoteHash ?? void 0,
        status: plan.action === "remote-changed" ? "remote-changed" : "conflict",
        message
      });
      await store.persist();
      return {
        localPath: file.path,
        wikiPath,
        action: action === "adopt" ? "adopted" : action,
        message
      };
    }
    if (plan.action === "error") {
      throw new Error(planMessage(plan, warnings) || "\u540C\u6B65\u51B3\u7B56\u5931\u8D25");
    }
    const linkCtx = {
      app,
      client,
      settings,
      store,
      siteId,
      locale,
      allowUpload: true
    };
    const transformed = await transformMarkdown(
      body,
      (target2, heading2, embed) => resolveWikiLink(linkCtx, file, target2, heading2, embed),
      (href, embed) => resolveMarkdownLink(linkCtx, file, href, embed)
    );
    warnings.push(...transformed.warnings);
    const blocked = publishBlockedReason(transformed);
    if (blocked) throw new Error(blocked);
    let pageMarkdownContent = transformed.markdown;
    if (useV2SyncCore(settings)) {
      const sourceMarkdown = await app.vault.read(file);
      const v2mapper = pathMapperFromV1Config(mappingConfig, { baseUrl: settings.baseUrl })?.mapper;
      const prepared = prepareV2PushContent({
        markdown: sourceMarkdown,
        localPath: file.path,
        siteId,
        transformedBody: transformed.markdown,
        pathMapper: v2mapper,
        locale
      });
      if (!prepared.ok) {
        return { localPath: file.path, wikiPath, action: "error", message: prepared.message };
      }
      pageMarkdownContent = prepared.content;
      warnings.push(...prepared.diagnostics);
    }
    const localVersionCode = normalizeVersionCode(meta.versionCode) || normalizeVersionCode(meta.version) || normalizeVersionCode(identity.version);
    const remoteIdentity = extractRemoteIdentityMeta(remote?.content);
    const remoteVersionCode = remoteIdentity.versionCode;
    if (remote) {
      const remoteScope = remoteIdentity.documentId || remoteIdentity.pageKey || remoteIdentity.locale ? {
        siteId,
        documentId: remoteIdentity.documentId || identity.documentId,
        pageKey: remoteIdentity.pageKey || identity.pageKey,
        locale: remoteIdentity.locale || locale
      } : void 0;
      const gate = guardPushVersion({
        mode: normalizeSyncCoreMode(settings.syncCoreMode),
        localVersion: localVersionCode,
        remoteVersion: remoteVersionCode,
        remoteExists: true,
        scope: {
          siteId,
          documentId: identity.documentId,
          pageKey: identity.pageKey,
          locale
        },
        remoteScope
      });
      if (!gate.ok) {
        store.records[file.path] = pendingPageRecord({
          previous: existing,
          identity,
          localPath: file.path,
          siteId,
          remotePath: wikiPath,
          remotePageId: remote.id,
          observedRemoteHash: remoteHash ?? void 0,
          status: "error",
          message: gate.message
        });
        await store.persist();
        return {
          localPath: file.path,
          wikiPath,
          action: "error",
          message: gate.message
        };
      }
    } else if (localVersionCode) {
      const gate = guardPushVersion({
        mode: normalizeSyncCoreMode(settings.syncCoreMode),
        localVersion: localVersionCode,
        remoteVersion: null,
        remoteExists: false,
        scope: {
          siteId,
          documentId: identity.documentId,
          pageKey: identity.pageKey,
          locale
        }
      });
      if (!gate.ok) {
        return {
          localPath: file.path,
          wikiPath,
          action: "error",
          message: gate.message
        };
      }
    }
    const contentWithMeta = embedVersionMetadata(pageMarkdownContent, {
      documentId: identity.documentId,
      versionCode: localVersionCode || void 0,
      pageKey: identity.pageKey,
      locale
    });
    const html2 = await marked.parse(contentWithMeta);
    const page = {
      path: wikiPath,
      title,
      editor: "markdown",
      content: contentWithMeta,
      render: typeof html2 === "string" ? html2 : String(html2),
      description,
      locale,
      publishState
    };
    if (tags) page.tags = tags.tags;
    if (job.publishSnapshot?.hashes[file.path]) {
      const expected = job.publishSnapshot.hashes[file.path];
      const current = await job.publishSnapshot.rehash(file.path);
      if (current !== expected) {
        throw new Error(`\u53D1\u5E03\u524D\u6821\u9A8C\u5931\u8D25\uFF1A${file.path} \u4E0E\u5BA1\u6838\u6279\u51C6\u54C8\u5E0C\u4E0D\u4E00\u81F4\uFF0C\u5DF2\u963B\u6B62\u5199\u5165`);
      }
    }
    const lockId = remote?.id ?? `path:${wikiPath}:${locale}`;
    const writeResult = await withPageWriteLock(siteId, lockId, async () => {
      const check = await revalidateRemoteForWrite({
        action: plan.action === "update" ? "update" : "create",
        plannedRemoteHash: job.claimWrite?.plannedRemoteHash ?? remoteHash,
        loadRemote: () => loadRemotePage(client, siteId, existing, wikiPath, locale),
        hashRemote: hashLoadedPage
      });
      if (!check.allow) return { blocked: check };
      const writeAction = plan.action === "update" ? "update" : "create";
      return { saved: await executeWrite(client, siteId, writeAction, check.page ?? remote, page, wikiPath, locale) };
    });
    if ("blocked" in writeResult && writeResult.blocked) {
      const check = writeResult.blocked;
      const message = [preWriteBlockMessage(check.reason), ...warnings].filter(Boolean).join("\uFF1B");
      store.records[file.path] = pendingPageRecord({
        previous: existing,
        identity,
        localPath: file.path,
        siteId,
        remotePath: wikiPath,
        remotePageId: check.page?.id ?? remote?.id,
        observedRemoteHash: check.remoteHash ?? void 0,
        status: "conflict",
        message
      });
      if (store.documentSyncStates) markUnifiedConflict(store.documentSyncStates, file.path, message);
      await store.persist();
      return { localPath: file.path, wikiPath, action: "conflict", message };
    }
    const saved = writeResult.saved;
    if (settings.queueServerRender) {
      try {
        await client.queueRender(siteId, saved.page.id);
      } catch (error) {
        if (!(error instanceof WikiHttpError) || error.status !== 503) {
          warnings.push(`\u670D\u52A1\u5668\u91CD\u65B0\u6E32\u67D3\u672A\u6392\u961F\uFF1A${errorMessage(error)}`);
        }
      }
    }
    const writtenHash = await hashRemoteSnapshot(remoteSnapshotFromWrite(page, saved.page.path || wikiPath));
    store.records[file.path] = syncedPageRecord({
      previous: existing,
      identity,
      localPath: file.path,
      siteId,
      remotePath: saved.page.path || wikiPath,
      remotePageId: saved.page.id,
      localHash: contentHash,
      remoteHash: writtenHash,
      syncedAt: Date.now()
    });
    if (store.documentSyncStates) {
      upsertUnifiedAfterPush({
        states: store.documentSyncStates,
        baselines: store.baselineStore,
        siteId,
        identity,
        localPath: file.path,
        remotePath: saved.page.path || wikiPath,
        remotePageId: saved.page.id,
        localHash: contentHash,
        remoteHash: writtenHash,
        baseContent: contentWithMeta
      });
    }
    await store.persist();
    return {
      localPath: file.path,
      wikiPath: saved.page.path || wikiPath,
      action: saved.created ? "created" : "updated",
      message: [`\u7F51\u7AD9\u5730\u5740 ${publicPagePath(saved.page.path || wikiPath, locale, site.locales)}`, planMessage(plan), ...warnings].filter(Boolean).join("\uFF1B")
    };
  } catch (error) {
    const message = errorMessage(error);
    const previous = store.records[file.path];
    store.records[file.path] = errorPageRecord({
      previous,
      identity,
      localPath: file.path,
      siteId,
      remotePath: wikiPath,
      message
    });
    await store.persist();
    return { localPath: file.path, wikiPath, action: "error", message };
  }
}
async function hashLoadedPage(page) {
  const snapshot = remoteSnapshotFromPage(page);
  return snapshot ? hashRemoteSnapshot(snapshot) : null;
}
async function inspectClaimTarget(app, settings, store, file, target, client, site) {
  const wikiPath = target.remotePath;
  const locale = target.locale;
  const siteId = site.id;
  const source = await app.vault.read(file);
  const body = stripFrontmatter(source, app, file);
  const frontmatter = await readFrontmatter(app, file);
  const meta = migrateLegacyFrontmatter(frontmatter);
  const title = truncate(meta.title || file.basename, 255);
  const description = truncate(meta.description || "", 255);
  const tags = readTags(meta.tags);
  const publishState = readPublishState(meta.publishState, void 0, settings.publishState);
  const assetHashes = await hashReferencedAssets(app, file);
  const localHash = await hashLocalSyncContent({
    wikiPath,
    title,
    description,
    locale,
    publishState,
    tags: tags?.tags ?? null,
    body,
    assetHashes
  });
  const found = findRecordForNote(store.records, {
    localPath: file.path,
    siteId,
    identity: target.identity,
    remotePath: wikiPath
  });
  const previous = found ? found.record : store.records[file.path];
  const remote = await loadRemotePage(client, siteId, previous, wikiPath, locale);
  const remoteHash = remote ? await hashLoadedPage(remote) : null;
  const proposal = {
    localPath: file.path,
    siteId,
    remotePath: remote?.path || wikiPath,
    locale: remote?.locale || locale,
    localHash,
    identity: target.identity,
    previous
  };
  if (remote?.id) proposal.remotePageId = remote.id;
  if (remoteHash) proposal.remoteHash = remoteHash;
  if (remote?.title) proposal.remoteTitle = remote.title;
  if (remote && typeof remote.content === "string") {
    proposal.remoteContent = remote.content;
  }
  proposal.localExcerpt = excerptForClaim(body);
  proposal.remoteExcerpt = excerptForClaim(proposal.remoteContent);
  return proposal;
}
async function loadRemotePage(client, siteId, existing, wikiPath, locale) {
  const storedId = existing?.siteId === siteId ? existing.remotePageId : void 0;
  if (storedId) {
    try {
      return await client.getPage(siteId, storedId, { locale, path: wikiPath });
    } catch (error) {
      if (!(error instanceof WikiHttpError) || error.status !== 404) throw error;
    }
  }
  const found = await client.findPage(siteId, wikiPath, locale);
  if (!found) return null;
  try {
    return await client.getPage(siteId, found.id, { locale, path: wikiPath });
  } catch (error) {
    if (error instanceof WikiHttpError && error.status === 404) return found;
    throw error;
  }
}
async function executeWrite(client, siteId, action, remote, page, wikiPath, locale) {
  if (action === "update") {
    const pageId = remote?.id;
    if (!pageId) throw new Error("\u6CA1\u6709\u53EF\u66F4\u65B0\u7684\u8FDC\u7AEF\u9875\u9762\uFF0C\u5DF2\u53D6\u6D88\u5199\u5165");
    return { page: await client.updatePage(siteId, pageId, page), created: false };
  }
  try {
    return { page: await client.createPage(siteId, page), created: true };
  } catch (error) {
    if (!(error instanceof WikiHttpError) || error.status !== 409 && error.status !== 400) throw error;
    const again = await client.findPage(siteId, wikiPath, locale);
    if (again) {
      throw new Error("Wiki.js \u4E0A\u5DF2\u6709\u6B64\u8DEF\u5F84\u7684\u9875\u9762\uFF0C\u4E14\u6CA1\u6709\u53EF\u9760\u540C\u6B65\u57FA\u7EBF\uFF0C\u672A\u8986\u76D6");
    }
    throw error;
  }
}
async function hashReferencedAssets(app, source) {
  const hashes = {};
  const cache = app.metadataCache.getFileCache(source);
  const links = [...cache?.embeds ?? [], ...cache?.links ?? []];
  for (const link2 of links) {
    const dest = app.metadataCache.getFirstLinkpathDest(link2.link.split("#")[0], source.path);
    if (!dest || dest.extension === "md" || dest.stat.size > MAX_ASSET_BYTES) continue;
    if (hashes[dest.path]) continue;
    hashes[dest.path] = await sha256Bytes(await app.vault.readBinary(dest));
  }
  return hashes;
}
function stripFrontmatter(source, app, file) {
  const position = app.metadataCache.getFileCache(file)?.frontmatterPosition;
  if (position) return source.slice(position.end.offset).replace(/^\r?\n/, "");
  return source.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "");
}
async function readFrontmatter(app, file) {
  const cached = app.metadataCache.getFileCache(file)?.frontmatter;
  if (cached) return cached;
  const source = await app.vault.read(file);
  const match = source.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) return void 0;
  try {
    const parsed = (0, import_obsidian20.parseYaml)(match[1]);
    if (parsed && typeof parsed === "object") return parsed;
  } catch {
    return void 0;
  }
  return void 0;
}
function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

// src/ui/claim-modal.ts
var import_obsidian21 = require("obsidian");
var ClaimModal = class extends import_obsidian21.Modal {
  constructor(app, context, onChoose) {
    super(app);
    this.context = context;
    this.onChoose = onChoose;
    this.confirmLocal = false;
    this.confirmRemoteOverwrite = false;
  }
  onOpen() {
    const { contentEl } = this;
    const { proposal, currentOperator, lastIdentifiedOperator, unsavedLocalChanges } = this.context;
    contentEl.empty();
    contentEl.createEl("h3", { text: "\u8BA4\u9886\u8FDC\u7AEF\u9875\u9762 / \u5904\u7406\u5DEE\u5F02" });
    contentEl.createEl("p", {
      cls: "wiki-sync-muted",
      text: "\u300C\u4ECE\u8FDC\u7AEF\u8986\u76D6\u672C\u5730\u300D\u4F1A\u628A Wiki.js \u6B63\u6587\u5199\u5165\u5F53\u524D\u7B14\u8BB0\uFF0C\u9700\u4E8C\u6B21\u786E\u8BA4\u3002\u300C\u4EC5\u8BB0\u5F55\u5F53\u524D\u72B6\u6001\uFF08\u4E0D\u62C9\u53D6\uFF09\u300D\u53EA\u8BB0\u4E0B\u4E24\u7AEF\u73B0\u72B6\u5E76\u4FDD\u6301\u4FDD\u62A4\u72B6\u6001\uFF0C\u4E0D\u4F1A\u628A\u5185\u5BB9\u4ECD\u4E0D\u540C\u7684\u7B14\u8BB0\u6807\u6210\u5DF2\u540C\u6B65\u3002\u300C\u4EE5\u672C\u5730\u4E3A\u51C6\u300D\u4F1A\u628A\u672C\u5730\u5185\u5BB9\u63A8\u9001\u5230 Wiki.js\u3002"
    });
    const list2 = contentEl.createEl("ul", { cls: "wiki-sync-log" });
    list2.createEl("li", { text: `\u672C\u5730\u8DEF\u5F84\uFF1A${proposal.localPath}` });
    list2.createEl("li", { text: `\u7AD9\u70B9\uFF1A${proposal.siteId}` });
    list2.createEl("li", { text: `\u8FDC\u7AEF\u8DEF\u5F84\uFF1A${proposal.remotePath}` });
    list2.createEl("li", { text: `\u8BED\u8A00\uFF1A${proposal.locale || "\uFF08\u7A7A\uFF09"}` });
    list2.createEl("li", { text: `\u8FDC\u7AEF\u9875\u9762 ID\uFF1A${proposal.remotePageId ?? "\u672A\u627E\u5230"}` });
    list2.createEl("li", { text: `\u8FDC\u7AEF\u6807\u9898\uFF1A${proposal.remoteTitle ?? "\uFF08\u65E0\uFF09"}` });
    list2.createEl("li", { text: `\u8FDC\u7AEF Hash\uFF1A${shortHash2(proposal.remoteHash)}` });
    list2.createEl("li", { text: `\u672C\u5730 Hash\uFF1A${shortHash2(proposal.localHash)}` });
    if (currentOperator) {
      list2.createEl("li", { text: `\u5F53\u524D\u8BC6\u522B\u7528\u6237\uFF08whoami\uFF09\uFF1A${formatOperator(currentOperator)}` });
    } else {
      list2.createEl("li", { text: "\u5F53\u524D\u8BC6\u522B\u7528\u6237\uFF1A\u672C\u6B21\u672A\u80FD\u901A\u8FC7 whoami \u786E\u8BA4\uFF0C\u4E0D\u4F1A\u628A\u4E0A\u6B21\u7528\u6237\u8BB0\u4E3A\u64CD\u4F5C\u8005" });
    }
    if (lastIdentifiedOperator) {
      list2.createEl("li", { text: `\u4E0A\u6B21\u8BC6\u522B\u7528\u6237\uFF08\u4EC5\u4F9B\u5C55\u793A\uFF09\uFF1A${formatOperator(lastIdentifiedOperator)}` });
    }
    if (unsavedLocalChanges) {
      contentEl.createEl("p", {
        cls: "wiki-sync-error",
        text: "\u5F53\u524D\u7B14\u8BB0\u6709\u672A\u4FDD\u5B58\u7684\u4FEE\u6539\u3002\u8BF7\u5148\u4FDD\u5B58\u6216\u653E\u5F03\u7F16\u8F91\u540E\uFF0C\u624D\u80FD\u4ECE\u8FDC\u7AEF\u8986\u76D6\u672C\u5730\u3002"
      });
    }
    const canOverwrite = Boolean(proposal.remotePageId && proposal.remoteContent != null && !unsavedLocalChanges);
    if (!proposal.remotePageId || proposal.remoteContent == null) {
      contentEl.createEl("p", {
        cls: "wiki-sync-error",
        text: "\u65E0\u6CD5\u8BFB\u53D6\u8FDC\u7AEF\u9875\u9762\u6216\u6B63\u6587\u6E90\u7801\uFF0C\u56E0\u6B64\u4E0D\u80FD\u9009\u62E9\u300C\u4ECE\u8FDC\u7AEF\u8986\u76D6\u672C\u5730\u300D\u3002"
      });
    }
    const diff = contentEl.createDiv({ cls: "wiki-sync-claim-diff" });
    diff.createEl("h4", { text: "\u5185\u5BB9\u6458\u8981" });
    diff.createEl("p", { text: `\u672C\u5730\uFF1A${proposal.localExcerpt ?? excerptForClaim("")}` });
    diff.createEl("p", { text: `\u8FDC\u7AEF\uFF1A${proposal.remoteExcerpt ?? excerptForClaim(proposal.remoteContent)}` });
    new import_obsidian21.Setting(contentEl).setName("\u6211\u786E\u8BA4\u8981\u7528\u8FDC\u7AEF\u6B63\u6587\u8986\u76D6\u5F53\u524D\u7B14\u8BB0").setDesc("\u53EA\u6709\u52FE\u9009\u540E\uFF0C\u300C\u4ECE\u8FDC\u7AEF\u8986\u76D6\u672C\u5730\u300D\u624D\u4F1A\u6267\u884C\u3002\u8FD9\u662F\u4E8C\u6B21\u786E\u8BA4\u3002").addToggle((toggle) => {
      toggle.setValue(false);
      toggle.onChange((value) => {
        this.confirmRemoteOverwrite = value;
      });
    });
    new import_obsidian21.Setting(contentEl).setName("\u6211\u786E\u8BA4\u8981\u7528\u672C\u5730\u5185\u5BB9\u8986\u76D6 Wiki.js \u4E0A\u7684\u9875\u9762").setDesc("\u53EA\u6709\u52FE\u9009\u540E\uFF0C\u300C\u4EE5\u672C\u5730\u4E3A\u51C6\u300D\u624D\u4F1A\u6267\u884C\u3002\u8FD9\u662F\u4E8C\u6B21\u786E\u8BA4\u3002").addToggle((toggle) => {
      toggle.setValue(false);
      toggle.onChange((value) => {
        this.confirmLocal = value;
      });
    });
    const actions = contentEl.createDiv({ cls: "wiki-sync-actions" });
    new import_obsidian21.Setting(actions).addButton((button) => {
      button.setButtonText("\u4ECE\u8FDC\u7AEF\u8986\u76D6\u672C\u5730").setCta().setDisabled(!canOverwrite).onClick(() => {
        if (!this.confirmRemoteOverwrite) {
          new import_obsidian21.Notice("\u8BF7\u5148\u52FE\u9009\u4E8C\u6B21\u786E\u8BA4\uFF1A\u4ECE\u8FDC\u7AEF\u8986\u76D6\u672C\u5730\u4F1A\u6539\u5199\u5F53\u524D\u7B14\u8BB0");
          return;
        }
        void this.choose("overwrite-local-from-remote", { confirmOverwriteRemote: false, confirmOverwriteLocal: true });
      });
    }).addButton((button) => {
      button.setButtonText("\u4EC5\u8BB0\u5F55\u5F53\u524D\u72B6\u6001\uFF08\u4E0D\u62C9\u53D6\uFF09").onClick(() => {
        void this.choose("record-state-only", { confirmOverwriteRemote: false, confirmOverwriteLocal: false });
      });
    }).addButton((button) => {
      button.setButtonText("\u4EE5\u672C\u5730\u4E3A\u51C6").onClick(() => {
        if (!this.confirmLocal) {
          new import_obsidian21.Notice("\u8BF7\u5148\u52FE\u9009\u4E8C\u6B21\u786E\u8BA4\uFF1A\u4EE5\u672C\u5730\u4E3A\u51C6\u4F1A\u8986\u76D6\u8FDC\u7AEF\u9875\u9762");
          return;
        }
        void this.choose("accept-local", { confirmOverwriteRemote: true, confirmOverwriteLocal: false });
      });
    }).addButton((button) => {
      button.setButtonText("\u6682\u4E0D\u5904\u7406").onClick(() => {
        void this.choose("defer", { confirmOverwriteRemote: false, confirmOverwriteLocal: false });
      });
    });
  }
  onClose() {
    this.contentEl.empty();
  }
  async choose(choice, flags) {
    try {
      await this.onChoose(choice, flags);
      this.close();
    } catch (error) {
      new import_obsidian21.Notice(error instanceof Error ? error.message : String(error));
    }
  }
};
function shortHash2(hash) {
  if (!hash) return "\uFF08\u65E0\uFF09";
  return hash.length <= 16 ? hash : `${hash.slice(0, 12)}\u2026`;
}
function formatOperator(operator) {
  return [operator.name, operator.email, operator.userId].filter(Boolean).join(" \xB7 ");
}

// src/collaboration/index.ts
init_collaboration();
init_operator();

// src/collaboration/owners.ts
init_identity2();
function ownershipFromFrontmatter(frontmatter) {
  const meta = migrateLegacyFrontmatter(frontmatter);
  const ownership = {};
  if (meta.owner) ownership.pageOwner = meta.owner;
  if (meta.languageOwner) ownership.languageOwner = meta.languageOwner;
  if (meta.localeOwners && Object.keys(meta.localeOwners).length > 0) ownership.localeOwners = { ...meta.localeOwners };
  return ownership;
}
function resolveOwnership(ownership, locale, fallback) {
  const pageOwner = firstText2(ownership?.pageOwner, fallback?.pageOwner);
  const languageOwner = firstText2(
    ownership?.languageOwner,
    locale ? ownership?.localeOwners?.[locale] : void 0,
    locale ? fallback?.localeOwners?.[locale] : void 0,
    fallback?.languageOwner
  );
  const result = {};
  if (pageOwner) result.pageOwner = pageOwner;
  if (languageOwner) result.languageOwner = languageOwner;
  return result;
}
function firstText2(...values) {
  for (const value of values) {
    const trimmed = value?.trim();
    if (trimmed) return trimmed;
  }
  return void 0;
}

// src/collaboration/review.ts
init_collaboration();

// src/collaboration/git-hooks.ts
init_collaboration();
function gitIsRequiredToPublish(hook) {
  return Boolean(hook?.enabled && hook.requireForPublish);
}

// src/collaboration/review.ts
function parseReviewStatus(value, fallback = "draft") {
  const text = typeof value === "string" ? value.trim() : "";
  if (REVIEW_STATUSES.includes(text)) return text;
  return fallback;
}
function canPublishWithReview(input) {
  if (gitIsRequiredToPublish(input.gitHook)) {
    return { allowed: false, reason: "git-required" };
  }
  if (!input.requireReview) {
    return { allowed: true, reason: "review-not-required" };
  }
  if (input.batch) {
    if (input.batch.stale) return { allowed: false, reason: "batch-stale" };
    if (input.batch.status === "approved") {
      const missingHash = input.batch.items.some((item) => !item.approvedHash && !item.submittedHash);
      if (missingHash) return { allowed: false, reason: "batch-missing-hash" };
      return { allowed: true, reason: "batch-approved" };
    }
    if (input.batch.status === "published") return { allowed: true, reason: "batch-already-published" };
    return { allowed: false, reason: `batch-${input.batch.status}` };
  }
  if (input.reviewStatus === "approved") return { allowed: true, reason: "item-approved" };
  return { allowed: false, reason: `item-${input.reviewStatus ?? "draft"}` };
}
function createReviewBatch(input) {
  if (!input.id.trim()) throw new Error("\u5BA1\u6838\u6279\u6B21 id \u4E0D\u80FD\u4E3A\u7A7A");
  if (input.items.length === 0) throw new Error("\u5BA1\u6838\u6279\u6B21\u6CA1\u6709\u9875\u9762");
  const requestedAt = input.at ?? Date.now();
  const batch = {
    id: input.id.trim(),
    items: input.items.map((item) => ({
      ...item,
      reviewStatus: item.reviewStatus ?? "pending-review"
    })),
    status: "pending-review",
    requestedAt,
    submittedAt: requestedAt
  };
  if (input.documentId) batch.documentId = input.documentId;
  if (input.versionId) batch.versionId = input.versionId;
  if (input.locales && input.locales.length > 0) batch.locales = input.locales;
  if (input.requestedBy) batch.requestedBy = input.requestedBy;
  if (input.manifestRevision) batch.manifestRevision = input.manifestRevision;
  return batch;
}
function decideReviewBatch(batch, decision, reviewer, comment, at) {
  if (batch.status !== "pending-review") {
    throw new Error(`\u6279\u6B21 ${batch.id} \u5F53\u524D\u662F ${batch.status}\uFF0C\u4E0D\u80FD\u518D\u5BA1\u6838`);
  }
  return {
    ...batch,
    status: decision,
    reviewedBy: reviewer,
    reviewedAt: at ?? Date.now(),
    stale: false,
    ...comment ? { comment } : {},
    items: batch.items.map((item) => {
      const next = {
        ...item,
        reviewStatus: decision,
        stale: false
      };
      delete next.staleReason;
      if (decision === "approved" && item.submittedHash) next.approvedHash = item.submittedHash;
      return next;
    })
  };
}
function completeReviewedPublish(batch, succeeded, at) {
  if (batch.status !== "approved" && batch.status !== "published") {
    throw new Error(`\u6279\u6B21 ${batch.id} \u5C1A\u672A\u6279\u51C6\uFF0C\u4E0D\u80FD\u6807\u8BB0\u4E3A\u5DF2\u53D1\u5E03`);
  }
  if (batch.stale) {
    throw new Error(`\u6279\u6B21 ${batch.id} \u7684\u5185\u5BB9\u5DF2\u8FC7\u671F\uFF0C\u4E0D\u80FD\u6807\u8BB0\u4E3A\u5DF2\u53D1\u5E03\uFF0C\u8BF7\u91CD\u65B0\u63D0\u4EA4\u5BA1\u6838`);
  }
  if (!succeeded) return { ...batch, status: "approved" };
  return {
    ...batch,
    status: "published",
    reviewedAt: batch.reviewedAt ?? at ?? Date.now(),
    items: batch.items.map((item) => ({ ...item, reviewStatus: "published" }))
  };
}

// src/collaboration/review-hash.ts
init_paths();

// src/documents/manifest.ts
init_browser();
init_documents();
var DOCUMENT_MANIFEST_DIR = ".wiki-sync/documents";
function parseDocumentManifest(text, fallbackId = "") {
  let raw;
  try {
    raw = parse(text);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`\u6587\u6863\u6E05\u5355 YAML \u65E0\u6CD5\u89E3\u6790\uFF1A${message}`);
  }
  if (!isRecord11(raw)) throw new Error("\u6587\u6863\u6E05\u5355\u5FC5\u987B\u662F\u6620\u5C04");
  const documentId = optionalString3(raw.documentId) ?? optionalString3(raw.id) ?? fallbackId.trim();
  if (!documentId) throw new Error("\u6587\u6863\u6E05\u5355\u7F3A\u5C11 documentId");
  const locales = stringList2(raw.locales);
  const versions = readVersions(raw.versions, locales);
  const defaultVersion = optionalScalar2(raw.defaultVersion);
  if (defaultVersion && !versions.some((version) => version.id === defaultVersion)) {
    throw new Error(`\u6587\u6863\u6E05\u5355\u7684 defaultVersion ${defaultVersion} \u4E0D\u5728 versions \u4E2D`);
  }
  const pendingDefaultVersion = optionalScalar2(raw.pendingDefaultVersion);
  if (pendingDefaultVersion && !versions.some((version) => version.id === pendingDefaultVersion)) {
    throw new Error(`\u6587\u6863\u6E05\u5355\u7684 pendingDefaultVersion ${pendingDefaultVersion} \u4E0D\u5728 versions \u4E2D`);
  }
  const manifest = {
    schemaVersion: readSchemaVersion2(raw.schemaVersion),
    documentId,
    locales: locales.length > 0 ? locales : unique3(versions.flatMap((version) => Object.keys(version.locales))),
    versions
  };
  const title = optionalString3(raw.title);
  const sourceLocale = optionalString3(raw.sourceLocale) ?? optionalString3(raw.defaultLocale);
  const owner = optionalString3(raw.owner);
  const localeOwners = stringOwnerMap(raw.localeOwners);
  if (title) manifest.title = title;
  if (sourceLocale) manifest.sourceLocale = sourceLocale;
  if (owner) manifest.owner = owner;
  if (localeOwners) manifest.localeOwners = localeOwners;
  if (defaultVersion) manifest.defaultVersion = defaultVersion;
  if (pendingDefaultVersion) manifest.pendingDefaultVersion = pendingDefaultVersion;
  return manifest;
}
function stringifyDocumentManifest(manifest) {
  const payload = {
    schemaVersion: manifest.schemaVersion,
    documentId: manifest.documentId
  };
  if (manifest.title) payload.title = manifest.title;
  if (manifest.defaultVersion) payload.defaultVersion = manifest.defaultVersion;
  if (manifest.pendingDefaultVersion) payload.pendingDefaultVersion = manifest.pendingDefaultVersion;
  if (manifest.sourceLocale) payload.sourceLocale = manifest.sourceLocale;
  if (manifest.owner) payload.owner = manifest.owner;
  if (manifest.localeOwners) payload.localeOwners = manifest.localeOwners;
  payload.locales = manifest.locales;
  payload.versions = manifest.versions.map(versionPayload);
  return stringify3(payload);
}
function manifestPathFor(documentId) {
  const id = documentId.trim();
  if (!id || /[\\/]/.test(id) || id === "." || id === "..") {
    throw new Error("documentId \u4E0D\u80FD\u5305\u542B\u8DEF\u5F84\u5206\u9694\u7B26");
  }
  return `${DOCUMENT_MANIFEST_DIR}/${id}.yaml`;
}
function createEmptyManifest(input) {
  const documentId = input.documentId.trim();
  if (!documentId) throw new Error("documentId \u4E0D\u80FD\u4E3A\u7A7A");
  const locales = unique3(input.locales ?? (input.sourceLocale ? [input.sourceLocale] : []));
  return {
    schemaVersion: DEFAULT_DOCUMENT_SCHEMA_VERSION,
    documentId,
    ...input.title?.trim() ? { title: input.title.trim() } : {},
    ...input.sourceLocale?.trim() ? { sourceLocale: input.sourceLocale.trim() } : {},
    ...input.defaultVersion?.trim() ? { defaultVersion: input.defaultVersion.trim() } : {},
    locales,
    versions: []
  };
}
function findVersion(manifest, versionId) {
  const version = manifest.versions.find((item) => item.id === versionId);
  if (!version) throw new Error(`\u6587\u6863 ${manifest.documentId} \u6CA1\u6709\u7248\u672C ${versionId}`);
  return version;
}
function cloneManifest(manifest) {
  return parseDocumentManifest(stringifyDocumentManifest(manifest));
}
function versionPayload(version) {
  const payload = {
    id: version.id,
    status: version.status,
    createdAt: version.createdAt
  };
  if (version.copiedFrom) payload.copiedFrom = version.copiedFrom;
  if (version.localRoot) payload.localRoot = version.localRoot;
  if (version.remoteRoot) payload.remoteRoot = version.remoteRoot;
  if (version.releaseNotesPageKey) payload.releaseNotesPageKey = version.releaseNotesPageKey;
  if (version.changeRecordRoot) payload.changeRecordRoot = version.changeRecordRoot;
  if (version.breakingChangesPageKey) payload.breakingChangesPageKey = version.breakingChangesPageKey;
  if (version.migrationPageKey) payload.migrationPageKey = version.migrationPageKey;
  payload.locales = Object.fromEntries(
    Object.entries(version.locales).map(([locale, state]) => [locale, localeStatePayload(state)])
  );
  payload.pages = version.pages.map((page) => ({
    pageKey: page.pageKey,
    locales: Object.fromEntries(
      Object.entries(page.locales).map(([locale, item]) => [locale, pageLocalePayload(item)])
    )
  }));
  return payload;
}
function localeStatePayload(state) {
  const payload = {
    stale: state.stale,
    publishStatus: state.publishStatus
  };
  if (state.localRoot) payload.localRoot = state.localRoot;
  if (state.staleSince != null) payload.staleSince = state.staleSince;
  if (state.sourceLocale) payload.sourceLocale = state.sourceLocale;
  if (state.publishedAt != null) payload.publishedAt = state.publishedAt;
  if (state.lastError) payload.lastError = state.lastError;
  if (state.owner) payload.owner = state.owner;
  return payload;
}
function pageLocalePayload(item) {
  const payload = {
    localPath: item.localPath,
    remotePath: item.remotePath,
    stale: item.stale
  };
  if (item.staleSince != null) payload.staleSince = item.staleSince;
  if (item.sourceLocale) payload.sourceLocale = item.sourceLocale;
  return payload;
}
function readVersions(value, fallbackLocales) {
  if (value == null) return [];
  if (!Array.isArray(value)) throw new Error("\u6587\u6863\u6E05\u5355\u7684 versions \u5FC5\u987B\u662F\u5217\u8868");
  const versions = value.map((item, index) => readVersion(item, index, fallbackLocales));
  const seen = /* @__PURE__ */ new Set();
  for (const version of versions) {
    if (seen.has(version.id)) throw new Error(`\u6587\u6863\u6E05\u5355\u5B58\u5728\u91CD\u590D\u7248\u672C ${version.id}`);
    seen.add(version.id);
  }
  return versions;
}
function readVersion(value, index, fallbackLocales) {
  if (!isRecord11(value)) throw new Error(`\u6587\u6863\u6E05\u5355\u7B2C ${index + 1} \u4E2A\u7248\u672C\u4E0D\u662F\u6620\u5C04`);
  const id = optionalScalar2(value.id) ?? optionalScalar2(value.version);
  if (!id) throw new Error(`\u6587\u6863\u6E05\u5355\u7B2C ${index + 1} \u4E2A\u7248\u672C\u7F3A\u5C11 id`);
  const status = readStatus(value.status, index);
  const createdAt = optionalNumber(value.createdAt) ?? 0;
  const locales = readLocaleStates(value.locales, fallbackLocales);
  const version = {
    id,
    status,
    createdAt,
    locales,
    pages: readPages(value.pages, id)
  };
  const copiedFrom = optionalScalar2(value.copiedFrom);
  const localRoot = optionalString3(value.localRoot);
  const remoteRoot = optionalString3(value.remoteRoot);
  const releaseNotesPageKey = optionalString3(value.releaseNotesPageKey);
  const changeRecordRoot = optionalString3(value.changeRecordRoot);
  const breakingChangesPageKey = optionalString3(value.breakingChangesPageKey);
  const migrationPageKey = optionalString3(value.migrationPageKey);
  if (copiedFrom) version.copiedFrom = copiedFrom;
  if (localRoot) version.localRoot = localRoot;
  if (remoteRoot) version.remoteRoot = remoteRoot;
  if (releaseNotesPageKey) version.releaseNotesPageKey = releaseNotesPageKey;
  if (changeRecordRoot) version.changeRecordRoot = changeRecordRoot;
  if (breakingChangesPageKey) version.breakingChangesPageKey = breakingChangesPageKey;
  if (migrationPageKey) version.migrationPageKey = migrationPageKey;
  return version;
}
function readLocaleStates(value, fallbackLocales) {
  if (value == null) {
    return Object.fromEntries(fallbackLocales.map((locale) => [locale, emptyLocaleState(locale)]));
  }
  if (!isRecord11(value)) throw new Error("\u7248\u672C\u7684 locales \u5FC5\u987B\u662F\u6620\u5C04");
  const result = {};
  for (const [locale, raw] of Object.entries(value)) {
    const code = locale.trim();
    if (!code) continue;
    if (raw == null || typeof raw === "boolean") {
      result[code] = emptyLocaleState(code);
      continue;
    }
    if (!isRecord11(raw)) throw new Error(`\u7248\u672C\u8BED\u8A00 ${code} \u5FC5\u987B\u662F\u6620\u5C04`);
    const state = {
      locale: code,
      stale: Boolean(raw.stale),
      publishStatus: readPublishStatus(raw.publishStatus)
    };
    const localRoot = optionalString3(raw.localRoot);
    const sourceLocale = optionalString3(raw.sourceLocale);
    const staleSince = optionalNumber(raw.staleSince);
    const publishedAt = optionalNumber(raw.publishedAt);
    const lastError = optionalString3(raw.lastError);
    if (localRoot) state.localRoot = localRoot;
    if (sourceLocale) state.sourceLocale = sourceLocale;
    if (staleSince != null) state.staleSince = staleSince;
    if (publishedAt != null) state.publishedAt = publishedAt;
    if (lastError) state.lastError = lastError;
    const owner = optionalString3(raw.owner);
    if (owner) state.owner = owner;
    result[code] = state;
  }
  return result;
}
function emptyLocaleState(locale) {
  return { locale, stale: false, publishStatus: "unpublished" };
}
function readPages(value, versionId) {
  if (value == null) return [];
  if (!Array.isArray(value)) throw new Error(`\u7248\u672C ${versionId} \u7684 pages \u5FC5\u987B\u662F\u5217\u8868`);
  return value.map((item, index) => {
    if (!isRecord11(item)) throw new Error(`\u7248\u672C ${versionId} \u7B2C ${index + 1} \u4E2A\u9875\u9762\u4E0D\u662F\u6620\u5C04`);
    const pageKey = optionalString3(item.pageKey) ?? optionalString3(item.key);
    if (!pageKey) throw new Error(`\u7248\u672C ${versionId} \u7B2C ${index + 1} \u4E2A\u9875\u9762\u7F3A\u5C11 pageKey`);
    if (!isRecord11(item.locales)) throw new Error(`\u9875\u9762 ${pageKey} \u7684 locales \u5FC5\u987B\u662F\u6620\u5C04`);
    const locales = {};
    for (const [locale, raw] of Object.entries(item.locales)) {
      if (!isRecord11(raw)) throw new Error(`\u9875\u9762 ${pageKey} \u7684\u8BED\u8A00 ${locale} \u5FC5\u987B\u662F\u6620\u5C04`);
      const localPath = optionalString3(raw.localPath);
      const remotePath = optionalString3(raw.remotePath);
      if (!localPath || !remotePath) {
        throw new Error(`\u9875\u9762 ${pageKey} \u7684\u8BED\u8A00 ${locale} \u7F3A\u5C11 localPath \u6216 remotePath`);
      }
      const entry = {
        locale,
        localPath: normalizeLocal(localPath),
        remotePath,
        stale: Boolean(raw.stale)
      };
      const staleSince = optionalNumber(raw.staleSince);
      const sourceLocale = optionalString3(raw.sourceLocale);
      if (staleSince != null) entry.staleSince = staleSince;
      if (sourceLocale) entry.sourceLocale = sourceLocale;
      locales[locale] = entry;
    }
    return { pageKey, locales };
  });
}
function readStatus(value, index) {
  const text = optionalString3(value) ?? "draft";
  if (VERSION_STATUSES.includes(text)) return text;
  throw new Error(`\u6587\u6863\u6E05\u5355\u7B2C ${index + 1} \u4E2A\u7248\u672C\u7684 status \u65E0\u6548\uFF1A${text}`);
}
function readPublishStatus(value) {
  const text = optionalString3(value) ?? "unpublished";
  if (LOCALE_PUBLISH_STATUSES.includes(text)) return text;
  throw new Error(`publishStatus \u65E0\u6548\uFF1A${text}`);
}
function readSchemaVersion2(value) {
  if (value == null || value === "") return DEFAULT_DOCUMENT_SCHEMA_VERSION;
  if (typeof value === "number" && Number.isInteger(value) && value > 0) return value;
  if (typeof value === "string" && /^\d+$/.test(value.trim())) {
    const parsed = Number(value.trim());
    if (parsed > 0) return parsed;
  }
  throw new Error("\u6587\u6863\u6E05\u5355\u7684 schemaVersion \u5FC5\u987B\u662F\u6B63\u6574\u6570");
}
function stringList2(value) {
  if (value == null) return [];
  if (!Array.isArray(value)) throw new Error("\u6587\u6863\u6E05\u5355\u7684 locales \u5FC5\u987B\u662F\u5217\u8868");
  return unique3(value.map((item) => optionalString3(item)).filter((item) => Boolean(item)));
}
function unique3(values) {
  const seen = /* @__PURE__ */ new Set();
  const result = [];
  for (const value of values) {
    if (seen.has(value)) continue;
    seen.add(value);
    result.push(value);
  }
  return result;
}
function optionalString3(value) {
  if (typeof value !== "string") return void 0;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : void 0;
}
function optionalScalar2(value) {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return optionalString3(value);
}
function optionalNumber(value) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Number(value);
  return void 0;
}
function normalizeLocal(path) {
  return path.replace(/\\/g, "/").replace(/^\/+/, "");
}
function isRecord11(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function stringOwnerMap(value) {
  if (!isRecord11(value)) return void 0;
  const result = {};
  for (const [key, entry] of Object.entries(value)) {
    const owner = optionalString3(entry);
    if (key.trim() && owner) result[key.trim()] = owner;
  }
  return Object.keys(result).length > 0 ? result : void 0;
}

// src/collaboration/review-hash.ts
init_types();
var REVIEW_HASH_VERSION = 1;
function canonicalReviewPayload(input) {
  const tags = input.tags ? [...input.tags].filter(Boolean).sort() : null;
  const assetHashes = {};
  for (const key of Object.keys(input.assetHashes).sort()) {
    assetHashes[key] = input.assetHashes[key];
  }
  return {
    version: REVIEW_HASH_VERSION,
    localPath: input.localPath.replace(/\\/g, "/"),
    remotePath: input.remotePath ?? "",
    title: input.title ?? "",
    description: input.description ?? "",
    locale: input.locale ?? "",
    publishState: input.publishState ?? "",
    tags,
    body: normalizeBody(input.body),
    assetHashes
  };
}
async function hashReviewContent(input) {
  return sha256Text(JSON.stringify(canonicalReviewPayload(input)));
}
function reviewHashInputFromMarkdown(localPath, markdown, extras) {
  const split = splitMarkdownFrontmatter(markdown);
  const meta = migrateLegacyFrontmatter(split.data);
  return {
    localPath,
    remotePath: extras?.remotePath ?? meta.path,
    title: meta.title,
    description: meta.description,
    locale: extras?.locale ?? meta.locale,
    publishState: meta.publishState,
    tags: meta.tags ?? null,
    body: split.body,
    assetHashes: extras?.assetHashes ?? {}
  };
}
function manifestVersionSnapshot(manifest, versionId, locales) {
  const version = findVersion(manifest, versionId);
  const allowed = locales && locales.length > 0 ? new Set(locales) : null;
  return {
    documentId: manifest.documentId,
    versionId,
    pages: version.pages.map((page) => ({
      pageKey: page.pageKey,
      locales: Object.values(page.locales).filter((entry) => !allowed || allowed.has(entry.locale)).map((entry) => ({
        locale: entry.locale,
        localPath: entry.localPath.replace(/\\/g, "/"),
        remotePath: entry.remotePath
      })).sort((a, b) => a.locale.localeCompare(b.locale) || a.localPath.localeCompare(b.localPath))
    }))
  };
}
async function hashManifestRevision(manifest, versionId, locales) {
  return sha256Text(JSON.stringify(manifestVersionSnapshot(manifest, versionId, locales)));
}
function evaluateReviewFreshness(input) {
  const staleItems = [];
  if (input.manifestRevision && input.batch.manifestRevision && input.manifestRevision !== input.batch.manifestRevision) {
    return {
      fresh: false,
      reason: "manifest-changed",
      staleItems: input.batch.items.map((item) => item.localPath),
      staleReason: "\u7248\u672C\u6E05\u5355\u5DF2\u53D8\u5316\uFF0C\u9700\u91CD\u65B0\u63D0\u4EA4\u5BA1\u6838"
    };
  }
  const missingInput = [];
  for (const item of input.batch.items) {
    const locked = item.approvedHash ?? item.submittedHash;
    if (!locked) {
      staleItems.push(item.localPath);
      continue;
    }
    const current = input.currentHashes[item.localPath];
    if (!current) {
      missingInput.push(item.localPath);
      continue;
    }
    if (current !== locked) staleItems.push(item.localPath);
  }
  if (missingInput.length > 0) {
    return {
      fresh: false,
      reason: "incomplete-input",
      staleItems: missingInput,
      staleReason: "\u5BA1\u6838\u6821\u9A8C\u8F93\u5165\u4E0D\u5B8C\u6574\uFF1A\u6279\u6B21\u5185\u9875\u9762\u7F3A\u5C11\u5F53\u524D\u54C8\u5E0C\uFF0C\u4E0D\u80FD\u5F53\u4F5C\u5185\u5BB9\u5DF2\u53D8\u5316\u6216\u5BA1\u6838\u8FC7\u671F"
    };
  }
  if (staleItems.length > 0) {
    const missingLock = input.batch.items.some((item) => !item.approvedHash && !item.submittedHash);
    return {
      fresh: false,
      reason: missingLock ? "batch-missing-hash" : "content-changed",
      staleItems,
      staleReason: missingLock ? "\u5BA1\u6838\u6279\u6B21\u6CA1\u6709\u9501\u5B9A\u5185\u5BB9\u54C8\u5E0C\uFF0C\u9700\u91CD\u65B0\u63D0\u4EA4\u5BA1\u6838" : "\u5BA1\u6838\u901A\u8FC7\u540E\u5185\u5BB9\u5DF2\u53D8\u5316\uFF0C\u9700\u91CD\u65B0\u63D0\u4EA4\u5BA1\u6838"
    };
  }
  return { fresh: true, reason: "hashes-match", staleItems: [] };
}
function normalizeLocaleList(locales) {
  return [...new Set((locales ?? []).map((item) => item.trim()).filter(Boolean))].sort();
}
function localesMatch(left, right) {
  const a = normalizeLocaleList(left);
  const b = normalizeLocaleList(right);
  return a.length === b.length && a.every((value, index) => value === b[index]);
}
function assertPublishLocalesMatchBatch(batch, publishLocales) {
  if (!batch.locales || batch.locales.length === 0) return;
  const expected = normalizeLocaleList(batch.locales);
  const actual = normalizeLocaleList(publishLocales ?? batch.locales);
  if (!localesMatch(expected, actual)) {
    throw new Error("\u53D1\u5E03\u8BED\u8A00\u8303\u56F4\u4E0E\u5DF2\u6279\u51C6\u5BA1\u6838\u6279\u6B21\u4E0D\u4E00\u81F4\uFF0C\u9700\u6309\u76F8\u540C Locale \u8303\u56F4\u91CD\u65B0\u63D0\u4EA4\u5BA1\u6838");
  }
}
function applyReviewStale(batch, freshness) {
  if (freshness.fresh) {
    return {
      ...batch,
      stale: false,
      items: batch.items.map((item) => {
        const next = { ...item };
        delete next.stale;
        delete next.staleReason;
        return next;
      })
    };
  }
  const staleSet = new Set(freshness.staleItems);
  return {
    ...batch,
    stale: true,
    staleReason: freshness.staleReason,
    items: batch.items.map((item) => {
      if (!staleSet.has(item.localPath)) {
        const next = { ...item };
        delete next.stale;
        delete next.staleReason;
        return next;
      }
      return { ...item, stale: true, staleReason: freshness.staleReason };
    })
  };
}
function normalizeBody(body) {
  return body.replace(/\r\n/g, "\n").replace(/\s+$/u, "");
}

// src/collaboration/permissions.ts
init_http_client();

// src/collaboration/review-vault.ts
init_browser();
init_operator();
var REVIEW_DIR = ".wiki-sync/reviews";
function parseReviewBatch(text, fallbackId = "") {
  let raw;
  try {
    raw = parse(text);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`\u5BA1\u6838\u6279\u6B21 YAML \u65E0\u6CD5\u89E3\u6790\uFF1A${message}`);
  }
  if (!isRecord12(raw)) throw new Error("\u5BA1\u6838\u6279\u6B21\u5FC5\u987B\u662F\u6620\u5C04");
  const id = optionalString4(raw.id) ?? fallbackId;
  if (!id) throw new Error("\u5BA1\u6838\u6279\u6B21\u7F3A\u5C11 id");
  if (!Array.isArray(raw.items) || raw.items.length === 0) throw new Error("\u5BA1\u6838\u6279\u6B21\u6CA1\u6709\u9875\u9762");
  const status = parseReviewStatus(raw.status, "pending-review");
  const batchStatus = status === "draft" ? "pending-review" : status;
  const batch = {
    id,
    items: raw.items.map((item, index) => {
      if (!isRecord12(item)) throw new Error(`\u5BA1\u6838\u6279\u6B21\u7B2C ${index + 1} \u9879\u4E0D\u662F\u6620\u5C04`);
      const localPath = optionalString4(item.localPath);
      if (!localPath) throw new Error(`\u5BA1\u6838\u6279\u6B21\u7B2C ${index + 1} \u9879\u7F3A\u5C11 localPath`);
      const entry = {
        localPath,
        reviewStatus: parseReviewStatus(item.reviewStatus, "pending-review"),
        ...optionalString4(item.pageKey) ? { pageKey: optionalString4(item.pageKey) } : {},
        ...optionalString4(item.locale) ? { locale: optionalString4(item.locale) } : {},
        ...optionalString4(item.owner) ? { owner: optionalString4(item.owner) } : {},
        ...optionalString4(item.languageOwner) ? { languageOwner: optionalString4(item.languageOwner) } : {},
        ...optionalString4(item.submittedHash) ? { submittedHash: optionalString4(item.submittedHash) } : {},
        ...optionalString4(item.approvedHash) ? { approvedHash: optionalString4(item.approvedHash) } : {},
        ...item.stale === true ? { stale: true } : {},
        ...optionalString4(item.staleReason) ? { staleReason: optionalString4(item.staleReason) } : {}
      };
      return entry;
    }),
    status: batchStatus,
    requestedAt: typeof raw.requestedAt === "number" ? raw.requestedAt : 0
  };
  const documentId = optionalString4(raw.documentId);
  const versionId = optionalString4(raw.versionId);
  if (documentId) batch.documentId = documentId;
  if (versionId) batch.versionId = versionId;
  if (Array.isArray(raw.locales)) {
    batch.locales = raw.locales.map((item) => optionalString4(item)).filter((item) => Boolean(item));
  }
  const requestedBy = parseOperator(raw.requestedBy);
  const reviewedBy = parseOperator(raw.reviewedBy);
  if (requestedBy) batch.requestedBy = requestedBy;
  if (reviewedBy) batch.reviewedBy = reviewedBy;
  if (typeof raw.reviewedAt === "number") batch.reviewedAt = raw.reviewedAt;
  if (typeof raw.submittedAt === "number") batch.submittedAt = raw.submittedAt;
  else batch.submittedAt = batch.requestedAt;
  if (optionalString4(raw.manifestRevision)) batch.manifestRevision = optionalString4(raw.manifestRevision);
  if (raw.stale === true) batch.stale = true;
  if (optionalString4(raw.staleReason)) batch.staleReason = optionalString4(raw.staleReason);
  if (optionalString4(raw.comment)) batch.comment = optionalString4(raw.comment);
  return batch;
}
function stringifyReviewBatch(batch) {
  return stringify3({
    id: batch.id,
    ...batch.documentId ? { documentId: batch.documentId } : {},
    ...batch.versionId ? { versionId: batch.versionId } : {},
    ...batch.locales ? { locales: batch.locales } : {},
    status: batch.status,
    requestedAt: batch.requestedAt,
    ...batch.submittedAt != null ? { submittedAt: batch.submittedAt } : {},
    ...batch.reviewedAt != null ? { reviewedAt: batch.reviewedAt } : {},
    ...batch.requestedBy ? { requestedBy: batch.requestedBy } : {},
    ...batch.reviewedBy ? { reviewedBy: batch.reviewedBy } : {},
    ...batch.manifestRevision ? { manifestRevision: batch.manifestRevision } : {},
    ...batch.stale ? { stale: true } : {},
    ...batch.staleReason ? { staleReason: batch.staleReason } : {},
    ...batch.comment ? { comment: batch.comment } : {},
    items: batch.items
  });
}
function reviewPathFor(id) {
  const safe = id.trim().replace(/[\\/]/g, "-");
  if (!safe) throw new Error("\u5BA1\u6838\u6279\u6B21 id \u4E0D\u80FD\u4E3A\u7A7A");
  return `${REVIEW_DIR}/${safe}.yaml`;
}
async function loadReviewBatches(vault) {
  const files = vault.listFiles ? await vault.listFiles() : [];
  const paths = files.filter((path) => path.replace(/\\/g, "/").startsWith(`${REVIEW_DIR}/`) && /\.(ya?ml)$/i.test(path));
  const batches = [];
  for (const path of paths) {
    const fallback = path.replace(/^.*\//, "").replace(/\.(ya?ml)$/i, "");
    batches.push(parseReviewBatch(await vault.read(path), fallback));
  }
  return batches.sort((a, b) => b.requestedAt - a.requestedAt);
}
async function saveReviewBatch(vault, batch) {
  if (vault.mkdir) {
    try {
      await vault.mkdir(REVIEW_DIR);
    } catch {
    }
  }
  const path = reviewPathFor(batch.id);
  await vault.write(path, stringifyReviewBatch(batch));
  return path;
}
function latestBatchFor(batches, documentId, versionId, locales) {
  const matches = batches.filter((batch) => batch.documentId === documentId && batch.versionId === versionId);
  if (locales && locales.length > 0) {
    const wanted = [...new Set(locales.map((item) => item.trim()).filter(Boolean))].sort().join("|");
    const scoped = matches.filter((batch) => {
      const have = [...new Set((batch.locales ?? []).map((item) => item.trim()).filter(Boolean))].sort().join("|");
      return have === wanted;
    });
    return pickLatest(scoped);
  }
  return pickLatest(matches);
}
function pickLatest(batches) {
  return [...batches].sort((left, right) => (right.reviewedAt ?? right.requestedAt ?? 0) - (left.reviewedAt ?? left.requestedAt ?? 0))[0];
}
function optionalString4(value) {
  if (typeof value !== "string") return void 0;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : void 0;
}
function isRecord12(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// src/documents/status.ts
init_documents();
function canTransitionVersionStatus(from, to) {
  if (from === to) return true;
  return ALLOWED_STATUS_TRANSITIONS[from].includes(to);
}
function transitionVersionStatus(manifest, versionId, nextStatus) {
  const current = findVersion(manifest, versionId);
  if (!canTransitionVersionStatus(current.status, nextStatus)) {
    throw new Error(`\u7248\u672C ${versionId} \u4E0D\u80FD\u4ECE ${current.status} \u8F6C\u5230 ${nextStatus}`);
  }
  const next = cloneManifest(manifest);
  findVersion(next, versionId).status = nextStatus;
  return next;
}

// src/documents/versions.ts
init_paths();

// src/documents/translations.ts
function sharedPageKey(identity) {
  const key = identity.pageKey.trim();
  const locale = identity.locale.trim();
  if (locale) {
    const suffix = `/${locale}`;
    if (key.length > suffix.length && key.toLowerCase().endsWith(suffix.toLowerCase())) {
      return key.slice(0, -suffix.length);
    }
  }
  return key;
}
function buildSharedPageKey(documentId, version, pageSlug2) {
  const slug = pageSlug2.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "").replace(/\.(md|markdown)$/i, "");
  return [documentId.trim(), version.trim(), slug].filter(Boolean).join("/");
}
function findTranslationGroup(manifest, versionId, pageKey) {
  const version = findVersion(manifest, versionId);
  const wanted = sharedPageKey({
    documentId: manifest.documentId,
    version: versionId,
    locale: "",
    pageKey
  });
  return version.pages.find((page) => page.pageKey === pageKey || page.pageKey === wanted);
}
function markTranslationsStale(manifest, input) {
  const next = cloneManifest(manifest);
  const version = findVersion(next, input.versionId);
  const page = findTranslationGroup(next, input.versionId, input.pageKey);
  if (!page) return next;
  const at = input.at ?? Date.now();
  const source = input.sourceLocale.trim();
  for (const [locale, entry] of Object.entries(page.locales)) {
    if (locale === source) {
      entry.stale = false;
      delete entry.staleSince;
      delete entry.sourceLocale;
      continue;
    }
    entry.stale = true;
    entry.staleSince = at;
    entry.sourceLocale = source;
  }
  refreshLocaleStaleFlags(version);
  return next;
}
function refreshLocaleStaleFlags(version) {
  for (const [locale, state] of Object.entries(version.locales)) {
    const stalePages = version.pages.map((page) => page.locales[locale]).filter((entry) => Boolean(entry?.stale));
    if (stalePages.length === 0) {
      state.stale = false;
      delete state.staleSince;
      delete state.sourceLocale;
      continue;
    }
    state.stale = true;
    const latest = Math.max(...stalePages.map((entry) => entry.staleSince ?? 0));
    if (latest > 0) state.staleSince = latest;
    state.sourceLocale = stalePages.find((entry) => entry.sourceLocale)?.sourceLocale;
  }
}

// src/documents/versions.ts
function createDocumentVersion(manifest, input) {
  const versionId = input.versionId.trim();
  if (!versionId) throw new Error("\u7248\u672C\u53F7\u4E0D\u80FD\u4E3A\u7A7A");
  if (manifest.versions.some((version) => version.id === versionId)) {
    throw new Error(`\u6587\u6863 ${manifest.documentId} \u5DF2\u6709\u7248\u672C ${versionId}`);
  }
  const locales = unique4(input.locales ?? manifest.locales);
  const next = cloneManifest(manifest);
  next.versions.push(emptyVersion(versionId, {
    localRoot: input.localRoot,
    remoteRoot: input.remoteRoot,
    locales,
    at: input.at ?? Date.now()
  }));
  if (locales.length > 0) next.locales = unique4([...next.locales, ...locales]);
  return next;
}
function planVersionCopy(manifest, input) {
  const source = findVersion(manifest, input.sourceVersion);
  const targetId = input.targetVersion.trim();
  if (!targetId) throw new Error("\u76EE\u6807\u7248\u672C\u53F7\u4E0D\u80FD\u4E3A\u7A7A");
  if (targetId === source.id) throw new Error("\u76EE\u6807\u7248\u672C\u4E0D\u80FD\u4E0E\u6E90\u7248\u672C\u76F8\u540C");
  let next = cloneManifest(manifest);
  if (!next.versions.some((version) => version.id === targetId)) {
    next = createDocumentVersion(next, {
      versionId: targetId,
      localRoot: input.localRoot ?? rewritePath(source.localRoot ?? "", source.id, targetId),
      remoteRoot: input.remoteRoot ?? rewritePath(source.remoteRoot ?? "", source.id, targetId),
      locales: Object.keys(source.locales),
      at: input.at
    });
    findVersion(next, targetId).copiedFrom = source.id;
  } else if (findVersion(next, targetId).pages.length > 0) {
    throw new Error(`\u7248\u672C ${targetId} \u5DF2\u6709\u9875\u9762\uFF0C\u62D2\u7EDD\u8986\u76D6`);
  } else {
    findVersion(next, targetId).copiedFrom = source.id;
  }
  const target = findVersion(next, targetId);
  const files = [];
  const sourcePaths = [];
  for (const file of input.files) {
    const fromPath = normalizeLocal2(file.localPath);
    const locale = localeForFile(source, fromPath, readWikiMetaFromMarkdown(file.markdown).locale);
    if (!locale) continue;
    sourcePaths.push(fromPath);
    const meta = readWikiMetaFromMarkdown(file.markdown);
    const previousRemotePath = normalizeWikiPath(meta.path ?? "") || fallbackRemotePath(source, fromPath, locale);
    const nextRemotePath = rewritePath(
      previousRemotePath,
      source.id,
      targetId,
      target.remoteRoot ?? rewritePath(source.remoteRoot ?? "", source.id, targetId)
    );
    const toPath = rewritePath(fromPath, source.id, targetId, localeRoot(target, locale, source, fromPath, targetId));
    const previousPageKey = meta.pageKey?.trim() ? sharedPageKey({
      documentId: meta.documentId ?? manifest.documentId,
      version: meta.version ?? source.id,
      locale,
      pageKey: meta.pageKey
    }) : buildSharedPageKey(manifest.documentId, source.id, pageSlug(source, fromPath, locale, previousRemotePath));
    const nextPageKey = retargetPageKey(previousPageKey, source.id, targetId, manifest.documentId, pageSlug(source, fromPath, locale, previousRemotePath));
    const nextMarkdown = applyWikiFrontmatter(file.markdown, {
      path: nextRemotePath,
      locale,
      documentId: meta.documentId ?? manifest.documentId,
      version: targetId,
      pageKey: nextPageKey
    });
    files.push({
      fromPath,
      toPath,
      nextMarkdown,
      previousPageKey,
      nextPageKey,
      previousRemotePath,
      nextRemotePath,
      locale
    });
  }
  if (files.some((file) => sourcePaths.includes(file.toPath))) {
    throw new Error("\u7248\u672C\u590D\u5236\u4F1A\u8986\u76D6\u6E90\u7248\u672C\u6587\u4EF6\uFF0C\u5DF2\u4E2D\u6B62");
  }
  const destinations = files.map((file) => file.toPath);
  if (new Set(destinations).size !== destinations.length) {
    throw new Error("\u7248\u672C\u590D\u5236\u540E\u51FA\u73B0\u91CD\u590D\u7684\u76EE\u6807\u8DEF\u5F84");
  }
  target.pages = mergeCopiedPages(files);
  for (const locale of unique4(files.map((file) => file.locale))) {
    const state = target.locales[locale] ?? emptyLocale(locale);
    state.publishStatus = "unpublished";
    delete state.publishedAt;
    delete state.lastError;
    state.stale = false;
    delete state.staleSince;
    const sourceState = source.locales[locale];
    state.localRoot = rewritePath(sourceState?.localRoot ?? localeRootHint(source, locale, files, locale), source.id, targetId);
    target.locales[locale] = state;
  }
  return {
    documentId: manifest.documentId,
    sourceVersion: source.id,
    targetVersion: targetId,
    files,
    sourcePaths,
    nextManifest: next
  };
}
function assertCopyDoesNotMutateSource(plan) {
  const writes = new Set(plan.files.map((file) => file.toPath));
  for (const sourcePath of plan.sourcePaths) {
    if (writes.has(sourcePath)) {
      throw new Error(`\u7248\u672C\u590D\u5236\u4F1A\u5199\u5165\u6E90\u6587\u4EF6 ${sourcePath}`);
    }
  }
  for (const file of plan.files) {
    if (file.nextPageKey === file.previousPageKey) {
      throw new Error(`\u65B0\u7248\u672C\u4ECD\u590D\u7528\u4E86\u65E7 pageKey ${file.previousPageKey}`);
    }
    if (file.nextRemotePath === file.previousRemotePath) {
      throw new Error(`\u65B0\u7248\u672C\u4ECD\u590D\u7528\u4E86\u65E7 Wiki \u8DEF\u5F84 ${file.previousRemotePath}`);
    }
    if (file.toPath === file.fromPath) {
      throw new Error(`\u65B0\u7248\u672C\u4ECD\u590D\u7528\u4E86\u65E7\u672C\u5730\u8DEF\u5F84 ${file.fromPath}`);
    }
  }
}
function rewritePath(path, fromVersion, toVersion, fallbackPrefix) {
  const normalized = normalizeLocal2(path);
  if (!normalized) {
    return normalizeLocal2([fallbackPrefix, toVersion].filter(Boolean).join("/"));
  }
  const from = fromVersion.trim();
  const to = toVersion.trim();
  const parts = normalized.split("/").filter(Boolean);
  const index = parts.findIndex((part) => part === from);
  if (index !== -1) {
    parts[index] = to;
    return parts.join("/");
  }
  if (fallbackPrefix) {
    const prefix = normalizeLocal2(fallbackPrefix);
    if (prefix && (normalized === prefix || normalized.startsWith(`${prefix}/`))) {
      const rest = normalized.slice(prefix.length).replace(/^\/+/, "");
      return [prefix, rest].filter(Boolean).join("/");
    }
  }
  const last = parts.pop() ?? "";
  const hasExt = /\.[A-Za-z0-9]+$/.test(last);
  if (hasExt) return [...parts, to, last].filter(Boolean).join("/");
  return [...parts, last, to].filter(Boolean).join("/");
}
function mergeCopiedPages(files) {
  const pages = /* @__PURE__ */ new Map();
  for (const file of files) {
    const page = pages.get(file.nextPageKey) ?? { pageKey: file.nextPageKey, locales: {} };
    page.locales[file.locale] = {
      locale: file.locale,
      localPath: file.toPath,
      remotePath: file.nextRemotePath,
      stale: false
    };
    pages.set(file.nextPageKey, page);
  }
  return [...pages.values()];
}
function emptyVersion(id, input) {
  const locales = {};
  for (const locale of input.locales) {
    locales[locale] = emptyLocale(locale, input.localRoot ? `${normalizeLocal2(input.localRoot)}/${locale}` : void 0);
  }
  const version = {
    id,
    status: "draft",
    createdAt: input.at,
    locales,
    pages: []
  };
  if (input.localRoot?.trim()) version.localRoot = normalizeLocal2(input.localRoot);
  if (input.remoteRoot?.trim()) version.remoteRoot = normalizeLocal2(input.remoteRoot);
  return version;
}
function emptyLocale(locale, localRoot) {
  const state = { locale, stale: false, publishStatus: "unpublished" };
  if (localRoot) state.localRoot = normalizeLocal2(localRoot);
  return state;
}
function localeForFile(version, localPath, frontmatterLocale) {
  if (frontmatterLocale?.trim()) {
    return frontmatterLocale.trim();
  }
  for (const [locale, state] of Object.entries(version.locales)) {
    if (state.localRoot && pathUnder(state.localRoot, localPath)) return locale;
  }
  if (version.localRoot && pathUnder(version.localRoot, localPath)) {
    const rest = localPath.slice(version.localRoot.length).replace(/^\/+/, "");
    const first = rest.split("/")[0];
    if (first && version.locales[first]) return first;
  }
  const locales = Object.keys(version.locales);
  return locales.length === 1 ? locales[0] : void 0;
}
function localeRoot(target, locale, source, fromPath, targetId) {
  if (target.locales[locale]?.localRoot) return target.locales[locale].localRoot;
  const sourceRoot = source.locales[locale]?.localRoot;
  if (sourceRoot) return rewritePath(sourceRoot, source.id, targetId);
  if (target.localRoot) return `${target.localRoot}/${locale}`;
  if (source.localRoot) return `${rewritePath(source.localRoot, source.id, targetId)}/${locale}`;
  return rewritePath(parentDir(fromPath), source.id, targetId);
}
function localeRootHint(source, locale, files, code) {
  return source.locales[locale]?.localRoot ?? parentDir(files.find((file) => file.locale === code)?.fromPath ?? "") ?? "";
}
function fallbackRemotePath(version, localPath, locale) {
  const root = version.locales[locale]?.localRoot ?? version.localRoot ?? "";
  const stem = (pathUnder(root, localPath) ? localPath.slice(root.length) : localPath).replace(/^\/+/, "").replace(/\.(md|markdown)$/i, "");
  const prefix = version.remoteRoot ?? "";
  return normalizeWikiPath([prefix, stem].filter(Boolean).join("/"));
}
function pageSlug(version, localPath, locale, remotePath) {
  const root = version.locales[locale]?.localRoot ?? version.localRoot ?? "";
  if (root && pathUnder(root, localPath)) {
    return localPath.slice(root.length).replace(/^\/+/, "").replace(/\.(md|markdown)$/i, "");
  }
  const remoteRoot = version.remoteRoot ?? "";
  if (remoteRoot && (remotePath === remoteRoot || remotePath.startsWith(`${remoteRoot}/`))) {
    return remotePath.slice(remoteRoot.length).replace(/^\/+/, "");
  }
  const parts = remotePath.split("/").filter(Boolean);
  return parts[parts.length - 1] ?? remotePath;
}
function retargetPageKey(previous, fromVersion, toVersion, documentId, slug) {
  if (previous.includes(`/${fromVersion}/`) || previous.endsWith(`/${fromVersion}`) || previous.startsWith(`${fromVersion}/`)) {
    return previous.split("/").map((part) => part === fromVersion ? toVersion : part).join("/");
  }
  return buildSharedPageKey(documentId, toVersion, slug);
}
function pathUnder(root, localPath) {
  const prefix = normalizeLocal2(root);
  const path = normalizeLocal2(localPath);
  return Boolean(prefix) && (path === prefix || path.startsWith(`${prefix}/`));
}
function parentDir(path) {
  const normalized = normalizeLocal2(path);
  const slash = normalized.lastIndexOf("/");
  return slash === -1 ? "" : normalized.slice(0, slash);
}
function normalizeLocal2(path) {
  return path.replace(/\\/g, "/").replace(/^\/+/, "");
}
function unique4(values) {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

// src/documents/publish.ts
var SUCCESS_ACTIONS = ["created", "updated", "skipped"];
function versionPublishSucceeded(report, expected) {
  if (expected?.missingFiles && expected.missingFiles.length > 0) return false;
  if (expected?.unavailableFiles && expected.unavailableFiles.length > 0) return false;
  if (report.ignored > 0) return false;
  const expectedCount = expected?.expectedCount ?? expected?.notes?.length;
  if (expectedCount != null) {
    if (expectedCount === 0 || report.items.length !== expectedCount) return false;
    if (expected?.notes) {
      const byPath = new Map(report.items.map((item) => [item.localPath, item]));
      return expected.notes.every((note) => {
        const item = byPath.get(note.localPath);
        return Boolean(item && SUCCESS_ACTIONS.includes(item.action));
      });
    }
    return report.items.every((item) => SUCCESS_ACTIONS.includes(item.action));
  }
  if (report.items.length === 0) return false;
  return report.items.every((item) => SUCCESS_ACTIONS.includes(item.action));
}
function buildVersionPublishCounts(input) {
  const missing = input.missingFiles?.length ?? 0;
  const unavailable = input.unavailableFiles?.length ?? 0;
  const expected = input.notes.length;
  const found = Math.max(0, expected - missing - unavailable);
  const attempted = input.attempted ?? input.report.items.length;
  const succeeded = input.report.items.filter((item) => SUCCESS_ACTIONS.includes(item.action)).length;
  const failed = input.report.items.filter((item) => !SUCCESS_ACTIONS.includes(item.action)).length;
  const notAttempted = Math.max(0, expected - attempted - missing - unavailable);
  return { expected, found, attempted, succeeded, failed, missing, unavailable, notAttempted };
}
function applyVersionPublishResult(manifest, input) {
  const at = input.at ?? Date.now();
  const previousDefaultVersion = manifest.defaultVersion;
  const counts = buildVersionPublishCounts({
    notes: input.notes,
    report: input.report,
    missingFiles: input.missingFiles,
    unavailableFiles: input.unavailableFiles,
    attempted: input.attempted
  });
  const succeeded = versionPublishSucceeded(input.report, {
    expectedCount: input.notes.length,
    notes: input.notes,
    missingFiles: input.missingFiles,
    unavailableFiles: input.unavailableFiles
  });
  let next = cloneManifest(manifest);
  const version = findVersion(next, input.versionId);
  const locales = summarizeLocales(input.notes, input.report.items, version.locales);
  for (const summary of locales) {
    const state = version.locales[summary.locale] ?? {
      locale: summary.locale,
      stale: false,
      publishStatus: "unpublished"
    };
    state.publishStatus = summary.publishStatus;
    if (summary.publishStatus === "published") state.publishedAt = at;
    if (summary.failed > 0 || summary.conflicts > 0) {
      const first = summary.items.find((item) => !SUCCESS_ACTIONS.includes(item.action));
      state.lastError = first?.message ?? first?.action;
    } else {
      delete state.lastError;
    }
    version.locales[summary.locale] = state;
  }
  if (succeeded) {
    const sourceLocale = input.sourceLocale ?? next.sourceLocale;
    if (sourceLocale) {
      const updated = input.report.items.filter((item) => item.action === "created" || item.action === "updated");
      for (const item of updated) {
        const note = input.notes.find((candidate) => candidate.localPath === item.localPath);
        if (!note || note.locale !== sourceLocale) continue;
        next = markTranslationsStale(next, {
          versionId: input.versionId,
          pageKey: sharedPageKey({
            documentId: next.documentId,
            version: input.versionId,
            locale: note.locale,
            pageKey: note.pageKey
          }),
          sourceLocale,
          at
        });
      }
    }
  }
  if (input.setAsDefault) {
    next.pendingDefaultVersion = input.versionId;
  }
  let defaultVersionSwitched = false;
  if (input.setAsDefault && succeeded) {
    next.defaultVersion = input.versionId;
    delete next.pendingDefaultVersion;
    defaultVersionSwitched = previousDefaultVersion !== input.versionId;
  } else if (input.setAsDefault && !succeeded) {
    if (previousDefaultVersion) next.defaultVersion = previousDefaultVersion;
    else delete next.defaultVersion;
  }
  const finalVersion = findVersion(next, input.versionId);
  const finalLocales = summarizeLocales(input.notes, input.report.items, finalVersion.locales);
  return {
    documentId: next.documentId,
    versionId: input.versionId,
    success: succeeded,
    defaultVersionSwitched,
    previousDefaultVersion,
    defaultVersion: next.defaultVersion,
    pendingDefaultVersion: next.pendingDefaultVersion,
    locales: finalLocales,
    manifest: next,
    reason: succeeded ? input.setAsDefault ? "publish-succeeded-default-updated" : "publish-succeeded" : input.missingFiles && input.missingFiles.length > 0 ? "publish-failed-missing-files" : "publish-failed-default-unchanged",
    counts,
    ...input.missingFiles && input.missingFiles.length > 0 ? { missingFiles: input.missingFiles } : {},
    ...input.unavailableFiles && input.unavailableFiles.length > 0 ? { unavailableFiles: input.unavailableFiles } : {}
  };
}
function notesForVersionPublish(manifest, versionId, locales) {
  const version = findVersion(manifest, versionId);
  const allowed = locales && locales.length > 0 ? new Set(locales) : null;
  const notes = [];
  for (const page of version.pages) {
    for (const [locale, entry] of Object.entries(page.locales)) {
      if (allowed && !allowed.has(locale)) continue;
      notes.push({
        localPath: entry.localPath,
        locale,
        pageKey: page.pageKey,
        remotePath: entry.remotePath
      });
    }
  }
  return notes;
}
function summarizeLocales(notes, items, localeState) {
  const byLocale = /* @__PURE__ */ new Map();
  for (const note of notes) {
    const item = items.find((candidate) => candidate.localPath === note.localPath);
    if (!item) continue;
    const list2 = byLocale.get(note.locale) ?? [];
    list2.push(item);
    byLocale.set(note.locale, list2);
  }
  const locales = unique5([...Object.keys(localeState), ...notes.map((note) => note.locale), ...byLocale.keys()]);
  return locales.filter((locale) => byLocale.has(locale) || notes.some((note) => note.locale === locale)).map((locale) => {
    const localeItems = byLocale.get(locale) ?? [];
    const failed = localeItems.filter((item) => item.action === "error").length;
    const conflicts = localeItems.filter(
      (item) => item.action === "conflict" || item.action === "remote-changed" || item.action === "adopted"
    ).length;
    const skipped = localeItems.filter((item) => item.action === "skipped").length;
    const published = localeItems.filter((item) => item.action === "created" || item.action === "updated" || item.action === "skipped").length;
    const allOk = localeItems.length > 0 && localeItems.every((item) => SUCCESS_ACTIONS.includes(item.action));
    const publishStatus = allOk ? "published" : localeItems.length === 0 ? "unpublished" : "failed";
    return {
      locale,
      published,
      failed,
      conflicts,
      skipped,
      stale: Boolean(localeState[locale]?.stale),
      publishStatus,
      items: localeItems
    };
  });
}
function unique5(values) {
  return [...new Set(values.filter(Boolean))];
}

// src/documents/integrity.ts
function normalizeLocalPath2(path) {
  return path.replace(/\\/g, "/").replace(/^\/+/, "");
}
function inspectVersionNotes(notes, existingPaths, options2) {
  const existing = new Set([...existingPaths].map(normalizeLocalPath2));
  const unavailable = new Set([...options2?.unavailablePaths ?? []].map(normalizeLocalPath2));
  const present = [];
  const missingFiles = [];
  const unavailableFiles = [];
  for (const note of notes) {
    const path = normalizeLocalPath2(note.localPath);
    if (unavailable.has(path)) {
      unavailableFiles.push(path);
      continue;
    }
    if (existing.has(path)) {
      present.push(note);
      continue;
    }
    missingFiles.push(path);
  }
  return {
    expected: notes.length,
    found: present.length,
    missing: missingFiles.length,
    unavailable: unavailableFiles.length,
    present,
    missingFiles,
    unavailableFiles,
    issues: []
  };
}
function validateVersionManifest(manifest, versionId) {
  return validateVersionPages(findVersion(manifest, versionId));
}
function validateVersionPages(version) {
  const issues = [];
  const pageKeys = /* @__PURE__ */ new Map();
  const localPaths = /* @__PURE__ */ new Map();
  for (const page of version.pages) {
    const key = page.pageKey.trim();
    if (!key) {
      issues.push({ kind: "missing-locale-fields", message: "\u6E05\u5355\u4E2D\u6709\u9875\u9762\u7F3A\u5C11 pageKey", pageKey: page.pageKey });
    } else {
      pageKeys.set(key, (pageKeys.get(key) ?? 0) + 1);
    }
    for (const [localeKey, entry] of Object.entries(page.locales)) {
      const locale = (entry.locale || localeKey).trim();
      const localPath = entry.localPath ? normalizeLocalPath2(entry.localPath) : "";
      const remotePath = entry.remotePath?.trim() ?? "";
      if (!locale || !localPath || !remotePath) {
        issues.push({
          kind: "missing-locale-fields",
          message: `\u9875\u9762 ${key || "(\u65E0 pageKey)"} \u7684\u8BED\u8A00\u9879\u7F3A\u5C11 locale\u3001localPath \u6216 remotePath`,
          pageKey: key || void 0,
          localPath: localPath || void 0,
          locale: locale || localeKey
        });
      }
      if (localPath) {
        const previous = localPaths.get(localPath);
        if (previous) {
          issues.push({
            kind: "duplicate-local-path",
            message: `\u6E05\u5355\u4E2D localPath ${localPath} \u91CD\u590D\uFF08${previous} \u4E0E ${key || locale}\uFF09`,
            pageKey: key || void 0,
            localPath,
            locale
          });
        } else {
          localPaths.set(localPath, key || locale);
        }
      }
    }
  }
  for (const [pageKey, count3] of pageKeys) {
    if (count3 > 1) {
      issues.push({
        kind: "duplicate-page-key",
        message: `\u6E05\u5355\u4E2D pageKey ${pageKey} \u91CD\u590D`,
        pageKey
      });
    }
  }
  return issues;
}
function removeMissingVersionPages(manifest, versionId, existingPaths) {
  const existing = new Set([...existingPaths].map(normalizeLocalPath2));
  const next = cloneManifest(manifest);
  const version = findVersion(next, versionId);
  const removed = [];
  const pages = [];
  for (const page of version.pages) {
    const locales = {};
    for (const [locale, entry] of Object.entries(page.locales)) {
      const path = normalizeLocalPath2(entry.localPath);
      if (existing.has(path)) {
        locales[locale] = entry;
        continue;
      }
      removed.push({
        localPath: path,
        locale: entry.locale || locale,
        pageKey: page.pageKey,
        remotePath: entry.remotePath
      });
    }
    if (Object.keys(locales).length > 0) pages.push({ ...page, locales });
  }
  version.pages = pages;
  return { manifest: next, removed };
}

// src/documents/vault.ts
async function loadDocumentManifests(vault) {
  const paths = await listManifestPaths(vault);
  const loaded = [];
  for (const path of paths) {
    const text = await vault.read(path);
    const fallbackId = path.replace(/^.*\//, "").replace(/\.(ya?ml)$/i, "");
    loaded.push({ path, manifest: parseDocumentManifest(text, fallbackId) });
  }
  return loaded;
}
async function loadDocumentManifest(vault, documentId) {
  const path = manifestPathFor(documentId);
  if (!await exists(vault, path)) return null;
  return { path, manifest: parseDocumentManifest(await vault.read(path), documentId) };
}
async function saveDocumentManifest(vault, manifest) {
  const path = manifestPathFor(manifest.documentId);
  if (vault.mkdir) {
    try {
      await vault.mkdir(DOCUMENT_MANIFEST_DIR);
    } catch {
    }
  }
  await vault.write(path, stringifyDocumentManifest(manifest));
  return path;
}
async function applyVersionCopy(vault, plan) {
  assertCopyDoesNotMutateSource(plan);
  for (const file of plan.files) {
    if (plan.sourcePaths.includes(file.toPath)) {
      throw new Error(`\u7248\u672C\u590D\u5236\u4F1A\u8986\u76D6\u6E90\u6587\u4EF6 ${file.toPath}`);
    }
    if (await exists(vault, file.toPath)) {
      throw new Error(`\u76EE\u6807\u6587\u4EF6\u5DF2\u5B58\u5728\uFF0C\u62D2\u7EDD\u8986\u76D6\uFF1A${file.toPath}`);
    }
  }
  for (const file of plan.files) {
    const folder = parentDir2(file.toPath);
    if (folder && vault.mkdir) {
      try {
        await vault.mkdir(folder);
      } catch {
      }
    }
    await vault.write(file.toPath, file.nextMarkdown);
  }
  await saveDocumentManifest(vault, plan.nextManifest);
  return plan.nextManifest;
}
async function listManifestPaths(vault) {
  if (vault.listFiles) {
    return (await vault.listFiles()).filter(isManifestPath);
  }
  if (vault.list) {
    try {
      const listing = await vault.list(DOCUMENT_MANIFEST_DIR);
      const files = Array.isArray(listing) ? listing : listing.files;
      return files.map((file) => file.includes("/") ? file : `${DOCUMENT_MANIFEST_DIR}/${file}`).filter(isManifestPath);
    } catch {
      return [];
    }
  }
  const known = [];
  return known;
}
function isManifestPath(path) {
  const local = normalizeLocal3(path);
  return local.startsWith(`${DOCUMENT_MANIFEST_DIR}/`) && /\.(ya?ml)$/i.test(local);
}
async function exists(vault, path) {
  try {
    return await vault.exists(path);
  } catch {
    return false;
  }
}
function parentDir2(path) {
  const local = normalizeLocal3(path);
  const slash = local.lastIndexOf("/");
  return slash === -1 ? "" : local.slice(0, slash);
}
function normalizeLocal3(path) {
  return path.replace(/\\/g, "/").replace(/^\/+/, "");
}

// src/documents/plugin-ops.ts
function documentVaultFrom(host, listFiles) {
  return {
    exists: (path) => host.exists(path),
    read: (path) => host.read(path),
    write: (path, data) => host.write(path, data),
    mkdir: host.mkdir ? (path) => host.mkdir(path) : void 0,
    list: host.list ? (path) => host.list(path) : void 0,
    listFiles: async () => listFiles()
  };
}
function collectVersionFilePaths(version, allMarkdown) {
  const roots = [
    version.localRoot,
    ...Object.values(version.locales).map((state) => state.localRoot)
  ].filter((root) => Boolean(root));
  const files = /* @__PURE__ */ new Set();
  for (const path of allMarkdown) {
    const local = path.replace(/\\/g, "/").replace(/^\/+/, "");
    if (roots.some((root) => local === root || local.startsWith(`${root}/`))) files.add(local);
  }
  for (const page of version.pages) {
    for (const entry of Object.values(page.locales)) {
      files.add(entry.localPath.replace(/\\/g, "/").replace(/^\/+/, ""));
    }
  }
  return [...files];
}

// src/documents/index.ts
init_version_code();

// src/documents/version-migrate.ts
init_version_code();

// src/plugin/sync-commands.ts
async function syncAll(plugin) {
  await runSync(plugin, plugin.app.vault.getMarkdownFiles());
}
async function syncActive(plugin) {
  const file = plugin.app.workspace.getActiveFile();
  if (!file || file.extension !== "md") {
    new import_obsidian22.Notice("\u8BF7\u5148\u6253\u5F00\u4E00\u7BC7 Markdown \u7B14\u8BB0");
    return;
  }
  await runSync(plugin, [file]);
}
async function previewConversion(plugin) {
  const notice = new import_obsidian22.Notice("\u6B63\u5728\u9884\u89C8 Markdown \u8F6C\u6362\u2026", 0);
  try {
    plugin.lastConversionPreview = await buildConversionPreview(plugin);
    notice.hide();
    const items = plugin.lastConversionPreview.items;
    const blocked = items.filter((item) => item.errors.length).length;
    const warn2 = items.reduce((sum, item) => sum + item.warnings.length, 0);
    new import_obsidian22.Notice(
      blocked ? `\u5DF2\u9884\u89C8 ${items.length} \u7BC7\u7B14\u8BB0\uFF0C\u5176\u4E2D ${blocked} \u7BC7\u5B58\u5728\u4F1A\u963B\u6B62\u53D1\u5E03\u7684\u9644\u4EF6\u95EE\u9898\u3002` : warn2 ? `\u5DF2\u9884\u89C8 ${items.length} \u7BC7\u7B14\u8BB0\uFF0C\u5171 ${warn2} \u6761\u63D0\u793A\u3002` : `\u5DF2\u9884\u89C8 ${items.length} \u7BC7\u7B14\u8BB0\u7684\u8F6C\u6362\u7ED3\u679C\u3002`
    );
    await plugin.activateView();
    plugin.refreshView();
  } catch (error) {
    notice.hide();
    new import_obsidian22.Notice(error instanceof Error ? error.message : String(error));
  }
}
async function buildConversionPreview(plugin) {
  const files = plugin.app.vault.getMarkdownFiles();
  const ctx = {
    app: plugin.app,
    settings: plugin.settings,
    store: { assets: plugin.assets, persist: () => plugin.persist() },
    siteId: plugin.settings.siteId,
    locale: plugin.settings.locale || "zh",
    allowUpload: false
  };
  const items = [];
  for (const file of files) {
    const source = await plugin.app.vault.read(file);
    const body = stripMarkdownFrontmatter(source).replace(/^\r?\n/, "");
    const transformed = await transformMarkdown(
      body,
      (target, heading2, embed) => resolveWikiLink(ctx, file, target, heading2, embed),
      (href, embed) => resolveMarkdownLink(ctx, file, href, embed)
    );
    items.push({ localPath: file.path, ...transformed });
  }
  return { items, scope: "vault" };
}
async function previewMappings(plugin) {
  const notice = new import_obsidian22.Notice("\u6B63\u5728\u8BA1\u7B97\u6620\u5C04\u9884\u89C8\u2026", 0);
  try {
    const preview = await buildMappingPreview2(plugin);
    plugin.lastMappingPreview = preview;
    notice.hide();
    const conflictCount = preview.conflicts.length;
    new import_obsidian22.Notice(
      conflictCount ? `\u6620\u5C04\u9884\u89C8\uFF1A${preview.items.length} \u7BC7\u53EF\u53D1\u5E03\uFF0C${conflictCount} \u7EC4\u8DEF\u5F84\u51B2\u7A81` : `\u6620\u5C04\u9884\u89C8\uFF1A${preview.items.length} \u7BC7\u53EF\u53D1\u5E03`
    );
    await plugin.activateView();
    plugin.refreshView();
  } catch (error) {
    notice.hide();
    new import_obsidian22.Notice(error instanceof Error ? error.message : String(error));
  }
}
async function mappingConfigForSync(plugin) {
  const loaded = await loadVaultMappingConfig(plugin.app.vault.adapter);
  return {
    config: applyMappingDefaults(loaded.config, {
      siteId: plugin.settings.siteId,
      locale: plugin.settings.locale
    }),
    error: loaded.error
  };
}
async function buildMappingPreview2(plugin) {
  const loaded = await loadVaultMappingConfig(plugin.app.vault.adapter);
  const config = applyMappingDefaults(loaded.config, {
    siteId: plugin.settings.siteId,
    locale: plugin.settings.locale
  });
  const notes = [];
  for (const file of plugin.app.vault.getMarkdownFiles()) {
    const cached = plugin.app.metadataCache.getFileCache(file)?.frontmatter;
    const frontmatter = cached ?? parseMarkdownFrontmatter(await plugin.app.vault.read(file));
    notes.push({ localPath: file.path, frontmatter });
  }
  const preview = buildMappingPreview(notes, config);
  return {
    ...preview,
    config,
    configPath: loaded.path,
    configFound: loaded.found,
    configError: loaded.error
  };
}
async function runSync(plugin, files) {
  if (plugin.syncing) {
    new import_obsidian22.Notice("\u540C\u6B65\u6B63\u5728\u8FDB\u884C");
    return;
  }
  try {
    plugin.assertConfigured();
  } catch (error) {
    new import_obsidian22.Notice(error instanceof Error ? error.message : String(error));
    return;
  }
  plugin.syncing = true;
  const notice = new import_obsidian22.Notice("\u6B63\u5728\u540C\u6B65\u5230 Wiki.js\u2026", 0);
  try {
    const mapping = await mappingConfigForSync(plugin);
    if (mapping.error) {
      new import_obsidian22.Notice(`\u6620\u5C04\u914D\u7F6E\u65E0\u6CD5\u4F7F\u7528\uFF1A${mapping.error}\u3002\u5C06\u53EA\u540C\u6B65\u5199\u4E86\u663E\u5F0F\u8DEF\u5F84\u7684\u7B14\u8BB0\u3002`);
    }
    plugin.lastReport = await syncFiles(plugin.app, plugin.settings, {
      records: plugin.records,
      assets: plugin.assets,
      documentSyncStates: plugin.documentSyncStates,
      baselineStore: plugin.baselineStore,
      v2BaseStore: plugin.v2BaseStore,
      persist: () => plugin.persist()
    }, files, { mappingConfig: mapping.config });
    plugin.lastReport = await recordSyncOperator(plugin, plugin.lastReport);
    await plugin.persist();
    const report = plugin.lastReport;
    await touchTranslationsFromReport(plugin, report);
    notice.hide();
    new import_obsidian22.Notice(`\u540C\u6B65\u5B8C\u6210\uFF1A\u65B0\u5EFA ${report.created}\uFF0C\u66F4\u65B0 ${report.updated}\uFF0C\u51B2\u7A81 ${report.conflicts}\uFF0C\u8FDC\u7AEF\u5DF2\u6539 ${report.remoteChanged}\uFF0C\u672A\u8986\u76D6 ${report.adopted}\uFF0C\u5931\u8D25 ${report.failed}`);
    plugin.refreshView();
  } catch (error) {
    notice.hide();
    new import_obsidian22.Notice(error instanceof Error ? error.message : String(error));
  } finally {
    plugin.syncing = false;
  }
}
async function resolveOperator(plugin) {
  const resolution = await resolveCurrentOperator(plugin);
  return resolution.operatorVerified ? resolution.operator : void 0;
}
async function resolveCurrentOperator(plugin) {
  const client = new WikiJsClient(plugin.settings.baseUrl, plugin.settings.apiToken);
  const resolution = await resolveVerifiedOperator(() => client.whoamiProfile());
  if (resolution.operatorVerified && resolution.operator) {
    plugin.lastOperator = resolution.operator;
  }
  return resolution;
}
async function recordSyncOperator(plugin, report) {
  const resolution = await resolveCurrentOperator(plugin);
  const next = attachOperatorToReport(report, resolution);
  plugin.syncHistory = appendSyncHistory(plugin.syncHistory, historyEntriesFromReport(next));
  return next;
}
async function claimActiveNote(plugin) {
  try {
    plugin.assertConfigured();
  } catch (error) {
    new import_obsidian22.Notice(error instanceof Error ? error.message : String(error));
    return;
  }
  const file = plugin.app.workspace.getActiveFile();
  if (!file || file.extension !== "md") {
    new import_obsidian22.Notice("\u8BF7\u5148\u6253\u5F00\u4E00\u7BC7 Markdown \u7B14\u8BB0");
    return;
  }
  const notice = new import_obsidian22.Notice("\u6B63\u5728\u8BFB\u53D6\u8FDC\u7AEF\u9875\u9762\u2026", 0);
  try {
    const mapping = await mappingConfigForSync(plugin);
    const frontmatter = plugin.app.metadataCache.getFileCache(file)?.frontmatter ?? parseMarkdownFrontmatter(await plugin.app.vault.read(file));
    const resolved = resolveSyncTargets([{ localPath: file.path, frontmatter }], mapping.config);
    const target = resolved.targets[0];
    if (!target) {
      const blocked = resolved.blocked[0];
      throw new Error(blocked?.message ?? "\u5F53\u524D\u7B14\u8BB0\u6CA1\u6709\u53EF\u8BA4\u9886\u7684\u6620\u5C04\u76EE\u6807\u3002\u8BF7\u5148\u5199 wikiPath / wiki.path\uFF0C\u6216\u628A\u5B83\u653E\u5230\u5DF2\u914D\u7F6E\u7684\u76EE\u5F55\u6620\u5C04\u4E2D\u3002");
    }
    const client = new WikiJsClient(plugin.settings.baseUrl, plugin.settings.apiToken);
    const site = await client.getSite(target.siteId.trim() || "current");
    const proposal = await inspectClaimTarget(plugin.app, plugin.settings, {
      records: plugin.records,
      assets: plugin.assets,
      documentSyncStates: plugin.documentSyncStates,
      baselineStore: plugin.baselineStore,
      v2BaseStore: plugin.v2BaseStore,
      persist: () => plugin.persist()
    }, file, target, client, site);
    const current = await resolveCurrentOperator(plugin);
    notice.hide();
    const unsavedLocalChanges = hasUnsavedChanges(plugin.app, file);
    new ClaimModal(plugin.app, {
      proposal,
      currentOperator: current.operatorVerified ? current.operator : void 0,
      lastIdentifiedOperator: plugin.lastOperator ?? void 0,
      unsavedLocalChanges
    }, async (choice, flags) => {
      const decision = applyClaimDecision({
        proposal,
        choice,
        confirmOverwriteRemote: flags.confirmOverwriteRemote,
        confirmOverwriteLocal: flags.confirmOverwriteLocal,
        unsavedLocalChanges
      });
      if (decision.choice === "defer") {
        new import_obsidian22.Notice(decision.message);
        return;
      }
      if (decision.choice === "record-state-only") {
        plugin.records[proposal.localPath] = decision.record;
        await plugin.persist();
        new import_obsidian22.Notice(decision.message);
        plugin.refreshView();
        return;
      }
      if (decision.choice === "overwrite-local-from-remote") {
        if (proposal.remoteContent == null) throw new Error("\u65E0\u6CD5\u8BFB\u53D6\u8FDC\u7AEF\u6B63\u6587\uFF0C\u4E0D\u80FD\u8986\u76D6\u672C\u5730");
        const markdown = claimOverwriteMarkdown({
          remoteContent: proposal.remoteContent,
          localMarkdown: await plugin.app.vault.read(file),
          remotePath: proposal.remotePath,
          locale: proposal.locale,
          remotePageId: proposal.remotePageId,
          siteId: proposal.siteId,
          title: proposal.remoteTitle
        });
        await plugin.app.vault.modify(file, markdown);
        const after = await inspectClaimTarget(plugin.app, plugin.settings, {
          records: plugin.records,
          assets: plugin.assets,
          persist: () => plugin.persist()
        }, file, target, client, site);
        if (!after.remotePageId || !after.remoteHash) {
          throw new Error("\u5DF2\u5199\u5165\u672C\u5730\uFF0C\u4F46\u65E0\u6CD5\u8BA1\u7B97\u8FDC\u7AEF\u54C8\u5E0C\uFF0C\u672A\u628A\u8BB0\u5F55\u6807\u4E3A\u5DF2\u540C\u6B65");
        }
        plugin.records[proposal.localPath] = buildSyncedRecordAfterOverwrite({
          proposal: after,
          localHash: after.localHash,
          remoteHash: after.remoteHash
        });
        await plugin.persist();
        new import_obsidian22.Notice(decision.message);
        plugin.refreshView();
        return;
      }
      plugin.lastReport = await syncFiles(plugin.app, plugin.settings, {
        records: plugin.records,
        assets: plugin.assets,
        documentSyncStates: plugin.documentSyncStates,
        baselineStore: plugin.baselineStore,
        v2BaseStore: plugin.v2BaseStore,
        persist: () => plugin.persist()
      }, [file], {
        mappingConfig: mapping.config,
        claimWrites: {
          [file.path]: { confirm: true, plannedRemoteHash: proposal.remoteHash }
        }
      });
      plugin.lastReport = await recordSyncOperator(plugin, plugin.lastReport);
      await plugin.persist();
      new import_obsidian22.Notice(plugin.lastReport.items[0]?.message ?? decision.message);
      plugin.refreshView();
    }).open();
  } catch (error) {
    notice.hide();
    new import_obsidian22.Notice(error instanceof Error ? error.message : String(error));
  }
}
async function touchTranslationsFromReport(plugin, report) {
  const updated = report.items.filter((item) => item.action === "created" || item.action === "updated");
  if (updated.length === 0) return;
  await plugin.refreshDocuments();
  const vault = documentVaultFrom(plugin.app.vault.adapter, () => plugin.app.vault.getFiles().map((file) => file.path));
  for (const loaded of plugin.documentManifests) {
    const sourceLocale = loaded.manifest.sourceLocale;
    if (!sourceLocale) continue;
    let manifest = loaded.manifest;
    let dirty = false;
    for (const version of loaded.manifest.versions) {
      for (const page of version.pages) {
        const source = page.locales[sourceLocale];
        if (!source) continue;
        if (!updated.some((item) => item.localPath === source.localPath)) continue;
        manifest = markTranslationsStale(manifest, {
          versionId: version.id,
          pageKey: page.pageKey,
          sourceLocale
        });
        dirty = true;
      }
    }
    if (dirty) await saveDocumentManifest(vault, manifest);
  }
  if (plugin.documentManifests.length > 0) await plugin.refreshDocuments();
}
function hasUnsavedChanges(app, file) {
  const leaves = app.workspace.getLeavesOfType("markdown");
  for (const leaf of leaves) {
    const view = leaf.view;
    if (!(view instanceof import_obsidian22.MarkdownView) || view.file?.path !== file.path) continue;
    const buffer = view.editor?.getValue();
    if (typeof buffer !== "string") continue;
    const saved = view.data;
    if (typeof saved === "string") return buffer !== saved;
  }
  return false;
}

// src/plugin/document-commands.ts
var import_obsidian23 = require("obsidian");
init_paths();
init_links2();
init_types();
function documentVault(plugin) {
  return documentVaultFrom(plugin.app.vault.adapter, () => plugin.app.vault.getFiles().map((file) => file.path));
}
async function refreshDocuments(plugin) {
  plugin.documentManifests = await loadDocumentManifests(documentVault(plugin));
  await plugin.refreshReviews();
  plugin.refreshVersionView();
  return plugin.documentManifests;
}
async function createDocumentCollection(plugin, input) {
  const documentId = input.documentId.trim();
  if (!documentId) throw new Error("documentId \u4E0D\u80FD\u4E3A\u7A7A");
  const vault = documentVault(plugin);
  if (await loadDocumentManifest(vault, documentId)) {
    throw new Error(`\u6587\u6863 ${documentId} \u5DF2\u5B58\u5728`);
  }
  const manifest = createEmptyManifest({
    documentId,
    title: input.title,
    sourceLocale: input.sourceLocale,
    locales: input.locales
  });
  await saveDocumentManifest(vault, manifest);
  await plugin.refreshDocuments();
  new import_obsidian23.Notice(`\u5DF2\u521B\u5EFA\u6587\u6863\u96C6 ${manifest.documentId}`);
}
async function createDocumentVersion2(plugin, documentId, input) {
  const vault = documentVault(plugin);
  const loaded = await loadDocumentManifest(vault, documentId.trim());
  if (!loaded) throw new Error(`\u627E\u4E0D\u5230\u6587\u6863 ${documentId}`);
  const next = createDocumentVersion(loaded.manifest, input);
  await saveDocumentManifest(vault, next);
  await plugin.refreshDocuments();
  new import_obsidian23.Notice(`\u5DF2\u521B\u5EFA\u7248\u672C ${input.versionId.trim()}`);
}
async function copyDocumentVersion(plugin, documentId, sourceVersion, targetVersion) {
  const vault = documentVault(plugin);
  const loaded = await loadDocumentManifest(vault, documentId.trim());
  if (!loaded) throw new Error(`\u627E\u4E0D\u5230\u6587\u6863 ${documentId}`);
  const source = findVersion(loaded.manifest, sourceVersion.trim());
  const allMarkdown = plugin.app.vault.getMarkdownFiles().map((file) => file.path);
  const files = [];
  for (const path of collectVersionFilePaths(source, allMarkdown)) {
    const file = plugin.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof import_obsidian23.TFile)) continue;
    files.push({ localPath: path, markdown: await plugin.app.vault.read(file) });
  }
  if (files.length === 0) throw new Error(`\u7248\u672C ${sourceVersion} \u4E0B\u6CA1\u6709\u53EF\u590D\u5236\u7684\u7B14\u8BB0`);
  const plan = planVersionCopy(loaded.manifest, {
    sourceVersion: sourceVersion.trim(),
    targetVersion: targetVersion.trim(),
    files
  });
  await applyVersionCopy(vault, plan);
  await plugin.refreshDocuments();
  new import_obsidian23.Notice(`\u5DF2\u590D\u5236 ${sourceVersion} \u5230 ${targetVersion}\uFF0C\u5171 ${plan.files.length} \u7BC7\uFF0C\u672A\u6539\u52A8\u6E90\u7248\u672C\u6587\u4EF6`);
}
async function changeVersionStatus(plugin, documentId, versionId, status) {
  const nextStatus = status.trim();
  if (!VERSION_STATUSES.includes(nextStatus)) {
    throw new Error("\u72B6\u6001\u53EA\u80FD\u662F draft\u3001active\u3001maintenance\u3001deprecated \u6216 archived");
  }
  const vault = documentVault(plugin);
  const loaded = await loadDocumentManifest(vault, documentId.trim());
  if (!loaded) throw new Error(`\u627E\u4E0D\u5230\u6587\u6863 ${documentId}`);
  const next = transitionVersionStatus(loaded.manifest, versionId.trim(), nextStatus);
  await saveDocumentManifest(vault, next);
  await plugin.refreshDocuments();
  new import_obsidian23.Notice(`\u7248\u672C ${versionId} \u5DF2\u6539\u4E3A ${nextStatus}\u3002\u5F52\u6863\u4E0D\u4F1A\u5220\u9664\u5386\u53F2\u5185\u5BB9\u3002`);
}
async function publishDocumentVersion(plugin, documentId, versionId, options2) {
  plugin.assertConfigured();
  if (plugin.syncing) {
    new import_obsidian23.Notice("\u540C\u6B65\u6B63\u5728\u8FDB\u884C");
    return;
  }
  const vault = documentVault(plugin);
  const loaded = await loadDocumentManifest(vault, documentId.trim());
  if (!loaded) throw new Error(`\u627E\u4E0D\u5230\u6587\u6863 ${documentId}`);
  const notes = notesForVersionPublish(loaded.manifest, versionId.trim(), options2?.locales);
  if (notes.length === 0) throw new Error(`\u7248\u672C ${versionId} \u6CA1\u6709\u53EF\u53D1\u5E03\u7684\u7B14\u8BB0`);
  const manifestIssues = validateVersionManifest(loaded.manifest, versionId.trim());
  if (manifestIssues.length > 0) {
    throw new Error(`\u7248\u672C\u6E05\u5355\u65E0\u6548\uFF0C\u5DF2\u963B\u6B62\u53D1\u5E03\uFF1A${manifestIssues.map((issue) => issue.message).join("\uFF1B")}`);
  }
  const existing = [];
  const unavailable = [];
  const files = [];
  for (const note of notes) {
    const file = plugin.app.vault.getAbstractFileByPath(note.localPath);
    if (file instanceof import_obsidian23.TFile && file.extension === "md") {
      existing.push(note.localPath);
      files.push(file);
    } else if (file) {
      unavailable.push(note.localPath);
    }
  }
  const integrity = inspectVersionNotes(notes, existing, { unavailablePaths: unavailable });
  if (integrity.missing > 0 || integrity.unavailable > 0) {
    const outcome = applyVersionPublishResult(loaded.manifest, {
      versionId: versionId.trim(),
      notes,
      report: { items: [], ignored: 0 },
      setAsDefault: options2?.setAsDefault,
      sourceLocale: loaded.manifest.sourceLocale,
      missingFiles: integrity.missingFiles,
      unavailableFiles: integrity.unavailableFiles,
      attempted: 0
    });
    await saveDocumentManifest(vault, outcome.manifest);
    plugin.lastVersionOutcome = outcome;
    await plugin.refreshDocuments();
    plugin.refreshView();
    const missingText = integrity.missingFiles.join("\u3001");
    throw new Error(
      `\u7248\u672C\u6E05\u5355\u4E2D\u6709 ${integrity.missing} \u4E2A\u9875\u9762\u5728\u5E93\u4E2D\u7F3A\u5931${missingText ? `\uFF1A${missingText}` : ""}\u3002\u5DF2\u963B\u6B62\u53D1\u5E03\uFF0C\u9ED8\u8BA4\u7248\u672C\u672A\u5207\u6362\u3002`
    );
  }
  const publishLocales = options2?.locales && options2.locales.length > 0 ? normalizeLocaleList(options2.locales) : void 0;
  let batch = latestBatchFor(plugin.reviewBatches, documentId.trim(), versionId.trim(), publishLocales);
  if (plugin.settings.requireReviewBeforeVersionPublish && batch) {
    assertPublishLocalesMatchBatch(batch, publishLocales ?? batch.locales);
    const currentHashes = await currentReviewHashes(plugin, notes);
    const revision = await hashManifestRevision(loaded.manifest, versionId.trim(), batch.locales ?? publishLocales);
    const freshness = evaluateReviewFreshness({ batch, currentHashes, manifestRevision: revision });
    if (!freshness.fresh) {
      batch = applyReviewStale(batch, freshness);
      await saveReviewBatch(vault, batch);
      await plugin.refreshReviews();
      const changed = freshness.staleItems.join("\u3001");
      throw new Error(`${freshness.staleReason ?? "\u5BA1\u6838\u5185\u5BB9\u5DF2\u8FC7\u671F\uFF0C\u9700\u91CD\u65B0\u63D0\u4EA4\u5BA1\u6838"}${changed ? `\uFF1A${changed}` : ""}`);
    }
  }
  const reviewGate = canPublishWithReview({
    requireReview: plugin.settings.requireReviewBeforeVersionPublish,
    batch
  });
  if (!reviewGate.allowed) {
    const staleHint = reviewGate.reason === "batch-stale" || reviewGate.reason === "batch-missing-hash" ? "\u5BA1\u6838\u901A\u8FC7\u540E\u5185\u5BB9\u5DF2\u53D8\u5316\u6216\u7F3A\u5C11\u54C8\u5E0C\u9501\u5B9A\uFF0C\u8BF7\u91CD\u65B0\u63D0\u4EA4\u5BA1\u6838\u540E\u518D\u53D1\u5E03\u3002" : "\u8BE5\u7248\u672C\u5C1A\u672A\u5BA1\u6838\u901A\u8FC7\uFF0C\u4E0D\u80FD\u53D1\u5E03\u3002\u53EF\u5148\u5728\u7248\u672C\u7BA1\u7406\u91CC\u63D0\u4EA4\u5E76\u6279\u51C6\u5BA1\u6838\u3002\u666E\u901A\u7B14\u8BB0\u540C\u6B65\u4E0D\u8981\u6C42\u5BA1\u6838\uFF0C\u4E5F\u4E0D\u8981\u6C42\u8D70 Git\u3002";
    throw new Error(staleHint);
  }
  plugin.syncing = true;
  const notice = new import_obsidian23.Notice(`\u6B63\u5728\u53D1\u5E03 ${documentId} ${versionId}\u2026`, 0);
  try {
    const mapping = await mappingConfigForSync(plugin);
    const pathHints = {};
    for (const note of notes) {
      if (note.remotePath) pathHints[note.localPath] = note.remotePath;
    }
    const approvedHashes = batch && (batch.status === "approved" || batch.status === "published") ? Object.fromEntries(batch.items.map((item) => [item.localPath, item.approvedHash ?? item.submittedHash ?? ""]).filter((entry) => entry[1])) : void 0;
    const report = await syncFiles(plugin.app, plugin.settings, {
      records: plugin.records,
      assets: plugin.assets,
      documentSyncStates: plugin.documentSyncStates,
      baselineStore: plugin.baselineStore,
      v2BaseStore: plugin.v2BaseStore,
      persist: () => plugin.persist()
    }, files, {
      mappingConfig: mapping.config,
      pathHints,
      failFast: true,
      publishSnapshot: approvedHashes ? {
        hashes: approvedHashes,
        rehash: async (localPath) => {
          const note = notes.find((item) => item.localPath === localPath);
          if (!note) throw new Error(`\u53D1\u5E03\u5FEB\u7167\u4E2D\u627E\u4E0D\u5230 ${localPath}`);
          return hashNoteForReview(plugin, note);
        }
      } : void 0
    });
    plugin.lastReport = await recordSyncOperator(plugin, report);
    await plugin.persist();
    const outcome = applyVersionPublishResult(loaded.manifest, {
      versionId: versionId.trim(),
      notes,
      report,
      setAsDefault: options2?.setAsDefault,
      sourceLocale: loaded.manifest.sourceLocale
    });
    await saveDocumentManifest(vault, outcome.manifest);
    plugin.lastVersionOutcome = outcome;
    const publishedBatch = latestBatchFor(plugin.reviewBatches, documentId.trim(), versionId.trim(), publishLocales ?? batch?.locales);
    if (publishedBatch && (publishedBatch.status === "approved" || publishedBatch.status === "published")) {
      const completed = completeReviewedPublish(publishedBatch, outcome.success);
      await saveReviewBatch(vault, completed);
      await plugin.refreshReviews();
    }
    await plugin.refreshDocuments();
    notice.hide();
    new import_obsidian23.Notice(
      outcome.success ? `\u7248\u672C ${versionId} \u53D1\u5E03\u6210\u529F${outcome.defaultVersionSwitched ? `\uFF0C\u9ED8\u8BA4\u7248\u672C\u5DF2\u5207\u6362\u4E3A ${outcome.defaultVersion}` : ""}` : `\u7248\u672C ${versionId} \u53D1\u5E03\u672A\u5B8C\u5168\u6210\u529F\uFF0C\u9ED8\u8BA4\u7248\u672C\u4ECD\u4E3A ${outcome.defaultVersion ?? "\u672A\u8BBE\u7F6E"}`
    );
    plugin.refreshView();
  } catch (error) {
    notice.hide();
    throw error;
  } finally {
    plugin.syncing = false;
  }
}
async function refreshReviews(plugin) {
  plugin.reviewBatches = await loadReviewBatches(documentVault(plugin));
  plugin.refreshVersionView();
  return plugin.reviewBatches;
}
async function submitVersionReview(plugin, documentId, versionId, options2) {
  await plugin.refreshDocuments();
  await plugin.refreshReviews();
  const loaded = plugin.documentManifests.find((item) => item.manifest.documentId === documentId.trim());
  if (!loaded) throw new Error(`\u627E\u4E0D\u5230\u6587\u6863 ${documentId}`);
  const notes = notesForVersionPublish(loaded.manifest, versionId.trim(), options2?.locales);
  if (notes.length === 0) throw new Error(`\u7248\u672C ${versionId} \u6CA1\u6709\u53EF\u5BA1\u6838\u7684\u7B14\u8BB0`);
  const existing = notes.map((note) => note.localPath).filter((path) => {
    const file = plugin.app.vault.getAbstractFileByPath(path);
    return file instanceof import_obsidian23.TFile && file.extension === "md";
  });
  const integrity = inspectVersionNotes(notes, existing);
  if (integrity.missing > 0) {
    throw new Error(`\u63D0\u4EA4\u5BA1\u6838\u524D\u6709 ${integrity.missing} \u4E2A\u6E05\u5355\u9875\u9762\u5728\u5E93\u4E2D\u7F3A\u5931\uFF1A${integrity.missingFiles.join("\u3001")}`);
  }
  const hashes = await currentReviewHashes(plugin, notes);
  const items = [];
  for (const note of notes) {
    const file = plugin.app.vault.getAbstractFileByPath(note.localPath);
    const frontmatter = file instanceof import_obsidian23.TFile ? plugin.app.metadataCache.getFileCache(file)?.frontmatter ?? parseMarkdownFrontmatter(await plugin.app.vault.read(file)) : void 0;
    const ownership = resolveOwnership(
      ownershipFromFrontmatter(frontmatter),
      note.locale,
      { pageOwner: loaded.manifest.owner, localeOwners: loaded.manifest.localeOwners }
    );
    items.push({
      localPath: note.localPath,
      pageKey: note.pageKey,
      locale: note.locale,
      owner: ownership.pageOwner,
      languageOwner: ownership.languageOwner,
      submittedHash: hashes[note.localPath]
    });
  }
  const batch = createReviewBatch({
    id: `${documentId.trim()}-${versionId.trim()}-${Date.now()}`,
    documentId: documentId.trim(),
    versionId: versionId.trim(),
    locales: normalizeLocaleList(options2?.locales ?? notes.map((note) => note.locale)),
    items,
    requestedBy: await resolveOperator(plugin),
    manifestRevision: await hashManifestRevision(loaded.manifest, versionId.trim(), options2?.locales)
  });
  await saveReviewBatch(documentVault(plugin), batch);
  await plugin.refreshReviews();
  new import_obsidian23.Notice(`\u5DF2\u63D0\u4EA4 ${documentId} ${versionId} \u5BA1\u6838\uFF0C\u5171 ${items.length} \u7BC7`);
  return batch;
}
async function decideVersionReview(plugin, batchId, decision, comment) {
  await plugin.refreshReviews();
  const current = plugin.reviewBatches.find((batch) => batch.id === batchId);
  if (!current) throw new Error(`\u627E\u4E0D\u5230\u5BA1\u6838\u6279\u6B21 ${batchId}`);
  const reviewer = await resolveOperator(plugin);
  if (!reviewer) throw new Error("\u65E0\u6CD5\u786E\u8BA4\u5BA1\u6838\u4EBA\u3002\u8BF7\u5148\u7528\u4E2A\u4EBA\u8BBF\u95EE\u4EE4\u724C\u6D4B\u8BD5\u8FDE\u63A5\u3002");
  const next = decideReviewBatch(current, decision, reviewer, comment);
  await saveReviewBatch(documentVault(plugin), next);
  await plugin.refreshReviews();
  new import_obsidian23.Notice(decision === "approved" ? `\u5DF2\u6279\u51C6 ${batchId}\uFF0C\u53EF\u4EE5\u53D1\u5E03` : `\u5DF2\u9A73\u56DE ${batchId}`);
  return next;
}
async function removeMissingDocumentPages(plugin, documentId, versionId) {
  const vault = documentVault(plugin);
  const loaded = await loadDocumentManifest(vault, documentId.trim());
  if (!loaded) throw new Error(`\u627E\u4E0D\u5230\u6587\u6863 ${documentId}`);
  const existing = plugin.app.vault.getMarkdownFiles().map((file) => file.path);
  const result = removeMissingVersionPages(loaded.manifest, versionId.trim(), existing);
  if (result.removed.length === 0) {
    new import_obsidian23.Notice(`\u7248\u672C ${versionId} \u6CA1\u6709\u9700\u8981\u4ECE\u6E05\u5355\u79FB\u9664\u7684\u7F3A\u5931\u9875\u9762`);
    return 0;
  }
  await saveDocumentManifest(vault, result.manifest);
  await plugin.refreshDocuments();
  new import_obsidian23.Notice(`\u5DF2\u4ECE\u7248\u672C ${versionId} \u6E05\u5355\u79FB\u9664 ${result.removed.length} \u4E2A\u7F3A\u5931\u9875\u9762\uFF0C\u672A\u5199\u5165 Wiki.js`);
  return result.removed.length;
}
async function currentReviewHashes(plugin, notes) {
  const hashes = {};
  for (const note of notes) {
    hashes[note.localPath] = await hashNoteForReview(plugin, note);
  }
  return hashes;
}
async function hashNoteForReview(plugin, note) {
  const file = plugin.app.vault.getAbstractFileByPath(note.localPath);
  if (!(file instanceof import_obsidian23.TFile)) throw new Error(`\u627E\u4E0D\u5230\u7B14\u8BB0 ${note.localPath}`);
  const markdown = await plugin.app.vault.read(file);
  const assetHashes = await hashReferencedAssetsForReview(plugin, file);
  return hashReviewContent(reviewHashInputFromMarkdown(note.localPath, markdown, {
    locale: note.locale,
    remotePath: note.remotePath,
    assetHashes
  }));
}
async function hashReferencedAssetsForReview(plugin, source) {
  const hashes = {};
  const cache = plugin.app.metadataCache.getFileCache(source);
  const links = [...cache?.embeds ?? [], ...cache?.links ?? []];
  for (const link2 of links) {
    const dest = plugin.app.metadataCache.getFirstLinkpathDest(link2.link.split("#")[0], source.path);
    if (!dest || dest.extension === "md" || dest.stat.size > MAX_ASSET_BYTES) continue;
    if (hashes[dest.path]) continue;
    hashes[dest.path] = await sha256Bytes(await plugin.app.vault.readBinary(dest));
  }
  return hashes;
}

// src/plugin/release-docs-commands.ts
var import_obsidian24 = require("obsidian");

// src/release-docs/change-record.ts
init_browser();
var CHANGE_TYPES = [
  "feature",
  "improvement",
  "bugfix",
  "breaking",
  "security",
  "deprecated",
  "internal"
];
var CHANGE_STATUSES = ["draft", "in-progress", "completed"];
var RELEASE_NOTES_SECTION_TITLES = {
  feature: "\u65B0\u589E\u529F\u80FD",
  improvement: "\u6539\u8FDB",
  bugfix: "\u4FEE\u590D",
  breaking: "\u7834\u574F\u6027\u53D8\u66F4",
  security: "\u5B89\u5168",
  deprecated: "\u5F03\u7528",
  internal: "\u5185\u90E8\u53D8\u66F4"
};
function isChangeType(value) {
  return CHANGE_TYPES.includes(value);
}
function isChangeStatus(value) {
  return CHANGE_STATUSES.includes(value);
}
function slugifyChangeTitle(title) {
  const slug = title.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 48);
  return slug || "change";
}
function inferChangeId(documentId, title, now = /* @__PURE__ */ new Date()) {
  const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;
  const prefix = (documentId || "change").replace(/[^\p{L}\p{N}-]+/gu, "-");
  return `${prefix}-${stamp}-${slugifyChangeTitle(title)}`;
}
function changeRecordFileName(record) {
  return `${record.changeId}-${slugifyChangeTitle(record.title)}.md`;
}
function parseChangeRecord(markdown, localPath) {
  const split = splitMarkdownFrontmatter(markdown);
  const data = split.data ?? {};
  const title = String(data.title ?? "").trim();
  const changeId = String(data.changeId ?? "").trim();
  const changeType = String(data.changeType ?? "").trim();
  const targetVersion = String(data.targetVersion ?? "").trim();
  const status = String(data.status ?? "draft").trim();
  if (!title) throw new Error("\u53D8\u66F4\u8BB0\u5F55\u7F3A\u5C11 title");
  if (!changeId) throw new Error("\u53D8\u66F4\u8BB0\u5F55\u7F3A\u5C11 changeId");
  if (!isChangeType(changeType)) throw new Error(`\u4E0D\u652F\u6301\u7684 changeType\uFF1A${changeType || "(\u7A7A)"}`);
  if (!targetVersion) throw new Error(`\u53D8\u66F4\u8BB0\u5F55 ${changeId} \u7F3A\u5C11 targetVersion`);
  if (!isChangeStatus(status)) throw new Error(`\u4E0D\u652F\u6301\u7684 status\uFF1A${status}`);
  const wiki = isRecord13(data.wiki) ? data.wiki : {};
  const body = split.body.trim();
  const summary = String(data.summary ?? extractSection(body, "\u53D8\u66F4\u6458\u8981") ?? "").trim();
  return {
    title,
    changeId,
    changeType,
    product: optional(data.product),
    targetVersion,
    status,
    owner: optional(data.owner),
    relatedIssue: optional(data.relatedIssue),
    summary,
    modules: optional(data.modules) ?? extractSection(body, "\u5F71\u54CD\u8303\u56F4"),
    compatibility: optional(data.compatibility) ?? extractSection(body, "\u517C\u5BB9\u6027\u4E0E\u8FC1\u79FB"),
    tests: optional(data.tests) ?? extractSection(body, "\u6D4B\u8BD5\u4E0E\u9A8C\u8BC1"),
    publish: data.publish === false || data.publish === "false" ? false : data.publish === true || data.publish === "true" ? true : changeType !== "internal",
    documentId: optional(wiki.documentId) ?? optional(data.documentId),
    pageKey: optional(wiki.pageKey),
    locale: optional(wiki.locale),
    path: optional(wiki.path),
    localPath,
    body
  };
}
function buildChangeRecordMarkdown(record) {
  const frontmatter = {
    title: record.title,
    changeId: record.changeId,
    changeType: record.changeType,
    targetVersion: record.targetVersion,
    status: record.status,
    summary: record.summary
  };
  if (record.product) frontmatter.product = record.product;
  if (record.owner) frontmatter.owner = record.owner;
  if (record.relatedIssue) frontmatter.relatedIssue = record.relatedIssue;
  if (record.modules) frontmatter.modules = record.modules;
  if (record.compatibility) frontmatter.compatibility = record.compatibility;
  if (record.tests) frontmatter.tests = record.tests;
  if (record.publish === false) frontmatter.publish = false;
  if (record.documentId || record.pageKey || record.path || record.locale) {
    frontmatter.wiki = {
      ...record.documentId ? { documentId: record.documentId } : {},
      ...record.targetVersion ? { version: record.targetVersion } : {},
      ...record.pageKey ? { pageKey: record.pageKey } : {},
      ...record.locale ? { locale: record.locale } : {},
      ...record.path ? { path: record.path } : {}
    };
  }
  const body = record.body?.trim() || [
    "## \u53D8\u66F4\u6458\u8981",
    record.summary || "",
    "",
    "## \u5F71\u54CD\u8303\u56F4",
    record.modules || "",
    "",
    "## \u517C\u5BB9\u6027\u4E0E\u8FC1\u79FB",
    record.compatibility || "",
    "",
    "## \u6D4B\u8BD5\u4E0E\u9A8C\u8BC1",
    record.tests || ""
  ].join("\n").trim();
  return `---
${stringify3(frontmatter).trim()}
---

${body}
`;
}
function optional(value) {
  if (typeof value === "string" && value.trim()) return value.trim();
  return void 0;
}
function isRecord13(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
function extractSection(body, heading2) {
  const pattern = new RegExp(`^##\\s+${heading2}\\s*$([\\s\\S]*?)(?=^##\\s+|$)`, "m");
  const match = body.match(pattern);
  const text = match?.[1]?.trim();
  return text || void 0;
}

// src/release-docs/collector.ts
var RELEASE_NOTES_START = "<!-- wiki-sync:release-notes:start -->";
var RELEASE_NOTES_END = "<!-- wiki-sync:release-notes:end -->";
var SECTION_ORDER = ["breaking", "security", "feature", "improvement", "bugfix", "deprecated"];
function collectChangeRecords(files, targetVersion) {
  const records = [];
  const issues = [];
  const skipped = [];
  const seen = /* @__PURE__ */ new Set();
  for (const file of files) {
    let record;
    try {
      record = parseChangeRecord(file.markdown, file.localPath);
    } catch (error) {
      issues.push({ localPath: file.localPath, message: error instanceof Error ? error.message : String(error) });
      continue;
    }
    if (seen.has(record.changeId)) {
      issues.push({ localPath: file.localPath, changeId: record.changeId, message: `changeId ${record.changeId} \u91CD\u590D` });
      continue;
    }
    seen.add(record.changeId);
    records.push(record);
    if (record.targetVersion !== targetVersion) {
      skipped.push({ record, reason: `targetVersion \u4E3A ${record.targetVersion}\uFF0C\u4E0D\u662F ${targetVersion}`, localPath: file.localPath });
      continue;
    }
    if (record.status !== "completed") {
      skipped.push({ record, reason: `\u72B6\u6001\u4E3A ${record.status}\uFF0C\u5C1A\u672A\u5B8C\u6210`, localPath: file.localPath });
      continue;
    }
    if (record.changeType === "internal" || record.publish === false) {
      skipped.push({ record, reason: "\u5185\u90E8\u6216\u672A\u52FE\u9009\u516C\u5F00\uFF0C\u4E0D\u8FDB\u5165\u5BF9\u5916 Release Notes", localPath: file.localPath });
      continue;
    }
    if (!record.owner) {
      issues.push({ localPath: file.localPath, changeId: record.changeId, message: "\u7F3A\u5C11\u8D1F\u8D23\u4EBA owner" });
    }
    if (!record.tests) {
      issues.push({ localPath: file.localPath, changeId: record.changeId, message: "\u7F3A\u5C11\u6D4B\u8BD5\u4E0E\u9A8C\u8BC1" });
    }
    if ((record.changeType === "breaking" || record.changeType === "feature") && !record.compatibility) {
      issues.push({ localPath: file.localPath, changeId: record.changeId, message: "\u7F3A\u5C11\u517C\u5BB9\u6027\u8BF4\u660E" });
    }
    records[records.length - 1] = record;
  }
  const included = records.filter(
    (record) => record.targetVersion === targetVersion && record.status === "completed" && record.changeType !== "internal" && record.publish !== false
  );
  return { records, included, skipped, issues };
}
function renderReleaseNotesAutoBlock(productTitle, version, records, options2) {
  const date = options2?.date ?? "";
  const status = options2?.status ?? "\u8349\u7A3F";
  const lines = [
    `# ${productTitle} ${version} Release Notes`,
    "",
    date ? `\u53D1\u5E03\u65E5\u671F\uFF1A${date}` : "\u53D1\u5E03\u65E5\u671F\uFF1A\u5F85\u5B9A",
    `\u72B6\u6001\uFF1A${status}`,
    ""
  ];
  for (const type of SECTION_ORDER) {
    const items = records.filter((record) => record.changeType === type);
    if (!items.length) continue;
    lines.push(`## ${RELEASE_NOTES_SECTION_TITLES[type]}`);
    for (const item of items) {
      const summary = item.summary ? `\uFF1A${item.summary.replace(/\s+/g, " ").trim()}` : "";
      lines.push(`- **${item.title}**${summary}`);
    }
    lines.push("");
  }
  return lines.join("\n").trim() + "\n";
}
function wrapReleaseNotesBlock(autoBlock) {
  return `${RELEASE_NOTES_START}
${autoBlock.trim()}
${RELEASE_NOTES_END}
`;
}
function applyReleaseNotes(existing, autoBlock) {
  const wrapped = wrapReleaseNotesBlock(autoBlock);
  if (!existing || !existing.trim()) {
    return { markdown: wrapped, usedCopyPath: false };
  }
  const start = existing.indexOf(RELEASE_NOTES_START);
  const end = existing.indexOf(RELEASE_NOTES_END);
  if (start >= 0 && end > start) {
    const after = end + RELEASE_NOTES_END.length;
    const markdown = `${existing.slice(0, start)}${wrapped}${existing.slice(after).replace(/^\r?\n/, "")}`;
    return { markdown, usedCopyPath: false };
  }
  return { markdown: wrapped, usedCopyPath: true };
}
function generatedReleaseNotesPath(preferredPath) {
  return preferredPath.replace(/\.md$/i, "") + ".generated.md";
}

// src/plugin/release-docs-commands.ts
function changeRootFor(plugin, documentId, versionId) {
  const loaded = plugin.documentManifests.find((item) => item.manifest.documentId === documentId);
  const version = loaded?.manifest.versions.find((item) => item.id === versionId);
  const root = version?.changeRecordRoot?.replace(/\/$/, "") || "Changes";
  return `${root}/${versionId}`;
}
function docsRootFor(plugin, documentId, versionId) {
  const loaded = plugin.documentManifests.find((item) => item.manifest.documentId === documentId);
  const version = loaded?.manifest.versions.find((item) => item.id === versionId);
  return (version?.localRoot || `Docs/${versionId}`).replace(/\/$/, "");
}
async function ensureFolder2(plugin, folder) {
  const parts = folder.split("/").filter(Boolean);
  let current = "";
  for (const part of parts) {
    current = current ? `${current}/${part}` : part;
    if (!await plugin.app.vault.adapter.exists(current)) {
      await plugin.app.vault.adapter.mkdir(current);
    }
  }
}
function openRecordChangeModal(plugin) {
  const documentId = plugin.documentManifests[0]?.manifest.documentId ?? "";
  const versionId = plugin.documentManifests[0]?.manifest.versions.at(-1)?.id ?? "";
  new FormModal(
    plugin.app,
    "\u8BB0\u5F55\u9879\u76EE\u529F\u80FD/\u7F3A\u9677\u53D8\u66F4",
    [
      { key: "documentId", label: "\u6587\u6863\u96C6", value: documentId },
      { key: "targetVersion", label: "\u76EE\u6807\u7248\u672C", value: versionId },
      { key: "changeType", label: "\u7C7B\u578B", placeholder: "feature / improvement / bugfix / breaking / security / deprecated / internal", value: "feature" },
      { key: "title", label: "\u6807\u9898", placeholder: "\u652F\u6301 OAuth2 \u767B\u5F55" },
      { key: "summary", label: "\u53D8\u66F4\u6458\u8981" },
      { key: "changeId", label: "\u53D8\u66F4 ID\uFF08\u53EF\u7559\u7A7A\u81EA\u52A8\u751F\u6210\uFF09" },
      { key: "owner", label: "\u8D1F\u8D23\u4EBA" },
      { key: "compatibility", label: "\u517C\u5BB9\u6027\u4E0E\u8FC1\u79FB" },
      { key: "tests", label: "\u6D4B\u8BD5\u4E0E\u9A8C\u8BC1" },
      { key: "createFeaturePage", label: "\u540C\u65F6\u521B\u5EFA\u6B63\u5F0F\u529F\u80FD\u6587\u6863", type: "toggle", value: "false" }
    ],
    async (values) => {
      const title = String(values.title ?? "").trim();
      const summary = String(values.summary ?? "").trim();
      const docId = String(values.documentId ?? "").trim();
      const targetVersion = String(values.targetVersion ?? "").trim();
      const changeType = String(values.changeType ?? "feature").trim();
      if (!title || !summary || !docId || !targetVersion) {
        new import_obsidian24.Notice("\u8BF7\u586B\u5199\u6587\u6863\u96C6\u3001\u76EE\u6807\u7248\u672C\u3001\u6807\u9898\u548C\u53D8\u66F4\u6458\u8981\u3002");
        return;
      }
      if (!isChangeType(changeType)) {
        new import_obsidian24.Notice("\u53D8\u66F4\u7C7B\u578B\u65E0\u6548\u3002");
        return;
      }
      const changeId = String(values.changeId ?? "").trim() || inferChangeId(docId, title);
      const folder = changeRootFor(plugin, docId, targetVersion);
      const fileName2 = changeRecordFileName({ changeId, title });
      const localPath = `${folder}/${fileName2}`;
      if (await plugin.app.vault.adapter.exists(localPath)) {
        new import_obsidian24.Notice(`\u53D8\u66F4\u8BB0\u5F55\u5DF2\u5B58\u5728\uFF1A${localPath}`);
        return;
      }
      const markdown = buildChangeRecordMarkdown({
        title,
        changeId,
        changeType,
        product: docId,
        targetVersion,
        status: "completed",
        owner: String(values.owner ?? "").trim() || void 0,
        summary,
        compatibility: String(values.compatibility ?? "").trim() || void 0,
        tests: String(values.tests ?? "").trim() || void 0,
        documentId: docId
      });
      await ensureFolder2(plugin, folder);
      await plugin.app.vault.adapter.write(localPath, markdown);
      if (values.createFeaturePage) {
        const docsRoot = docsRootFor(plugin, docId, targetVersion);
        const featurePath = `${docsRoot}/features/${slugifyChangeTitle(title)}.md`;
        if (!await plugin.app.vault.adapter.exists(featurePath)) {
          await ensureFolder2(plugin, featurePath.split("/").slice(0, -1).join("/"));
          await plugin.app.vault.adapter.write(
            featurePath,
            `---
title: ${title}
wiki:
  documentId: ${docId}
  version: "${targetVersion}"
  pageKey: ${docId}/${targetVersion}/${slugifyChangeTitle(title)}
---

# ${title}

${summary}
`
          );
        }
        new import_obsidian24.Notice(`\u5DF2\u521B\u5EFA\u53D8\u66F4\u8BB0\u5F55\u548C\u529F\u80FD\u6587\u6863\uFF1A${localPath}\u3001${featurePath}`);
      } else {
        new import_obsidian24.Notice(`\u5DF2\u521B\u5EFA\u53D8\u66F4\u8BB0\u5F55\uFF1A${localPath}`);
      }
      const file = plugin.app.vault.getAbstractFileByPath(localPath);
      if (file instanceof import_obsidian24.TFile) await plugin.app.workspace.getLeaf(true).openFile(file);
    }
  ).open();
}
async function compileReleaseNotes(plugin, documentId, versionId) {
  const docId = documentId || plugin.documentManifests[0]?.manifest.documentId;
  const ver = versionId || plugin.documentManifests.find((item) => item.manifest.documentId === docId)?.manifest.versions.at(-1)?.id;
  if (!docId || !ver) {
    new import_obsidian24.Notice("\u6CA1\u6709\u53EF\u6574\u7406\u7684\u6587\u6863\u96C6\u6216\u7248\u672C\u3002");
    return null;
  }
  const folder = changeRootFor(plugin, docId, ver);
  const paths = plugin.app.vault.getMarkdownFiles().map((file2) => file2.path.replace(/\\/g, "/")).filter((path) => path === folder || path.startsWith(folder + "/"));
  const files = [];
  for (const path of paths) {
    files.push({ localPath: path, markdown: await plugin.app.vault.adapter.read(path) });
  }
  const collected = collectChangeRecords(files, ver);
  if (collected.issues.length) {
    new import_obsidian24.Notice(`\u6574\u7406\u65F6\u53D1\u73B0 ${collected.issues.length} \u4E2A\u5B57\u6BB5\u95EE\u9898\uFF0C\u4ECD\u4F1A\u751F\u6210\u8349\u7A3F\u3002`, 8e3);
  }
  const loaded = plugin.documentManifests.find((item) => item.manifest.documentId === docId);
  const title = loaded?.manifest.title || docId;
  const autoBlock = renderReleaseNotesAutoBlock(title, ver, collected.included, { status: "\u8349\u7A3F" });
  const docsRoot = docsRootFor(plugin, docId, ver);
  const preferred = `${docsRoot}/release-notes.md`;
  const existing = await plugin.app.vault.adapter.exists(preferred) ? await plugin.app.vault.adapter.read(preferred) : void 0;
  const applied = applyReleaseNotes(existing, autoBlock);
  const outputPath = applied.usedCopyPath ? generatedReleaseNotesPath(preferred) : preferred;
  await ensureFolder2(plugin, outputPath.split("/").slice(0, -1).join("/"));
  await plugin.app.vault.adapter.write(outputPath, applied.markdown);
  if (applied.usedCopyPath) {
    new import_obsidian24.Notice(`\u5DF2\u6709\u624B\u5DE5 Release Notes \u4E14\u6CA1\u6709\u81EA\u52A8\u751F\u6210\u6807\u8BB0\uFF0C\u5DF2\u5199\u5165\u526F\u672C\uFF1A${outputPath}\uFF0C\u672A\u8986\u76D6\u539F\u6587\u3002`);
  } else {
    new import_obsidian24.Notice(`\u5DF2\u6574\u7406 Release Notes \u8349\u7A3F\uFF1A${outputPath}\uFF08\u7EB3\u5165 ${collected.included.length} \u6761\uFF0C\u8DF3\u8FC7 ${collected.skipped.length} \u6761\uFF09`);
  }
  const file = plugin.app.vault.getAbstractFileByPath(outputPath);
  if (file instanceof import_obsidian24.TFile) await plugin.app.workspace.getLeaf(true).openFile(file);
  return outputPath;
}
function openCompileReleaseNotesModal(plugin) {
  const documentId = plugin.documentManifests[0]?.manifest.documentId ?? "";
  const versionId = plugin.documentManifests[0]?.manifest.versions.at(-1)?.id ?? "";
  new FormModal(
    plugin.app,
    "\u6574\u7406\u7248\u672C\u53D8\u66F4",
    [
      { key: "documentId", label: "\u6587\u6863\u96C6", value: documentId },
      { key: "targetVersion", label: "\u76EE\u6807\u7248\u672C", value: versionId }
    ],
    async (values) => {
      await compileReleaseNotes(plugin, String(values.documentId ?? "").trim(), String(values.targetVersion ?? "").trim());
    }
  ).open();
}

// src/plugin/diagnostics.ts
var SECRET_KEY2 = /token|password|secret|authorization|apikey|api[_-]?key|bearer|jwt|cookie/i;
var JWT_LIKE = /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g;
var EMAIL_LIKE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
function redactSecrets(value) {
  return redactValue(value);
}
function buildDiagnosticExport(input) {
  const safe = redactSecrets(input);
  let protocol;
  try {
    if (input.settings.baseUrl) protocol = new URL(String(input.settings.baseUrl)).protocol.replace(":", "");
  } catch {
    protocol = input.settings.baseUrl ? "invalid" : void 0;
  }
  return {
    generatedAt: safe.generatedAt ?? Date.now(),
    pluginVersion: safe.pluginVersion,
    minAppVersion: safe.minAppVersion,
    appVersion: safe.appVersion,
    settings: {
      baseUrlConfigured: Boolean(input.settings.baseUrl && String(input.settings.baseUrl).trim()),
      baseUrlProtocol: protocol,
      tokenConfigured: Boolean(input.settings.apiToken && String(input.settings.apiToken).trim()),
      siteConfigured: Boolean(input.settings.siteId && String(input.settings.siteId).trim()),
      locale: String(safe.settings.locale ?? ""),
      publishState: String(safe.settings.publishState ?? ""),
      assetFolder: String(safe.settings.assetFolder ?? ""),
      queueServerRender: Boolean(safe.settings.queueServerRender),
      requireReviewBeforeVersionPublish: Boolean(safe.settings.requireReviewBeforeVersionPublish)
    },
    counts: {
      records: safe.recordCount,
      assets: safe.assetCount,
      history: safe.historyCount,
      reviewBatches: safe.reviewBatchCount ?? 0,
      documents: safe.documents?.length ?? 0
    },
    lastReport: safe.lastReport ?? void 0,
    lastOperator: safe.lastOperator ? { name: safe.lastOperator.name, identified: Boolean(safe.lastOperator.name) } : void 0,
    mapping: safe.mapping,
    documents: safe.documents
  };
}
function renderDiagnosticMarkdown(snapshot) {
  const lines = [
    "# Wiki Sync \u8131\u654F\u8BCA\u65AD",
    "",
    `\u751F\u6210\u65F6\u95F4\uFF1A${new Date(snapshot.generatedAt).toISOString()}`,
    `\u63D2\u4EF6\u7248\u672C\uFF1A${snapshot.pluginVersion}`,
    `manifest.minAppVersion\uFF1A${snapshot.minAppVersion}`,
    snapshot.appVersion ? `Obsidian \u7248\u672C\uFF1A${snapshot.appVersion}` : "",
    "",
    "## \u8BBE\u7F6E\uFF08\u4E0D\u542B\u5BC6\u94A5\u4E0E\u7AD9\u70B9\u5730\u5740\uFF09",
    `- Wiki.js \u5730\u5740\u5DF2\u914D\u7F6E\uFF1A${snapshot.settings.baseUrlConfigured}\uFF08\u534F\u8BAE ${snapshot.settings.baseUrlProtocol ?? "\u65E0"}\uFF09`,
    `- \u4E2A\u4EBA\u8BBF\u95EE\u4EE4\u724C\u5DF2\u914D\u7F6E\uFF1A${snapshot.settings.tokenConfigured}`,
    `- \u7AD9\u70B9\u5DF2\u9009\u62E9\uFF1A${snapshot.settings.siteConfigured}`,
    `- \u9ED8\u8BA4\u8BED\u8A00\uFF1A${snapshot.settings.locale || "\uFF08\u7A7A\uFF0C\u5C06\u4F7F\u7528\u7AD9\u70B9\u4E3B\u8BED\u8A00\uFF09"}`,
    `- \u9ED8\u8BA4\u53D1\u5E03\u72B6\u6001\uFF1A${snapshot.settings.publishState}`,
    `- \u9644\u4EF6\u76EE\u5F55\uFF1A${snapshot.settings.assetFolder}`,
    `- \u6392\u961F\u670D\u52A1\u5668\u6E32\u67D3\uFF1A${snapshot.settings.queueServerRender}`,
    `- \u7248\u672C\u53D1\u5E03\u524D\u9700\u8981\u5BA1\u6838\uFF1A${snapshot.settings.requireReviewBeforeVersionPublish}`,
    "",
    "## \u8BA1\u6570",
    `- \u540C\u6B65\u8BB0\u5F55\uFF1A${snapshot.counts.records}`,
    `- \u9644\u4EF6\u7F13\u5B58\uFF1A${snapshot.counts.assets}`,
    `- \u540C\u6B65\u5386\u53F2\uFF1A${snapshot.counts.history}`,
    `- \u5BA1\u6838\u6279\u6B21\uFF1A${snapshot.counts.reviewBatches}`,
    `- \u6587\u6863\u96C6\uFF1A${snapshot.counts.documents}`
  ];
  if (snapshot.mapping) {
    lines.push("", "## \u76EE\u5F55\u6620\u5C04", snapshot.mapping.hasConfig ? "- \u5DF2\u52A0\u8F7D `.wiki-sync/config.yaml`" : "- \u672A\u627E\u5230\u6620\u5C04\u914D\u7F6E", snapshot.mapping.error ? `- \u914D\u7F6E\u9519\u8BEF\uFF1A${snapshot.mapping.error}` : "");
  }
  if (snapshot.documents?.length) {
    lines.push("", "## \u6587\u6863\u96C6");
    for (const doc of snapshot.documents) {
      lines.push(`- ${doc.documentId}\uFF1A${doc.versions} \u4E2A\u7248\u672C${doc.defaultVersion ? `\uFF0C\u9ED8\u8BA4 ${doc.defaultVersion}` : ""}`);
    }
  }
  if (snapshot.lastReport) {
    const r = snapshot.lastReport;
    lines.push("", "## \u6700\u8FD1\u4E00\u6B21\u540C\u6B65", `- \u65B0\u5EFA ${r.created}\uFF0C\u66F4\u65B0 ${r.updated}\uFF0C\u8DF3\u8FC7 ${r.skipped}\uFF0C\u51B2\u7A81 ${r.conflicts}\uFF0C\u8FDC\u7AEF\u5DF2\u6539 ${r.remoteChanged}\uFF0C\u672A\u8986\u76D6 ${r.adopted}\uFF0C\u5931\u8D25 ${r.failed}\uFF0C\u672A\u8BBE\u8DEF\u5F84 ${r.ignored}`, `- \u64CD\u4F5C\u8005\u9A8C\u8BC1\uFF1A${r.operatorVerified ? "\u662F" : "\u5426"}\uFF08${r.operatorSource ?? "none"}\uFF09`);
  }
  if (snapshot.lastOperator) {
    lines.push("", `\u4E0A\u6B21\u8BC6\u522B\u7528\u6237\uFF08\u4EC5\u4F9B\u5C55\u793A\uFF09\uFF1A${snapshot.lastOperator.name ?? "\u672A\u77E5"}`);
  }
  lines.push("", "\u672C\u6587\u4EF6\u5DF2\u53BB\u9664\u4EE4\u724C\u3001Authorization\u3001JWT\u3001\u90AE\u7BB1\u548C\u7AD9\u70B9 URL\u3002\u4E0D\u8981\u518D\u628A data.json \u6216\u5BC6\u94A5\u5907\u4EFD\u7C98\u8D34\u8FDB\u6765\u3002");
  return lines.filter((line, index, all) => line !== "" || all[index - 1] !== "").join("\n") + "\n";
}
function redactValue(value) {
  if (typeof value === "string") return redactString(value);
  if (Array.isArray(value)) return value.map(redactValue);
  if (!value || typeof value !== "object") return value;
  const output = {};
  for (const [key, entry] of Object.entries(value)) {
    if (SECRET_KEY2.test(key)) {
      output[key] = entry ? "<redacted>" : entry;
      continue;
    }
    if (/^email$/i.test(key) && typeof entry === "string") {
      output[key] = "<redacted>";
      continue;
    }
    output[key] = redactValue(entry);
  }
  return output;
}
function redactString(value) {
  return value.replace(JWT_LIKE, "<redacted-jwt>").replace(EMAIL_LIKE, "<redacted-email>");
}

// src/sync/baseline.ts
var MemoryBaselineStore = class {
  constructor(options2) {
    this.snapshots = /* @__PURE__ */ new Map();
    this.retainPerPage = Math.max(1, options2?.retainPerPage ?? 5);
  }
  get(id) {
    return this.snapshots.get(id);
  }
  listForPage(siteId, pageKey, locale, documentId, versionCode) {
    return [...this.snapshots.values()].filter((item) => sameBaselineIdentity(item, siteId, pageKey, locale, documentId, versionCode)).sort((a, b) => b.createdAt - a.createdAt).map(metaOnly);
  }
  /**
   * Persist a successful sync baseline. Never call on failed/partial syncs.
   */
  putSuccess(input) {
    const id = `${input.siteId}::${input.documentId}::${input.versionCode ?? ""}::${input.pageKey}::${input.locale}::${input.contentHash}::${input.at ?? Date.now()}`;
    const snapshot = {
      id,
      siteId: input.siteId,
      documentId: input.documentId,
      pageKey: input.pageKey,
      locale: input.locale,
      versionCode: input.versionCode,
      contentHash: input.contentHash,
      createdAt: input.at ?? Date.now(),
      content: input.content,
      frozen: false
    };
    this.snapshots.set(id, snapshot);
    this.prune(input.siteId, input.pageKey, input.locale, input.documentId, input.versionCode);
    return snapshot;
  }
  /** Freeze the active base while a conflict is open. */
  freeze(id) {
    const item = this.snapshots.get(id);
    if (item) item.frozen = true;
  }
  unfreeze(id) {
    const item = this.snapshots.get(id);
    if (item) item.frozen = false;
  }
  serialize() {
    const out = {};
    for (const [id, snap] of this.snapshots) out[id] = snap;
    return out;
  }
  load(raw) {
    this.snapshots.clear();
    if (!raw) return;
    for (const [id, snap] of Object.entries(raw)) {
      if (snap && typeof snap.content === "string" && typeof snap.contentHash === "string") {
        this.snapshots.set(id, snap);
      }
    }
  }
  prune(siteId, pageKey, locale, documentId, versionCode) {
    const items = [...this.snapshots.values()].filter((item) => sameBaselineIdentity(item, siteId, pageKey, locale, documentId, versionCode)).sort((a, b) => b.createdAt - a.createdAt);
    let kept = 0;
    for (const item of items) {
      if (item.frozen) continue;
      kept += 1;
      if (kept > this.retainPerPage) this.snapshots.delete(item.id);
    }
  }
};
function sameBaselineIdentity(item, siteId, pageKey, locale, documentId, versionCode) {
  if (item.siteId !== siteId || item.pageKey !== pageKey || item.locale !== locale) return false;
  if (documentId != null && documentId !== "" && item.documentId !== documentId) return false;
  if (versionCode != null && versionCode !== "" && (item.versionCode ?? "") !== versionCode) return false;
  return true;
}
function metaOnly(snap) {
  const { content: _content, ...meta } = snap;
  return meta;
}

// src/sync/base-snapshot.ts
function syncBaseSnapshotKey(snapshot) {
  return `${snapshot.siteId}::${snapshot.documentId}::${snapshot.versionCode ?? ""}::${snapshot.pageKey}::${snapshot.locale}`;
}

// src/storage/base-snapshot-store.ts
var MemoryBaseSnapshotStore = class {
  constructor(legacy) {
    this.rich = /* @__PURE__ */ new Map();
    this.legacy = legacy ?? new MemoryBaselineStore();
  }
  serialize() {
    return Object.fromEntries(this.rich.entries());
  }
  load(raw) {
    this.rich.clear();
    if (!raw) return;
    for (const [id, snapshot] of Object.entries(raw)) {
      if (snapshot && typeof snapshot.siteId === "string" && typeof snapshot.documentId === "string" && typeof snapshot.pageKey === "string" && typeof snapshot.locale === "string" && typeof snapshot.contentHash === "string" && typeof snapshot.normalizedContent === "string" && typeof snapshot.capturedAt === "number") this.rich.set(id, { ...snapshot, id });
    }
  }
  get(id) {
    return this.rich.get(id) ?? fromLegacy(this.legacy.get(id));
  }
  getLatest(input) {
    const richMatches = [...this.rich.values()].filter(
      (item) => item.siteId === input.siteId && item.documentId === input.documentId && item.pageKey === input.pageKey && item.locale === input.locale && (input.versionCode == null || input.versionCode === "" || (item.versionCode ?? "") === input.versionCode)
    ).sort((a, b) => b.capturedAt - a.capturedAt);
    if (richMatches[0]) return richMatches[0];
    const legacy = this.legacy.listForPage(
      input.siteId,
      input.pageKey,
      input.locale,
      input.documentId,
      input.versionCode
    )[0];
    return legacy ? fromLegacy(this.legacy.get(legacy.id)) : void 0;
  }
  tryGetLatest(input) {
    try {
      return { ok: true, snapshot: this.getLatest(input) };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  }
  commitSuccess(snapshot) {
    const capturedAt = snapshot.capturedAt || Date.now();
    const legacy = this.legacy.putSuccess({
      siteId: snapshot.siteId,
      documentId: snapshot.documentId,
      pageKey: snapshot.pageKey,
      locale: snapshot.locale,
      versionCode: snapshot.versionCode,
      contentHash: snapshot.contentHash,
      content: snapshot.normalizedContent,
      at: capturedAt
    });
    const full = {
      ...snapshot,
      id: snapshot.id || legacy.id,
      capturedAt
    };
    this.rich.set(full.id, full);
    return full;
  }
  /** Test helper: expose whether a key exists without committing. */
  hasRich(snapshot) {
    const key = syncBaseSnapshotKey(snapshot);
    return [...this.rich.values()].some((item) => syncBaseSnapshotKey(item) === key);
  }
};
function fromLegacy(snap) {
  if (!snap) return void 0;
  return {
    id: snap.id,
    siteId: snap.siteId,
    documentId: snap.documentId,
    pageKey: snap.pageKey,
    locale: snap.locale,
    versionCode: snap.versionCode,
    contentHash: snap.contentHash,
    normalizedContent: snap.content,
    pluginProperties: {},
    obsidianProperties: {},
    wikiPageFields: {
      title: "",
      path: "",
      locale: snap.locale
    },
    capturedAt: snap.createdAt,
    propertyBaselineKnown: false
  };
}

// src/main.ts
init_migration_commands();
var WikiSyncPlugin = class extends import_obsidian25.Plugin {
  constructor() {
    super(...arguments);
    this.settings = { ...DEFAULT_SETTINGS };
    this.records = {};
    this.assets = {};
    this.lastReport = null;
    this.lastMappingPreview = null;
    this.lastConversionPreview = null;
    this.lastSyncPlan = null;
    this.pullRecords = {};
    this.documentSyncStates = {};
    this.baselineStore = new MemoryBaselineStore();
    this.v2BaseStore = new MemoryBaseSnapshotStore();
    this.deletionRecords = {};
    this.deletionTombstones = {};
    this.lastPullPlan = null;
    this.lastPullReport = null;
    this.lastPullContents = null;
    this.pulling = false;
    this.documentManifests = [];
    this.lastVersionOutcome = null;
    this.reviewBatches = [];
    this.lastOperator = null;
    this.syncing = false;
    this.tokenWrite = Promise.resolve();
    /** True once the in-memory token is backed by SecretStorage, so saveData() can omit it. */
    this.tokenIsSecret = false;
  }
  async onload() {
    await this.loadStoredData();
    try {
      this.addSettingTab(new WikiSyncSettingTab(this.app, this));
      this.addCommand({
        id: "wiki-sync-frontmatter-migration",
        name: "Frontmatter \u8FC1\u79FB\u9884\u89C8\u4E0E\u786E\u8BA4",
        callback: () => void openFrontmatterMigration(this)
      });
      this.addCommand({
        id: "wiki-sync-rollback-mapping-config",
        name: "\u56DE\u6EDA\u6620\u5C04\u914D\u7F6E\u8FC1\u79FB\u5FEB\u7167",
        callback: () => void rollbackMappingConfig(this)
      });
    } catch (error) {
      console.error("Wiki Sync failed to register settings", error);
      new import_obsidian25.Notice(`Wiki Sync \u8BBE\u7F6E\u9875\u6CE8\u518C\u5931\u8D25\uFF1A${error instanceof Error ? error.message : String(error)}`, 0);
    }
    this.registerView(SYNC_VIEW_TYPE, (leaf) => new SyncView(leaf, this));
    this.registerView(VERSION_VIEW_TYPE, (leaf) => new VersionView(leaf, this));
    this.registerView(PULL_VIEW_TYPE, (leaf) => new PullView(leaf, this));
    this.registerView(DOCUMENT_CENTER_VIEW_TYPE, (leaf) => new DocumentCenterView(leaf, this));
    this.registerLocalDocumentCenterEvents();
    this.addRibbonIcon("upload", "\u63A8\u9001\u5230 Wiki.js", () => {
      void this.activateView();
    });
    this.addRibbonIcon("download", "\u4ECE Wiki.js \u62C9\u53D6", () => {
      void this.activatePullView();
    });
    this.addRibbonIcon("layout-dashboard", "\u6587\u6863\u7BA1\u7406\u4E2D\u5FC3", () => {
      void this.activateDocumentCenterView();
    });
    this.addRibbonIcon("layers", "\u7248\u672C\u7BA1\u7406", () => {
      void this.activateVersionView();
    });
    this.addCommand({
      id: "open-sync-view",
      name: "\u6253\u5F00 Wiki.js \u540C\u6B65\u9762\u677F",
      callback: () => {
        void this.activateView();
      }
    });
    this.addCommand({
      id: "preview-mapping",
      name: "\u9884\u89C8 Wiki \u76EE\u5F55\u6620\u5C04",
      callback: () => {
        void this.previewMappings();
      }
    });
    this.addCommand({
      id: "preview-conversion",
      name: "\u9884\u89C8 Markdown \u8F6C\u6362",
      callback: () => {
        void this.previewConversion();
      }
    });
    this.addCommand({
      id: "open-version-view",
      name: "\u6253\u5F00\u7248\u672C\u7BA1\u7406",
      callback: () => {
        void this.activateVersionView();
      }
    });
    this.addCommand({
      id: "sync-all",
      name: "\u540C\u6B65\u5168\u90E8\u5E26 wikiPath \u7684\u7B14\u8BB0",
      callback: () => {
        void this.syncAll();
      }
    });
    this.addCommand({
      id: "sync-active",
      name: "\u540C\u6B65\u5F53\u524D\u7B14\u8BB0\u5230 Wiki.js",
      callback: () => {
        void this.syncActive();
      }
    });
    this.addCommand({
      id: "claim-active",
      name: "\u8BA4\u9886\u5F53\u524D\u7B14\u8BB0\u7684\u8FDC\u7AEF\u9875\u9762",
      callback: () => {
        void this.claimActiveNote();
      }
    });
    this.addCommand({
      id: "open-pull-view",
      name: "\u6253\u5F00\u4ECE Wiki.js \u62C9\u53D6\u9762\u677F",
      callback: () => {
        void this.activatePullView();
      }
    });
    this.addCommand({
      id: "open-merge-conflict",
      name: "\u89E3\u51B3\u5F53\u524D\u7B14\u8BB0\u7684\u4E09\u65B9\u5408\u5E76\u51B2\u7A81",
      callback: () => {
        const file = this.app.workspace.getActiveFile();
        if (!file) {
          new import_obsidian25.Notice("\u5F53\u524D\u6CA1\u6709\u6253\u5F00\u7684\u7B14\u8BB0");
          return;
        }
        void openMergeForPath(this, file.path);
      }
    });
    this.addCommand({
      id: "open-drop-deletion-preview",
      name: "\u9884\u89C8\u5E76\u786E\u8BA4 drop \u8FDC\u7AEF\u5220\u9664",
      callback: () => {
        void openDeletionPreviewForActiveFile(this);
      }
    });
    this.addCommand({
      id: "open-document-center",
      name: "\u6253\u5F00\u6587\u6863\u7BA1\u7406\u4E2D\u5FC3",
      callback: () => {
        void this.activateDocumentCenterView();
      }
    });
    this.addCommand({
      id: "record-project-change",
      name: "\u8BB0\u5F55\u9879\u76EE\u529F\u80FD/\u7F3A\u9677\u53D8\u66F4",
      callback: () => {
        openRecordChangeModal(this);
      }
    });
    this.addCommand({
      id: "compile-release-notes",
      name: "\u6574\u7406\u7248\u672C\u53D8\u66F4",
      callback: () => {
        openCompileReleaseNotesModal(this);
      }
    });
    this.addCommand({
      id: "export-diagnostics",
      name: "\u5BFC\u51FA\u8131\u654F\u8BCA\u65AD\u4FE1\u606F",
      callback: () => {
        void this.exportDiagnostics();
      }
    });
  }
  async loadStoredData() {
    const migrated = migrateStoredData(await this.loadData());
    this.records = migrated.data.records;
    this.assets = migrated.data.assets;
    this.syncHistory = migrated.data.syncHistory;
    this.pullRecords = migrated.data.pullRecords ?? {};
    const rawUnified = migrated.data.documentSyncStates ?? migrateToDocumentSyncStates({ pageRecords: this.records, pullRecords: this.pullRecords });
    const keyMigration = migrateDocumentSyncKeyMap(rawUnified);
    this.documentSyncStates = keyMigration.states;
    if (keyMigration.conflicts.length > 0) {
      console.warn(
        "Wiki Sync: documentSyncStates key migration conflicts",
        keyMigration.conflicts.length,
        keyMigration.conflicts.slice(0, 5)
      );
    }
    this.baselineStore.load(migrated.data.baselineSnapshots);
    this.v2BaseStore = new MemoryBaseSnapshotStore(this.baselineStore);
    this.v2BaseStore.load(migrated.data.v2BaseSnapshots);
    this.deletionRecords = migrated.data.deletionRecords ?? {};
    this.deletionTombstones = migrated.data.deletionTombstones ?? {};
    const settings = { ...DEFAULT_SETTINGS, ...migrated.data.settings };
    let stripLegacy = false;
    try {
      const adopted = adoptLegacyToken(this.requireSecretStorage(), settings.apiToken);
      settings.apiToken = adopted.token;
      stripLegacy = adopted.stripLegacy;
      this.tokenIsSecret = true;
    } catch (error) {
      console.error("Wiki Sync could not access secret storage");
      new import_obsidian25.Notice(error instanceof Error ? error.message : "\u65E0\u6CD5\u8BFB\u53D6\u5BC6\u94A5\u5B58\u50A8");
      this.tokenIsSecret = false;
      this.settings = settings;
      return;
    }
    this.settings = settings;
    if (stripLegacy || migrated.changed || keyMigration.migrated > 0 || keyMigration.conflicts.length > 0 || this.bindExistingRecordsToSite()) await this.persist();
  }
  /** Save a token into SecretStorage and keep it out of data.json. */
  async setApiToken(value) {
    const token = value.trim();
    const previous = this.settings.apiToken;
    this.settings.apiToken = token;
    const write = this.tokenWrite.then(async () => {
      if (this.settings.apiToken !== token) return;
      try {
        storeToken(this.requireSecretStorage(), token);
        this.tokenIsSecret = true;
        await this.persist();
      } catch (error) {
        if (this.settings.apiToken === token) this.settings.apiToken = previous;
        throw error;
      }
    });
    this.tokenWrite = write.then(
      () => void 0,
      () => void 0
    );
    await write;
  }
  async persist() {
    const data = {
      schemaVersion: SCHEMA_VERSION,
      settings: settingsForSave(this.settings, this.tokenIsSecret),
      records: this.records,
      assets: this.assets
    };
    if (this.syncHistory) data.syncHistory = this.syncHistory;
    data.identityIndex = buildIdentityIndex(this.records);
    data.pullRecords = this.pullRecords;
    data.documentSyncStates = this.documentSyncStates;
    data.baselineSnapshots = this.baselineStore.serialize();
    data.v2BaseSnapshots = this.v2BaseStore.serialize();
    data.deletionRecords = this.deletionRecords;
    data.deletionTombstones = this.deletionTombstones;
    await this.saveData(data);
  }
  requireSecretStorage() {
    const storage = this.app.secretStorage;
    if (!storage || typeof storage.getSecret !== "function" || typeof storage.setSecret !== "function") {
      throw new Error("\u5F53\u524D Obsidian \u4E0D\u652F\u6301\u5BC6\u94A5\u5B58\u50A8\uFF0C\u8BF7\u5347\u7EA7\u5230 1.11.5 \u6216\u66F4\u9AD8\u7248\u672C");
    }
    return storage;
  }
  async testConnection() {
    this.assertConfigured();
    const client = new WikiJsClient(this.settings.baseUrl, this.settings.apiToken);
    let user = "Token \u5DF2\u63A5\u53D7";
    try {
      user = await client.whoami();
    } catch (error) {
      if (!(error instanceof WikiHttpError) || error.status !== 403) throw error;
    }
    const site = await client.getSite(this.settings.siteId.trim() || "current");
    this.settings.siteId = site.id;
    await this.persist();
    const primary = site.locales?.primary?.trim();
    const active = site.locales?.active?.filter((code) => code.trim()).join("\u3001");
    const localeText = primary ? ` \xB7 \u4E3B\u8BED\u8A00 ${primary}${active && active !== primary ? `\uFF08\u5DF2\u542F\u7528 ${active}\uFF09` : ""}` : "";
    return `\u5DF2\u8FDE\u63A5 ${user} \xB7 \u7AD9\u70B9 ${site.title || site.hostname || site.id}${localeText}`;
  }
  bindExistingRecordsToSite() {
    const siteId = this.settings.siteId.trim();
    if (!siteId) return false;
    let changed = false;
    for (const record of Object.values(this.records)) {
      if (!record.siteId) {
        record.siteId = siteId;
        changed = true;
      }
    }
    for (const asset of Object.values(this.assets)) {
      if (!asset.siteId) {
        asset.siteId = siteId;
        changed = true;
      }
    }
    return changed;
  }
  async syncAll() {
    return await syncAll(this);
  }
  async syncActive() {
    return await syncActive(this);
  }
  /** Compute a local Markdown conversion preview without uploading or contacting Wiki.js. */
  async previewConversion() {
    return await previewConversion(this);
  }
  /** Compute a local mapping preview without contacting Wiki.js. */
  async previewMappings() {
    return await previewMappings(this);
  }
  async buildMappingPreview() {
    return await buildMappingPreview2(this);
  }
  async activateView() {
    const existing = this.app.workspace.getLeavesOfType(SYNC_VIEW_TYPE);
    if (existing.length > 0) {
      await this.app.workspace.revealLeaf(existing[0]);
      this.refreshView();
      return;
    }
    const leaf = this.app.workspace.getRightLeaf(false);
    if (!leaf) {
      new import_obsidian25.Notice("\u65E0\u6CD5\u6253\u5F00\u540C\u6B65\u9762\u677F");
      return;
    }
    await leaf.setViewState({ type: SYNC_VIEW_TYPE, active: true });
    await this.app.workspace.revealLeaf(leaf);
  }
  refreshView() {
    this.refreshDocumentCenterView();
    for (const leaf of this.app.workspace.getLeavesOfType(SYNC_VIEW_TYPE)) {
      const view = leaf.view;
      if (view instanceof SyncView) view.render();
    }
    this.refreshVersionView();
  }
  refreshVersionView() {
    for (const leaf of this.app.workspace.getLeavesOfType(VERSION_VIEW_TYPE)) {
      const view = leaf.view;
      if (view instanceof VersionView) view.render();
    }
  }
  async refreshDocuments() {
    return await refreshDocuments(this);
  }
  async activateVersionView() {
    await this.refreshDocuments();
    const existing = this.app.workspace.getLeavesOfType(VERSION_VIEW_TYPE);
    if (existing.length > 0) {
      await this.app.workspace.revealLeaf(existing[0]);
      this.refreshVersionView();
      return;
    }
    const leaf = this.app.workspace.getRightLeaf(false);
    if (!leaf) {
      new import_obsidian25.Notice("\u65E0\u6CD5\u6253\u5F00\u7248\u672C\u7BA1\u7406");
      return;
    }
    await leaf.setViewState({ type: VERSION_VIEW_TYPE, active: true });
    await this.app.workspace.revealLeaf(leaf);
  }
  async activatePullView() {
    const existing = this.app.workspace.getLeavesOfType(PULL_VIEW_TYPE);
    if (existing.length > 0) {
      await this.app.workspace.revealLeaf(existing[0]);
      for (const leaf2 of existing) {
        const view = leaf2.view;
        if (view instanceof PullView) view.render();
      }
      return;
    }
    const leaf = this.app.workspace.getRightLeaf(false);
    if (!leaf) {
      new import_obsidian25.Notice("\u65E0\u6CD5\u6253\u5F00\u62C9\u53D6\u9762\u677F");
      return;
    }
    await leaf.setViewState({ type: PULL_VIEW_TYPE, active: true });
    await this.app.workspace.revealLeaf(leaf);
  }
  async activateDocumentCenterView() {
    const existing = this.app.workspace.getLeavesOfType(DOCUMENT_CENTER_VIEW_TYPE);
    const leaf = existing[0] ?? this.app.workspace.getRightLeaf(false) ?? this.app.workspace.getLeaf(true);
    await leaf.setViewState({ type: DOCUMENT_CENTER_VIEW_TYPE, active: true });
    this.app.workspace.revealLeaf(leaf);
    this.refreshDocumentCenterView();
  }
  refreshDocumentCenterView() {
    for (const leaf of this.app.workspace.getLeavesOfType(DOCUMENT_CENTER_VIEW_TYPE)) {
      const view = leaf.view;
      if (view instanceof DocumentCenterView) void view.refreshLocalIndex();
    }
  }
  registerLocalDocumentCenterEvents() {
    let timer;
    const pendingChanged = /* @__PURE__ */ new Set();
    const pendingRemoved = /* @__PURE__ */ new Set();
    const flush = () => {
      const changed = [...pendingChanged];
      const removed = [...pendingRemoved];
      pendingChanged.clear();
      pendingRemoved.clear();
      this.refreshDocumentCenterViewPartial(changed, removed);
    };
    const schedule = (changed = [], removed = []) => {
      for (const path of changed) pendingChanged.add(path);
      for (const path of removed) pendingRemoved.add(path);
      if (timer !== void 0) window.clearTimeout(timer);
      timer = window.setTimeout(flush, 300);
    };
    this.registerEvent(this.app.vault.on("create", (file) => schedule([file.path])));
    this.registerEvent(this.app.vault.on("modify", (file) => schedule([file.path])));
    this.registerEvent(this.app.vault.on("delete", (file) => schedule([], [file.path])));
    this.registerEvent(this.app.vault.on("rename", (file, oldPath) => schedule([file.path], [oldPath])));
    this.registerEvent(this.app.metadataCache.on("changed", (file) => schedule([file.path])));
  }
  refreshDocumentCenterViewPartial(changedPaths, removedPaths = []) {
    for (const leaf of this.app.workspace.getLeavesOfType(DOCUMENT_CENTER_VIEW_TYPE)) {
      const view = leaf.view;
      if (view instanceof DocumentCenterView) {
        void view.refreshLocalIndexPartial(changedPaths, removedPaths);
      }
    }
  }
  async createDocumentCollection(input) {
    return await createDocumentCollection(this, input);
  }
  async createDocumentVersion(documentId, input) {
    return await createDocumentVersion2(this, documentId, input);
  }
  async copyDocumentVersion(documentId, sourceVersion, targetVersion) {
    return await copyDocumentVersion(this, documentId, sourceVersion, targetVersion);
  }
  async changeVersionStatus(documentId, versionId, status) {
    return await changeVersionStatus(this, documentId, versionId, status);
  }
  async publishDocumentVersion(documentId, versionId, options2) {
    return await publishDocumentVersion(this, documentId, versionId, options2);
  }
  async refreshReviews() {
    return await refreshReviews(this);
  }
  async claimActiveNote() {
    return await claimActiveNote(this);
  }
  async submitVersionReview(documentId, versionId) {
    return await submitVersionReview(this, documentId, versionId);
  }
  async decideVersionReview(batchId, decision, comment) {
    return await decideVersionReview(this, batchId, decision, comment);
  }
  async removeMissingDocumentPages(documentId, versionId) {
    return await removeMissingDocumentPages(this, documentId, versionId);
  }
  assertConfigured() {
    if (!this.settings.baseUrl.trim()) throw new Error("\u8BF7\u5148\u586B\u5199 Wiki.js \u5730\u5740");
    if (!this.settings.apiToken.trim()) throw new Error("\u8BF7\u5148\u586B\u5199\u4E2A\u4EBA\u8BBF\u95EE\u4EE4\u724C");
    if (isSystemApiKey(this.settings.apiToken)) {
      throw new Error(explainWikiError("use a personal access token"));
    }
    let url;
    try {
      url = new URL(this.settings.baseUrl);
    } catch {
      throw new Error("Wiki.js \u5730\u5740\u4E0D\u662F\u6709\u6548\u7684 URL");
    }
    if (url.protocol !== "https:" && url.protocol !== "http:") {
      throw new Error("Wiki.js \u5730\u5740\u9700\u8981\u4EE5 http:// \u6216 https:// \u5F00\u5934");
    }
  }
  async exportDiagnostics() {
    const mapping = await mappingConfigForSync(this);
    const snapshot = buildDiagnosticExport({
      generatedAt: Date.now(),
      pluginVersion: this.manifest.version,
      minAppVersion: this.manifest.minAppVersion ?? "1.11.5",
      appVersion: typeof this.app.appVersion === "string" ? this.app.appVersion : void 0,
      settings: {
        baseUrl: this.settings.baseUrl,
        apiToken: this.settings.apiToken,
        siteId: this.settings.siteId,
        locale: this.settings.locale,
        publishState: this.settings.publishState,
        assetFolder: this.settings.assetFolder,
        queueServerRender: this.settings.queueServerRender,
        requireReviewBeforeVersionPublish: this.settings.requireReviewBeforeVersionPublish
      },
      recordCount: Object.keys(this.records).length,
      assetCount: Object.keys(this.assets).length,
      historyCount: this.syncHistory?.length ?? 0,
      lastReport: this.lastReport ? {
        created: this.lastReport.created,
        updated: this.lastReport.updated,
        skipped: this.lastReport.skipped,
        failed: this.lastReport.failed,
        conflicts: this.lastReport.conflicts,
        remoteChanged: this.lastReport.remoteChanged,
        adopted: this.lastReport.adopted,
        ignored: this.lastReport.ignored,
        operatorVerified: this.lastReport.operatorVerified,
        operatorSource: this.lastReport.operatorSource
      } : null,
      lastOperator: this.lastOperator,
      mapping: { hasConfig: Boolean(mapping.config), error: mapping.error },
      documents: this.documentManifests.map((loaded) => ({
        documentId: loaded.manifest.documentId,
        versions: loaded.manifest.versions.length,
        defaultVersion: loaded.manifest.defaultVersion
      })),
      reviewBatchCount: this.reviewBatches.length
    });
    const markdown = renderDiagnosticMarkdown(snapshot);
    const folder = ".wiki-sync";
    const path = `${folder}/diagnostics-export.md`;
    if (!await this.app.vault.adapter.exists(folder)) {
      await this.app.vault.adapter.mkdir(folder);
    }
    await this.app.vault.adapter.write(path, markdown);
    new import_obsidian25.Notice(`\u5DF2\u5199\u5165\u8131\u654F\u8BCA\u65AD\uFF1A${path}`);
    return path;
  }
};
