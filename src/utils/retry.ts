export interface RetryOptions {
  /** Number of retries after the first attempt. */
  retries: number;
  baseDelayMs: number;
  maxDelayMs: number;
  /** Return false to fail immediately (non-retryable error). */
  shouldRetry?: (err: unknown, attempt: number) => boolean;
  onRetry?: (err: unknown, attempt: number, delayMs: number) => void;
  /** Injectable for tests. */
  sleep?: (ms: number) => Promise<void>;
  /** Injectable for tests (0..1). */
  random?: () => number;
}

export const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Exponential backoff with full jitter, capped at maxDelayMs. */
export function backoffDelay(attempt: number, baseDelayMs: number, maxDelayMs: number, random: () => number): number {
  const exp = Math.min(maxDelayMs, baseDelayMs * 2 ** (attempt - 1));
  return Math.round(exp / 2 + (random() * exp) / 2);
}

export async function retry<T>(fn: (attempt: number) => Promise<T>, opts: RetryOptions): Promise<T> {
  const doSleep = opts.sleep ?? sleep;
  const random = opts.random ?? Math.random;
  let attempt = 0;
  for (;;) {
    attempt++;
    try {
      return await fn(attempt);
    } catch (err) {
      const canRetry = attempt <= opts.retries && (opts.shouldRetry?.(err, attempt) ?? true);
      if (!canRetry) throw err;
      const delay = backoffDelay(attempt, opts.baseDelayMs, opts.maxDelayMs, random);
      opts.onRetry?.(err, attempt, delay);
      await doSleep(delay);
    }
  }
}

const RETRYABLE_NETWORK_CODES = new Set([
  'ECONNRESET',
  'ECONNREFUSED',
  'ETIMEDOUT',
  'EAI_AGAIN',
  'ENOTFOUND',
  'EPIPE',
  'UND_ERR_SOCKET',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_BODY_TIMEOUT',
]);

function readProp(obj: unknown, key: string): unknown {
  return typeof obj === 'object' && obj !== null && key in obj ? (obj as Record<string, unknown>)[key] : undefined;
}

/** HTTP status of a gaxios / fetch-style error, if any. */
export function httpStatusOf(err: unknown): number | undefined {
  const direct = readProp(err, 'status') ?? readProp(readProp(err, 'response'), 'status');
  const code = readProp(err, 'code');
  if (typeof direct === 'number') return direct;
  if (typeof code === 'number') return code;
  if (typeof code === 'string' && /^\d{3}$/.test(code)) return Number(code);
  return undefined;
}

/** Retry on network errors, timeouts, 408/429 and 5xx, and Google per-user rate limit 403s. */
export function isTransientError(err: unknown): boolean {
  const status = httpStatusOf(err);
  if (status !== undefined) {
    if (status === 408 || status === 429 || status >= 500) return true;
    if (status === 403) {
      const text = JSON.stringify(readProp(readProp(err, 'response'), 'data') ?? '') + String(readProp(err, 'message'));
      return /rateLimitExceeded|userRateLimitExceeded|quota/i.test(text);
    }
    return false;
  }
  const code = readProp(err, 'code') ?? readProp(readProp(err, 'cause'), 'code');
  if (typeof code === 'string' && RETRYABLE_NETWORK_CODES.has(code)) return true;
  const name = readProp(err, 'name');
  if (name === 'TimeoutError' || name === 'AbortError') return true;
  const message = String(readProp(err, 'message') ?? '');
  return /timeout|timed out|socket hang up|network|fetch failed/i.test(message);
}
