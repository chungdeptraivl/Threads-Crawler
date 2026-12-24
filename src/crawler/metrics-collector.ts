import type { StoredPost } from '../models/post.model.js';
import { NO_METRICS, type MetricSnapshot, type MetricTarget, type PostMetrics } from '../models/metrics.model.js';
import { errorMessage, logger } from '../utils/logger.js';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** New posts are measured on every run (their first days decide), older ones less and less often. */
const FRESH_MS = 3 * DAY;
const ACTIVE_MS = 30 * DAY;

export interface MetricsReader {
  fetchPostMetrics(postUrl: string, navTimeoutMs: number): Promise<{ status: 'OK' | 'NOT_FOUND' | 'LOGIN_REQUIRED' | 'ERROR'; metrics: PostMetrics | null; message: string }>;
  fetchFollowers(username: string, navTimeoutMs: number): Promise<number | null>;
}

export interface MetricsStore {
  /** Most recent snapshots (enough to know when each post was last measured). */
  loadRecentMetrics(): Promise<Pick<MetricSnapshot, 'capturedAt' | 'platform' | 'kind' | 'postId'>[]>;
  /** Posts the admin published to its own Threads account. */
  loadOwnPosts(): Promise<MetricTarget[]>;
  appendMetrics(rows: MetricSnapshot[]): Promise<void>;
}

export function targetKey(t: { kind: string; postId: string }): string {
  return `${t.kind}:${t.postId}`;
}

/** Which posts to measure now: own posts first, then the newest, at most `limit`. */
export function dueTargets(targets: MetricTarget[], lastMeasured: ReadonlyMap<string, number>, now: number, limit: number): MetricTarget[] {
  return targets
    .filter((t) => {
      const posted = Date.parse(t.postedAt);
      const last = lastMeasured.get(targetKey(t));
      if (last === undefined) return true;
      const age = Number.isFinite(posted) ? now - posted : Infinity;
      if (age <= FRESH_MS) return true;
      // A little under a day / a week, so a run that starts a few minutes early still counts.
      return now - last >= (age <= ACTIVE_MS ? DAY - 2 * HOUR : 7 * DAY - 2 * HOUR);
    })
    .sort((a, b) => Number(b.kind === 'OWN_POST') - Number(a.kind === 'OWN_POST') || b.postedAt.localeCompare(a.postedAt))
    .slice(0, limit);
}

export interface CollectOptions {
  navTimeoutMs: number;
  concurrency: number;
  limit: number;
  now?: () => Date;
}

/** Reads the public counters of own and source posts, plus followers per page, and appends them to METRICS. */
export async function collectMetrics(
  reader: MetricsReader,
  store: MetricsStore,
  posts: StoredPost[],
  shops: string[],
  opts: CollectOptions,
): Promise<{ measured: number; failed: number }> {
  const now = (opts.now ?? (() => new Date()))();
  const own = await store.loadOwnPosts();
  const shopSet = new Set(shops);
  const targets: MetricTarget[] = [
    ...own,
    ...posts
      .filter((s) => shopSet.has(s.record.pageUsername) && s.record.postId && s.record.postUrl)
      .map(({ record: r }) => ({ kind: 'SHOP_POST' as const, postId: r.postId, pageUsername: r.pageUsername, url: r.postUrl, postedAt: r.postedAt })),
  ];
  const last = new Map<string, number>();
  for (const m of await store.loadRecentMetrics()) {
    if (m.platform !== 'THREADS') continue;
    const key = targetKey(m);
    last.set(key, Math.max(last.get(key) ?? 0, Date.parse(m.capturedAt) || 0));
  }
  const due = dueTargets(targets, last, now.getTime(), opts.limit);
  const base = { capturedAt: now.toISOString(), platform: 'THREADS' as const };
  const rows: MetricSnapshot[] = [];
  let failed = 0;
  let loginWalls = 0;

  const pages = [
    ...[...new Set(own.map((o) => o.pageUsername))].map((username) => ({ kind: 'OWN_PAGE' as const, username })),
    ...shops.map((username) => ({ kind: 'SHOP_PAGE' as const, username })),
  ];
  const jobs: (() => Promise<void>)[] = [
    ...pages.map((p) => async () => {
      const followers = await reader.fetchFollowers(p.username, opts.navTimeoutMs);
      if (followers === null) return;
      rows.push({ ...base, ...NO_METRICS, kind: p.kind, postId: '', pageUsername: p.username, followers });
    }),
    ...due.map((t) => async () => {
      if (loginWalls >= 3) return; // Threads wants a login for post pages: stop safely, try next run
      const res = await reader.fetchPostMetrics(t.url, opts.navTimeoutMs);
      if (res.status === 'LOGIN_REQUIRED') loginWalls++;
      // A deleted / private post is recorded with empty numbers, so it is not opened again on every run.
      if (res.status === 'OK' || res.status === 'NOT_FOUND') {
        rows.push({ ...base, ...(res.metrics ?? NO_METRICS), kind: t.kind, postId: t.postId, pageUsername: t.pageUsername, followers: null });
      }
      if (res.status !== 'OK') {
        failed++;
        logger.warn({ url: t.url, status: res.status }, `Metrics: ${res.message}`);
      }
    }),
  ];
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < jobs.length) {
      try {
        await jobs[next++]!();
      } catch (err) {
        failed++;
        logger.warn({ err: errorMessage(err) }, 'Metrics: page failed');
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, opts.concurrency) }, worker));
  await store.appendMetrics(rows);
  return { measured: rows.length, failed };
}
