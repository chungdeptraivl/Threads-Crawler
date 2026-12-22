import 'server-only';
import type { InstagramConnection } from '../types';
import { env } from './env';
import { fetchJson } from './google';
import { getSettings, setSettings } from './sheets';

/**
 * Instagram API with unified login (Facebook Login for Business): the shop owner logs in once and
 * we receive a business system-user token (does not expire) for the Instagram account they assign.
 */
const API = 'https://graph.facebook.com/v27.0';
const DIALOG_URL = 'https://www.facebook.com/v27.0/dialog/oauth';

const KEY = {
  token: 'IG_ACCESS_TOKEN',
  userId: 'IG_USER_ID',
  username: 'IG_USERNAME',
  expiresAt: 'IG_TOKEN_EXPIRES_AT',
  issuedAt: 'IG_TOKEN_ISSUED_AT',
  autoFeed: 'IG_AUTO_FEED',
  autoStory: 'IG_AUTO_STORY',
} as const;

function app(): { appId: string; appSecret: string; configId: string } {
  const a = env().instagram;
  if (!a) throw new Error('META_APP_ID / META_APP_SECRET / INSTAGRAM_CONFIG_ID chưa được cấu hình');
  return a;
}

export function authorizeUrl(redirectUri: string, state: string): string {
  const { appId, configId } = app();
  const params = new URLSearchParams({
    client_id: appId,
    config_id: configId,
    redirect_uri: redirectUri,
    response_type: 'code',
    state,
  });
  return `${DIALOG_URL}?${params.toString()}`;
}

async function post<T>(url: string, params: Record<string, string>): Promise<T> {
  return fetchJson<T>(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params).toString(),
  });
}

/** OAuth code → business system-user token; then finds the Instagram account assigned to it. */
export async function connectWithCode(code: string, redirectUri: string): Promise<{ username: string }> {
  const { appId, appSecret } = app();
  const res = await fetchJson<{ access_token: string; expires_in?: number }>(
    `${API}/oauth/access_token?${new URLSearchParams({
      client_id: appId,
      client_secret: appSecret,
      redirect_uri: redirectUri,
      code: code.replace(/#_$/, ''),
    }).toString()}`,
  );
  const accounts = await fetchJson<{ data?: { id: string; username?: string }[] }>(
    `${API}/me/assigned_instagram_accounts?${new URLSearchParams({ fields: 'id,username', access_token: res.access_token }).toString()}`,
  );
  const account = accounts.data?.[0];
  if (!account) throw new Error('Chưa chọn tài khoản Instagram khi đăng nhập – hãy kết nối lại và chọn tài khoản.');
  const now = Date.now();
  await setSettings({
    [KEY.token]: res.access_token,
    [KEY.userId]: String(account.id),
    [KEY.username]: account.username ?? '',
    [KEY.issuedAt]: new Date(now).toISOString(),
    [KEY.expiresAt]: res.expires_in ? new Date(now + res.expires_in * 1000).toISOString() : '',
  });
  return { username: account.username ?? account.id };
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

/** The stored token (system-user tokens do not need refreshing). */
export async function getToken(): Promise<{ token: string; userId: string }> {
  const s = await getSettings();
  const token = s[KEY.token];
  const userId = s[KEY.userId];
  if (!token || !userId) throw new Error('Chưa kết nối tài khoản Instagram (vào mục Kết nối).');
  const expiresAt = Date.parse(s[KEY.expiresAt] ?? '');
  if (Number.isFinite(expiresAt) && expiresAt <= Date.now()) throw new Error('Phiên Instagram đã hết hạn – vào mục Kết nối và kết nối lại.');
  return { token, userId };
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
