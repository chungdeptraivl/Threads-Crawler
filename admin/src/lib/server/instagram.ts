import 'server-only';
import type { InstagramConnection } from '../types';
import { env } from './env';
import { fetchJson } from './google';
import { getSettings, setSettings } from './sheets';

/** Instagram API with Instagram Login (professional accounts, no Facebook Page needed). */
const GRAPH = 'https://graph.instagram.com';
const API = `${GRAPH}/v23.0`;
const AUTHORIZE_URL = 'https://www.instagram.com/oauth/authorize';
export const INSTAGRAM_SCOPES = ['instagram_business_basic', 'instagram_business_content_publish'];

const KEY = {
  token: 'IG_ACCESS_TOKEN',
  userId: 'IG_USER_ID',
  username: 'IG_USERNAME',
  expiresAt: 'IG_TOKEN_EXPIRES_AT',
  issuedAt: 'IG_TOKEN_ISSUED_AT',
  autoFeed: 'IG_AUTO_FEED',
  autoStory: 'IG_AUTO_STORY',
} as const;

function app(): { appId: string; appSecret: string } {
  const a = env().instagram;
  if (!a) throw new Error('INSTAGRAM_APP_ID / INSTAGRAM_APP_SECRET chưa được cấu hình');
  return a;
}

export function authorizeUrl(redirectUri: string, state: string): string {
  const params = new URLSearchParams({
    client_id: app().appId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: INSTAGRAM_SCOPES.join(','),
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

/** OAuth code → short-lived token → long-lived (60 days) token, stored in SETTINGS. */
export async function connectWithCode(code: string, redirectUri: string): Promise<{ username: string }> {
  const { appId, appSecret } = app();
  const shortRes = await post<{ access_token?: string; data?: { access_token: string }[] }>('https://api.instagram.com/oauth/access_token', {
    client_id: appId,
    client_secret: appSecret,
    grant_type: 'authorization_code',
    redirect_uri: redirectUri,
    code: code.replace(/#_$/, ''),
  });
  const short = shortRes.access_token ?? shortRes.data?.[0]?.access_token;
  if (!short) throw new Error('Instagram không trả về access token');
  const long = await fetchJson<{ access_token: string; expires_in: number }>(
    `${GRAPH}/access_token?${new URLSearchParams({ grant_type: 'ig_exchange_token', client_secret: appSecret, access_token: short }).toString()}`,
  );
  // user_id is a large number: read it as a string through /me instead of from the JSON number.
  const me = await fetchJson<{ user_id?: string; id: string; username: string }>(
    `${API}/me?${new URLSearchParams({ fields: 'user_id,username', access_token: long.access_token }).toString()}`,
  );
  const now = Date.now();
  await setSettings({
    [KEY.token]: long.access_token,
    [KEY.userId]: String(me.user_id ?? me.id),
    [KEY.username]: me.username,
    [KEY.issuedAt]: new Date(now).toISOString(),
    [KEY.expiresAt]: new Date(now + long.expires_in * 1000).toISOString(),
  });
  return { username: me.username };
}

export async function disconnect(): Promise<void> {
  await setSettings({ [KEY.token]: '', [KEY.userId]: '', [KEY.username]: '', [KEY.expiresAt]: '', [KEY.issuedAt]: '' });
}

export async function setAutoPost(v: { autoFeed?: boolean; autoStory?: boolean }): Promise<void> {
  const values: Record<string, string> = {};
  if (v.autoFeed !== undefined) values[KEY.autoFeed] = v.autoFeed ? '1' : '0';
  if (v.autoStory !== undefined) values[KEY.autoStory] = v.autoStory ? '1' : '0';
  await setSettings(values);
}

export async function getConnection(): Promise<InstagramConnection> {
  const s = await getSettings();
  const expiresAt = s[KEY.expiresAt] ?? '';
  return {
    configured: Boolean(env().instagram),
    connected: Boolean(s[KEY.token]) && (!expiresAt || Date.parse(expiresAt) > Date.now()),
    username: s[KEY.username] ?? '',
    expiresAt,
    autoFeed: s[KEY.autoFeed] !== '0',
    autoStory: s[KEY.autoStory] !== '0',
  };
}

/** A usable token; refreshed when older than 24h and expiring within 30 days. */
export async function getToken(): Promise<{ token: string; userId: string }> {
  const s = await getSettings();
  const token = s[KEY.token];
  const userId = s[KEY.userId];
  if (!token || !userId) throw new Error('Chưa kết nối tài khoản Instagram (vào mục Kết nối).');
  const expiresAt = Date.parse(s[KEY.expiresAt] ?? '');
  const issuedAt = Date.parse(s[KEY.issuedAt] ?? '');
  if (Number.isFinite(expiresAt) && expiresAt <= Date.now()) throw new Error('Phiên Instagram đã hết hạn – vào mục Kết nối và kết nối lại.');
  const day = 24 * 3600 * 1000;
  if (Number.isFinite(expiresAt) && Number.isFinite(issuedAt) && Date.now() - issuedAt > day && expiresAt - Date.now() < 30 * day) {
    return { token: await refreshToken(token), userId };
  }
  return { token, userId };
}

export async function refreshToken(current?: string): Promise<string> {
  const token = current ?? (await getSettings())[KEY.token];
  if (!token) throw new Error('Chưa kết nối tài khoản Instagram');
  const res = await fetchJson<{ access_token: string; expires_in: number }>(
    `${GRAPH}/refresh_access_token?${new URLSearchParams({ grant_type: 'ig_refresh_token', access_token: token }).toString()}`,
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

export type IgContainerStatus = 'IN_PROGRESS' | 'FINISHED' | 'PUBLISHED' | 'ERROR' | 'EXPIRED';

export async function createContainer(token: string, userId: string, params: Record<string, string>): Promise<string> {
  const res = await post<{ id: string }>(`${API}/${userId}/media`, { ...params, access_token: token });
  return res.id;
}

export async function containerStatus(token: string, id: string): Promise<{ status: IgContainerStatus; error: string }> {
  const res = await fetchJson<{ status_code?: IgContainerStatus; status?: string }>(
    `${API}/${id}?${new URLSearchParams({ fields: 'status_code,status', access_token: token }).toString()}`,
  );
  return { status: res.status_code ?? 'IN_PROGRESS', error: res.status ?? '' };
}

export async function publishContainer(token: string, userId: string, creationId: string): Promise<string> {
  const res = await post<{ id: string }>(`${API}/${userId}/media_publish`, { creation_id: creationId, access_token: token });
  return res.id;
}

export async function permalinkOf(token: string, mediaId: string): Promise<string> {
  try {
    const res = await fetchJson<{ permalink?: string }>(
      `${API}/${mediaId}?${new URLSearchParams({ fields: 'permalink', access_token: token }).toString()}`,
    );
    return res.permalink ?? '';
  } catch {
    return '';
  }
}
