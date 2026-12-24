import 'server-only';
import type { ThreadsConnection } from '../types';
import { env } from './env';
import { fetchJson, fetchWithRetry } from './google';
import { getSettings, setSettings } from './sheets';

/** Official Threads API (Meta). */
const GRAPH = 'https://graph.threads.net';
const API = `${GRAPH}/v1.0`;
const AUTHORIZE_URL = 'https://threads.net/oauth/authorize';
export const THREADS_SCOPES = ['threads_basic', 'threads_content_publish'];
/**
 * Needed for profile views only. Asked for separately: Threads refuses the whole login when the Meta app
 * does not have this permission added, and publishing must keep working without it.
 */
const INSIGHTS_SCOPE = 'threads_manage_insights';

const KEY = {
  token: 'THREADS_ACCESS_TOKEN',
  userId: 'THREADS_USER_ID',
  username: 'THREADS_USERNAME',
  expiresAt: 'THREADS_TOKEN_EXPIRES_AT',
  issuedAt: 'THREADS_TOKEN_ISSUED_AT',
  insights: 'THREADS_INSIGHTS',
} as const;

function app(): { appId: string; appSecret: string } {
  const t = env().threads;
  if (!t) throw new Error('THREADS_APP_ID / THREADS_APP_SECRET chưa được cấu hình');
  return t;
}

export async function hasInsights(): Promise<boolean> {
  return (await getSettings())[KEY.insights] === '1';
}

export function authorizeUrl(redirectUri: string, state: string, insights: boolean): string {
  const params = new URLSearchParams({
    client_id: app().appId,
    redirect_uri: redirectUri,
    scope: [...THREADS_SCOPES, ...(insights ? [INSIGHTS_SCOPE] : [])].join(','),
    response_type: 'code',
    state,
  });
  return `${AUTHORIZE_URL}?${params.toString()}`;
}

async function post<T>(url: string, params: Record<string, string>): Promise<T> {
  return fetchJson<T>(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params).toString(),
  });
}

/** Completes OAuth: code → short-lived token → long-lived (60 days) token, stored in SETTINGS. */
export async function connectWithCode(code: string, redirectUri: string, insights: boolean): Promise<{ username: string }> {
  const { appId, appSecret } = app();
  // user_id is a large number; read the token from JSON (safe) and the id separately via /me.
  const short = await post<{ access_token: string }>(`${GRAPH}/oauth/access_token`, {
    client_id: appId,
    client_secret: appSecret,
    grant_type: 'authorization_code',
    redirect_uri: redirectUri,
    code: code.replace(/#_$/, ''),
  });
  const long = await fetchJson<{ access_token: string; expires_in: number }>(
    `${GRAPH}/access_token?${new URLSearchParams({
      grant_type: 'th_exchange_token',
      client_secret: appSecret,
      access_token: short.access_token,
    }).toString()}`,
  );
  const me = await fetchJson<{ id: string; username: string }>(
    `${API}/me?${new URLSearchParams({ fields: 'id,username', access_token: long.access_token }).toString()}`,
  );
  const now = Date.now();
  await setSettings({
    [KEY.token]: long.access_token,
    [KEY.userId]: String(me.id),
    [KEY.username]: me.username,
    [KEY.issuedAt]: new Date(now).toISOString(),
    [KEY.expiresAt]: new Date(now + long.expires_in * 1000).toISOString(),
    [KEY.insights]: insights ? '1' : '',
  });
  return { username: me.username };
}

export async function disconnect(): Promise<void> {
  await setSettings({ [KEY.token]: '', [KEY.userId]: '', [KEY.username]: '', [KEY.expiresAt]: '', [KEY.issuedAt]: '' });
}

export async function getConnection(): Promise<ThreadsConnection> {
  const s = await getSettings();
  const expiresAt = s[KEY.expiresAt] ?? '';
  const valid = Boolean(s[KEY.token]) && (!expiresAt || Date.parse(expiresAt) > Date.now());
  return {
    configured: Boolean(env().threads),
    connected: valid,
    username: s[KEY.username] ?? '',
    expiresAt,
  };
}

/**
 * Returns a usable token, refreshing it when it is older than 24h and expires within 30 days
 * (Threads only refreshes tokens that are at least 24h old and not yet expired).
 */
export async function getToken(): Promise<{ token: string; userId: string }> {
  const s = await getSettings();
  const token = s[KEY.token];
  const userId = s[KEY.userId];
  if (!token || !userId) throw new Error('Chưa kết nối tài khoản Threads (vào mục Kết nối).');
  const expiresAt = Date.parse(s[KEY.expiresAt] ?? '');
  const issuedAt = Date.parse(s[KEY.issuedAt] ?? '');
  if (Number.isFinite(expiresAt) && expiresAt <= Date.now()) {
    throw new Error('Phiên Threads đã hết hạn – vào mục Kết nối và kết nối lại.');
  }
  const day = 24 * 3600 * 1000;
  if (Number.isFinite(expiresAt) && Number.isFinite(issuedAt) && Date.now() - issuedAt > day && expiresAt - Date.now() < 30 * day) {
    return { token: await refreshToken(token), userId };
  }
  return { token, userId };
}

export async function refreshToken(current?: string): Promise<string> {
  const token = current ?? (await getSettings())[KEY.token];
  if (!token) throw new Error('Chưa kết nối tài khoản Threads');
  const res = await fetchJson<{ access_token: string; expires_in: number }>(
    `${GRAPH}/refresh_access_token?${new URLSearchParams({ grant_type: 'th_refresh_token', access_token: token }).toString()}`,
  );
  const now = Date.now();
  await setSettings({
    [KEY.token]: res.access_token,
    [KEY.issuedAt]: new Date(now).toISOString(),
    [KEY.expiresAt]: new Date(now + res.expires_in * 1000).toISOString(),
  });
  return res.access_token;
}

// ---------- Publishing ----------

export type ContainerStatus = 'IN_PROGRESS' | 'FINISHED' | 'PUBLISHED' | 'ERROR' | 'EXPIRED';

export interface PublishMedia {
  kind: 'image' | 'video';
  url: string;
}

export async function createContainer(
  token: string,
  userId: string,
  params: Record<string, string>,
): Promise<string> {
  const res = await post<{ id: string }>(`${API}/${userId}/threads`, { ...params, access_token: token });
  return res.id;
}

export function mediaParams(m: PublishMedia): Record<string, string> {
  return m.kind === 'video' ? { media_type: 'VIDEO', video_url: m.url } : { media_type: 'IMAGE', image_url: m.url };
}

export async function containerStatus(token: string, id: string): Promise<{ status: ContainerStatus; error: string }> {
  const res = await fetchJson<{ status?: ContainerStatus; error_message?: string }>(
    `${API}/${id}?${new URLSearchParams({ fields: 'status,error_message', access_token: token }).toString()}`,
  );
  return { status: res.status ?? 'IN_PROGRESS', error: res.error_message ?? '' };
}

export async function publishContainer(token: string, userId: string, creationId: string): Promise<string> {
  const res = await post<{ id: string }>(`${API}/${userId}/threads_publish`, { creation_id: creationId, access_token: token });
  return res.id;
}

export async function permalinkOf(token: string, mediaId: string): Promise<string> {
  try {
    const res = await fetchWithRetry(
      `${API}/${mediaId}?${new URLSearchParams({ fields: 'permalink', access_token: token }).toString()}`,
    );
    const data = (await res.json()) as { permalink?: string };
    return data.permalink ?? '';
  } catch {
    return '';
  }
}
