import 'server-only';
import type { Snapshot } from '../metrics';
import { fetchJson, HttpError } from './google';
import { getConnection as getInstagram, getToken as getInstagramToken } from './instagram';
import { appendMetrics, getPosts, readMetrics } from './sheets';
import { getToken } from './threads';

const HOUR = 3_600_000;
const IG_API = 'https://graph.facebook.com/v27.0';

/** Profile views per day of the own Threads page, or why they are not available. */
export type ProfileViews = { ok: true; days: { date: string; views: number }[] } | { ok: false; reason: 'permission' | 'error' };

export async function threadsProfileViews(days: number): Promise<ProfileViews> {
  try {
    const { token, userId } = await getToken();
    const until = Math.floor(Date.now() / 1000);
    const res = await fetchJson<{ data?: { name: string; values?: { value: number; end_time: string }[] }[] }>(
      `https://graph.threads.net/v1.0/${userId}/threads_insights?${new URLSearchParams({
        metric: 'views',
        since: String(until - days * 86_400),
        until: String(until),
        access_token: token,
      }).toString()}`,
      { signal: AbortSignal.timeout(6_000) },
    );
    const values = res.data?.find((m) => m.name === 'views')?.values ?? [];
    return { ok: true, days: values.map((v) => ({ date: v.end_time.slice(0, 10), views: v.value })) };
  } catch (err) {
    return { ok: false, reason: err instanceof HttpError && (err.status === 403 || err.status === 400) ? 'permission' : 'error' };
  }
}

/**
 * Likes and comments of the own Instagram posts (views too when the token may read insights).
 * Called after every crawl; same rhythm as the crawler: every run for 3 days, then daily for a month.
 */
export async function collectInstagram(): Promise<{ measured: number; reason?: string }> {
  if (!(await getInstagram()).connected) return { measured: 0, reason: 'not connected' };
  const now = Date.now();
  const [{ token, userId }, posts, history] = await Promise.all([getInstagramToken(), getPosts(), readMetrics()]);
  const last = new Map<string, number>();
  for (const s of history) if (s.platform === 'INSTAGRAM') last.set(s.postId, Date.parse(s.capturedAt));
  const code = (url: string) => /\/(?:p|reel)\/([^/?]+)/.exec(url)?.[1] ?? '';
  const due = new Map(
    posts
      .filter((p) => {
        const c = p.content;
        if (c?.igStatus !== 'PUBLISHED' || !code(c.igPermalink)) return false;
        const age = now - Date.parse(c.igPublishedAt);
        return age <= 72 * HOUR || (age <= 30 * 24 * HOUR && now - (last.get(p.postId) ?? 0) >= 22 * HOUR);
      })
      .map((p) => [code(p.content?.igPermalink ?? ''), p.postId]),
  );
  if (due.size === 0) return { measured: 0 };

  const params = new URLSearchParams({ fields: 'id,permalink,like_count,comments_count', limit: '100', access_token: token });
  const media = await fetchJson<{ data?: { id: string; permalink?: string; like_count?: number; comments_count?: number }[] }>(
    `${IG_API}/${userId}/media?${params.toString()}`,
  );
  const mine = (media.data ?? []).filter((m) => due.has(code(m.permalink ?? '')));
  const views = await Promise.all(
    mine.map((m) =>
      fetchJson<{ data?: { values?: { value: number }[] }[] }>(
        `${IG_API}/${m.id}/insights?${new URLSearchParams({ metric: 'views', access_token: token }).toString()}`,
      )
        .then((r) => r.data?.[0]?.values?.[0]?.value ?? null)
        .catch(() => null),
    ),
  );
  const username = (await getInstagram()).username;
  const rows = mine.map(
    (m, i): Snapshot => ({
      capturedAt: new Date(now).toISOString(),
      platform: 'INSTAGRAM',
      kind: 'OWN_POST',
      postId: due.get(code(m.permalink ?? '')) ?? '',
      pageUsername: username,
      views: views[i] ?? null,
      likes: m.like_count ?? null,
      replies: m.comments_count ?? null,
      reposts: null,
      quotes: null,
      shares: null,
      followers: null,
    }),
  );
  await appendMetrics(rows);
  return { measured: rows.length };
}
