import 'server-only';
import { JWT, OAuth2Client } from 'google-auth-library';
import { env } from './env';

let sheetsClient: JWT | undefined;
let driveClient: OAuth2Client | undefined;

export async function sheetsAccessToken(): Promise<string> {
  const { serviceAccount } = env();
  sheetsClient ??= new JWT({
    email: serviceAccount.client_email,
    key: serviceAccount.private_key,
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });
  const { token } = await sheetsClient.getAccessToken();
  if (!token) throw new Error('Could not get a Google Sheets access token');
  return token;
}

/** Drive is accessed as the owner's Google account (OAuth refresh token), where the media files live. */
export async function driveAccessToken(): Promise<string> {
  const { driveOAuth } = env();
  if (!driveClient) {
    driveClient = new OAuth2Client(driveOAuth.clientId, driveOAuth.clientSecret);
    driveClient.setCredentials({ refresh_token: driveOAuth.refreshToken });
  }
  const { token } = await driveClient.getAccessToken();
  if (!token) throw new Error('Could not get a Google Drive access token');
  return token;
}

export class HttpError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** fetch() with retries on 429/5xx and readable errors from Google-style JSON error bodies. */
export async function fetchWithRetry(url: string, init: RequestInit = {}, attempts = 3): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const res = await fetch(url, { ...init, cache: 'no-store' });
      if (res.ok || res.status === 206) return res;
      const body = await res.text();
      let message = body.slice(0, 300);
      try {
        const parsed = JSON.parse(body) as { error?: { message?: string } | string; error_message?: string };
        message = typeof parsed.error === 'string' ? parsed.error : (parsed.error?.message ?? parsed.error_message ?? message);
      } catch {
        // not JSON
      }
      const err = new HttpError(`${res.status}: ${message}`, res.status);
      if (res.status !== 429 && res.status < 500) throw err;
      lastError = err;
    } catch (err) {
      if (err instanceof HttpError && err.status !== 429 && err.status < 500) throw err;
      lastError = err;
    }
    if (attempt < attempts) await sleep(800 * 2 ** (attempt - 1));
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

export async function fetchJson<T>(url: string, init: RequestInit = {}): Promise<T> {
  const res = await fetchWithRetry(url, init);
  return (await res.json()) as T;
}
