import { describe, expect, it } from 'vitest';
import { buildConfig, parsePageList, readJsonSecret } from '../src/config/env.js';
import { backoffDelay, isTransientError, retry } from '../src/utils/retry.js';
import { redactUrl } from '../src/utils/logger.js';

const SA = JSON.stringify({ type: 'service_account', client_email: 'bot@proj.iam.gserviceaccount.com', private_key: 'KEY' });
const base = { GOOGLE_SERVICE_ACCOUNT_JSON: SA, GOOGLE_SPREADSHEET_ID: '1AbCdEfGhIjKlMnOp' };

describe('config', () => {
  it('applies defaults', () => {
    const c = buildConfig(base);
    expect(c.crawler).toMatchObject({ maxPosts: 100, stopAfterExisting: 10, pageConcurrency: 1, headless: true });
    expect(c.google.drive.enabled).toBe(false);
    expect(c.threads.authState).toBeUndefined();
  });

  it('accepts base64 secrets and page lists in both formats', () => {
    const c = buildConfig({
      ...base,
      GOOGLE_SERVICE_ACCOUNT_JSON: Buffer.from(SA).toString('base64'),
      THREADS_PAGES: '["https://www.threads.net/@a", "@b"]',
      CRAWLER_MAX_POSTS: '25',
      CRAWLER_HEADLESS: 'false',
    });
    expect(c.google.serviceAccount.client_email).toBe('bot@proj.iam.gserviceaccount.com');
    expect(c.threads.seedPages).toEqual(['https://www.threads.net/@a', '@b']);
    expect(c.crawler.maxPosts).toBe(25);
    expect(c.crawler.headless).toBe(false);
    expect(parsePageList('a, b\nc')).toEqual(['a', 'b', 'c']);
  });

  it('validates Drive settings', () => {
    expect(() => buildConfig({ ...base, ENABLE_GOOGLE_DRIVE: 'true' })).toThrow(/GOOGLE_DRIVE_FOLDER_ID/);
    expect(() => buildConfig({ ...base, ENABLE_GOOGLE_DRIVE: 'true', GOOGLE_DRIVE_FOLDER_ID: 'f', GOOGLE_DRIVE_AUTH_MODE: 'oauth' })).toThrow(
      /GOOGLE_OAUTH_CLIENT_ID/,
    );
    const c = buildConfig({ ...base, ENABLE_GOOGLE_DRIVE: 'true', GOOGLE_DRIVE_FOLDER_ID: 'f' });
    expect(c.google.drive).toMatchObject({ enabled: true, parentFolderId: 'f', authMode: 'service_account' });
    const o = buildConfig({
      ...base,
      ENABLE_GOOGLE_DRIVE: 'true',
      GOOGLE_DRIVE_AUTH_MODE: 'oauth',
      GOOGLE_OAUTH_CLIENT_ID: 'id',
      GOOGLE_OAUTH_CLIENT_SECRET: 'secret',
      GOOGLE_OAUTH_REFRESH_TOKEN: 'token',
    });
    expect(o.google.drive).toMatchObject({ enabled: true, parentFolderId: 'root', authMode: 'oauth' });
  });

  it('rejects invalid values with readable errors', () => {
    expect(() => buildConfig({})).toThrow(/GOOGLE_SERVICE_ACCOUNT_JSON/);
    expect(() => buildConfig({ ...base, CRAWLER_MAX_POSTS: 'abc' })).toThrow(/CRAWLER_MAX_POSTS/);
    expect(() => buildConfig({ ...base, GOOGLE_SERVICE_ACCOUNT_JSON: '{"type":"user"}' })).toThrow(/service account/);
    expect(() => buildConfig({ ...base, THREADS_AUTH_STATE: '{"origins":[]}' })).toThrow(/storageState/);
    expect(() => readJsonSecret('definitely not json', 'X')).toThrow(/X must be JSON/);
  });
});

describe('retry', () => {
  const noSleep = async () => undefined;

  it('retries transient failures with backoff then succeeds', async () => {
    const delays: number[] = [];
    let calls = 0;
    const v = await retry(
      async () => {
        calls++;
        if (calls < 3) throw Object.assign(new Error('rate'), { status: 429 });
        return 'ok';
      },
      { retries: 5, baseDelayMs: 100, maxDelayMs: 1000, sleep: noSleep, random: () => 1, shouldRetry: isTransientError, onRetry: (_e, _a, d) => delays.push(d) },
    );
    expect(v).toBe('ok');
    expect(delays).toEqual([100, 200]);
  });

  it('stops after the retry limit and on non-retryable errors', async () => {
    let calls = 0;
    await expect(
      retry(async () => {
        calls++;
        throw Object.assign(new Error('boom'), { status: 503 });
      }, { retries: 2, baseDelayMs: 1, maxDelayMs: 1, sleep: noSleep, shouldRetry: isTransientError }),
    ).rejects.toThrow('boom');
    expect(calls).toBe(3);

    calls = 0;
    await expect(
      retry(async () => {
        calls++;
        throw Object.assign(new Error('not found'), { status: 404 });
      }, { retries: 5, baseDelayMs: 1, maxDelayMs: 1, sleep: noSleep, shouldRetry: isTransientError }),
    ).rejects.toThrow();
    expect(calls).toBe(1);
  });

  it('caps the backoff', () => {
    expect(backoffDelay(10, 1000, 5000, () => 1)).toBe(5000);
    expect(backoffDelay(1, 1000, 5000, () => 0)).toBe(500);
  });

  it('classifies errors', () => {
    expect(isTransientError(Object.assign(new Error('x'), { code: 'ECONNRESET' }))).toBe(true);
    expect(isTransientError({ response: { status: 403, data: { error: { errors: [{ reason: 'userRateLimitExceeded' }] } } } })).toBe(true);
    expect(isTransientError({ response: { status: 403, data: { error: 'forbidden' } } })).toBe(false);
    expect(isTransientError(Object.assign(new Error('Timeout 30000ms exceeded'), { name: 'TimeoutError' }))).toBe(true);
    expect(isTransientError(new Error('invalid_grant'))).toBe(false);
  });
});

describe('logging', () => {
  it('strips signed query strings from CDN URLs', () => {
    expect(redactUrl('https://cdn.test/a.jpg?oh=SECRET&oe=1')).toBe('https://cdn.test/a.jpg?…');
  });
});
