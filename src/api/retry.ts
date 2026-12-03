import { WikiHttpError, WikiRequestTimeoutError } from "./http-client";

export { WikiRequestTimeoutError } from "./http-client";

export const DEFAULT_RETRY_ATTEMPTS = 3;
export const DEFAULT_RETRY_BASE_DELAY_MS = 200;
export const DEFAULT_RETRY_MAX_DELAY_MS = 2000;

const TRANSIENT_CODES = new Set([
  "ECONNRESET",
  "ECONNREFUSED",
  "ETIMEDOUT",
  "ENOTFOUND",
  "EAI_AGAIN",
  "ECONNABORTED",
  "ENETUNREACH",
  "EHOSTUNREACH",
  "EPIPE",
]);

export interface RetryOptions {
  attempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
  signal?: AbortSignal;
}

export function isAbortError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const name = (error as { name?: string }).name;
  const message = error instanceof Error ? error.message : String(error);
  return name === "AbortError" || /aborted|cancelled|canceled|The operation was aborted/i.test(message);
}

export function isTimeoutError(error: unknown): boolean {
  if (error instanceof WikiRequestTimeoutError) return true;
  if (!error || typeof error !== "object") return false;
  const code = (error as { code?: string }).code;
  const name = (error as { name?: string }).name;
  return code === "ETIMEDOUT" || name === "TimeoutError" || name === "WikiRequestTimeoutError";
}

/**
 * Retry only clearly transient failures.
 * HTTP 429 and 5xx retry. Network reset/timeout codes retry.
 * Errors without a status are no longer retried by default.
 * A user-initiated abort is never retried; a timeout may be retried.
 */
export function isTransientError(error: unknown): boolean {
  if (isAbortError(error) && !isTimeoutError(error)) return false;
  const status = statusOf(error);
  if (typeof status === "number") {
    return status === 429 || status >= 500;
  }
  const code = codeOf(error);
  if (code && TRANSIENT_CODES.has(code.toUpperCase())) return true;
  if (isTimeoutError(error)) return true;
  const message = error instanceof Error ? error.message : String(error);
  return (
    /socket hang up|network error|fetch failed|temporarily unavailable|ECONNRESET|ETIMEDOUT/i.test(message) &&
    !/abort/i.test(message)
  );
}

export async function retryOnTransientError<T>(run: () => Promise<T>, options: RetryOptions = {}): Promise<T> {
  const attempts = Math.max(1, options.attempts ?? DEFAULT_RETRY_ATTEMPTS);
  const sleep = options.sleep ?? defaultSleep;
  const signal = options.signal;
  let last: unknown;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    if (signal?.aborted) throw abortAsError(signal);
    try {
      return await run();
    } catch (error) {
      last = error;
      if (!isTransientError(error) || attempt === attempts) throw error;
      if (signal?.aborted) throw abortAsError(signal);
      await sleep(retryDelayMs(attempt, options, error));
    }
  }
  throw last;
}

export function retryDelayMs(attempt: number, options: RetryOptions = {}, error?: unknown): number {
  const base = options.baseDelayMs ?? DEFAULT_RETRY_BASE_DELAY_MS;
  const max = options.maxDelayMs ?? DEFAULT_RETRY_MAX_DELAY_MS;
  const fallback = Math.min(max, base * 2 ** (attempt - 1));
  const fromHeader = error instanceof WikiHttpError ? error.retryAfterMs : undefined;
  if (fromHeader == null) return fallback;
  const cap = Math.max(max, 60_000);
  return Math.min(Math.max(0, fromHeader), cap);
}

function statusOf(error: unknown): number | undefined {
  if (error instanceof WikiHttpError) return error.status;
  if (error && typeof error === "object" && typeof (error as { status?: unknown }).status === "number") {
    return (error as { status: number }).status;
  }
  return undefined;
}

function codeOf(error: unknown): string | undefined {
  if (!error || typeof error !== "object") return undefined;
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" && code.trim() ? code.trim() : undefined;
}

function abortAsError(signal: AbortSignal): Error {
  if (signal.reason instanceof Error) return signal.reason;
  const error = new Error("已取消请求");
  error.name = "AbortError";
  return error;
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
