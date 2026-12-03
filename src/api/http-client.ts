export class WikiHttpError extends Error {
  readonly headers?: Record<string, string>;
  readonly retryAfterMs?: number;
  constructor(
    readonly status: number,
    message: string,
    headers?: Record<string, string>,
  ) {
    super(message);
    this.headers = headers;
    const parsed = parseRetryAfterMs(headers);
    if (parsed != null) this.retryAfterMs = parsed;
  }
}

export function parseRetryAfterMs(headers?: Record<string, string> | null): number | undefined {
  if (!headers) return undefined;
  let raw: string | undefined;
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === "retry-after" && value.trim()) {
      raw = value.trim();
      break;
    }
  }
  if (!raw) return undefined;
  if (/^\d+$/.test(raw)) return Math.max(0, Number(raw) * 1000);
  const date = Date.parse(raw);
  if (Number.isNaN(date)) return undefined;
  return Math.max(0, date - Date.now());
}

export interface WikiHttpRequest {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: string | ArrayBuffer;
  signal?: AbortSignal;
}

export interface WikiHttpRequestOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
}

export const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;
export const DEFAULT_UPLOAD_TIMEOUT_MS = 60_000;

export class WikiRequestTimeoutError extends Error {
  readonly code = "ETIMEDOUT";
  constructor(message = "请求超时") {
    super(message);
    this.name = "WikiRequestTimeoutError";
  }
}

export interface WikiHttpResponse {
  status: number;
  json: unknown;
  text: string;
  headers?: Record<string, string>;
}

export type WikiHttpTransport = (request: WikiHttpRequest) => Promise<WikiHttpResponse>;

export class WikiHttpClient {
  constructor(
    private readonly baseUrl: string,
    private readonly apiToken: string,
    private readonly transport: WikiHttpTransport,
    private readonly defaultTimeoutMs: number = DEFAULT_REQUEST_TIMEOUT_MS,
  ) {}

  async request<T>(
    method: string,
    path: string,
    body?: string | ArrayBuffer,
    headers?: Record<string, string>,
    options?: WikiHttpRequestOptions,
  ): Promise<T> {
    const base = this.baseUrl.replace(/\/+$/, "");
    const response = await this.send(method, `${base}${path}`, body, headers, options);
    if (response.status >= 400) {
      throw new WikiHttpError(response.status, explainWikiError(readError(response)), response.headers);
    }
    return (response.json ?? {}) as T;
  }

  private async send(
    method: string,
    url: string,
    body: string | ArrayBuffer | undefined,
    headers: Record<string, string> | undefined,
    options?: WikiHttpRequestOptions,
  ): Promise<WikiHttpResponse> {
    const timeoutMs = options?.timeoutMs ?? this.defaultTimeoutMs;
    const controller = new AbortController();
    const onParentAbort = () => controller.abort();
    options?.signal?.addEventListener("abort", onParentAbort);
    let timer: ReturnType<typeof setTimeout> | undefined;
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
          ...headers,
        },
        body,
        signal: controller.signal,
      };
      return await Promise.race([this.transport(request), whenAborted(controller.signal, () => timedOut)]);
    } catch (error) {
      if (timedOut) throw new WikiRequestTimeoutError();
      if (options?.signal?.aborted) {
        const cancelled = new Error("已取消请求");
        cancelled.name = "AbortError";
        throw cancelled;
      }
      throw error;
    } finally {
      if (timer) clearTimeout(timer);
      options?.signal?.removeEventListener("abort", onParentAbort);
    }
  }
}

export function isSystemApiKey(token: string): boolean {
  const claims = decodeJwtPayload(token);
  return Array.isArray(claims?.grp) && typeof claims.sub !== "string";
}

export function explainWikiError(message: string): string {
  if (/API keys act for groups/i.test(message) || /use a personal access token/i.test(message)) {
    return "当前 Token 是管理后台的 API Key，不能保存页面。请用账号自己的个人访问令牌：打开 Wiki.js，进入个人资料里的 Access Tokens，新建令牌并勾选 pages:write 和 assets:write，再粘贴到插件里。";
  }
  return message;
}

function decodeJwtPayload(token: string): Record<string, unknown> | null {
  const part = token.split(".")[1];
  if (!part) return null;
  try {
    const base64 = part.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), "=");
    const json = atob(padded);
    const data = JSON.parse(json) as unknown;
    return typeof data === "object" && data !== null ? (data as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function readError(response: WikiHttpResponse): string {
  const json = response.json as { message?: unknown; error?: unknown } | null;
  if (typeof json?.message === "string" && json.message.trim()) return json.message.trim();
  if (typeof json?.error === "string" && json.error.trim()) return json.error.trim();
  const text = response.text?.trim();
  if (text) return text.slice(0, 500);
  return `HTTP ${response.status}`;
}

function whenAborted(signal: AbortSignal, wasTimeout: () => boolean): Promise<never> {
  return new Promise((_, reject) => {
    const fail = () => {
      reject(wasTimeout() ? new WikiRequestTimeoutError() : Object.assign(new Error("已取消请求"), { name: "AbortError" }));
    };
    if (signal.aborted) {
      fail();
      return;
    }
    signal.addEventListener("abort", fail, { once: true });
  });
}
