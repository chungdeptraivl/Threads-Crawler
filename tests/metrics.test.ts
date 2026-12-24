import { beforeAll, describe, expect, it } from 'vitest';
import { extractFollowers, extractPostMetrics, parseViews } from '../src/crawler/metrics-extractor.js';
import { collectMetrics, dueTargets, targetKey, type MetricsReader, type MetricsStore } from '../src/crawler/metrics-collector.js';
import type { MetricSnapshot, MetricTarget } from '../src/models/metrics.model.js';
import type { StoredPost } from '../src/models/post.model.js';
import { ownPostTargets } from '../src/services/google-sheets.service.js';
import { buildEngagement, type PostInfo, type Snapshot } from '../admin/src/lib/metrics.js';
import { silenceLogger } from '../src/utils/logger.js';

beforeAll(() => silenceLogger());

const NOW = Date.parse('2026-12-24T03:00:00Z');
const hoursAgo = (h: number) => new Date(NOW - h * 3_600_000).toISOString();

describe('metrics extraction', () => {
  it('reads view counters and rejects other text', () => {
    expect(parseViews('27 views')).toBe(27);
    expect(parseViews('1 view')).toBe(1);
    expect(parseViews('2.1K views')).toBe(2100);
    expect(parseViews('1,234 views')).toBe(1234);
    expect(parseViews('1.5M views')).toBe(1_500_000);
    expect(parseViews('I got 100 views today')).toBeNull();
    expect(parseViews('')).toBeNull();
  });

  const node = (code: string, like: number, info: object, extra: object = {}) => ({
    code, pk: `1${code}`, taken_at: 1, user: { username: 'shop' }, like_count: like, text_post_app_info: info, ...extra,
  });

  it('takes the counters of the requested post only; missing shares mean 0, hidden likes mean unknown', () => {
    const docs = [{ a: [node('other1', 99, {}), node('Wanted1', 14, { direct_reply_count: 13, repost_count: 1, quote_count: 2, reshare_count: null })] }];
    expect(extractPostMetrics(docs, 'Wanted1')).toEqual({ views: null, likes: 14, replies: 13, reposts: 1, quotes: 2, shares: 0 });
    expect(extractPostMetrics(docs, 'Missing')).toBeNull();
    expect(extractPostMetrics([node('Hidden1', 5, {}, { like_and_view_counts_disabled: true })], 'Hidden1')?.likes).toBeNull();
  });

  it('reads followers of the right profile', () => {
    const docs = [{ x: { username: 'someone', follower_count: 9 }, y: [{ user: { username: 'Shop', follower_count: 223 } }] }];
    expect(extractFollowers(docs, 'shop')).toBe(223);
    expect(extractFollowers(docs, 'nobody')).toBeNull();
  });

  it('finds published posts in CONTENT by header name', () => {
    const rows = [
      ['POST_ID', 'PUBLISH_STATUS', 'THREADS_PERMALINK', 'PUBLISHED_AT'],
      ['1', 'PUBLISHED', 'https://www.threads.com/@me/post/Abc123', hoursAgo(5)],
      ['2', '', '', ''],
      ['3', 'PUBLISHED', '', hoursAgo(5)],
    ];
    expect(ownPostTargets(rows)).toEqual([
      { kind: 'OWN_POST', postId: '1', pageUsername: 'me', url: 'https://www.threads.com/@me/post/Abc123', postedAt: hoursAgo(5) },
    ]);
  });
});

const target = (postId: string, ageHours: number, kind: MetricTarget['kind'] = 'SHOP_POST'): MetricTarget => ({
  kind, postId, pageUsername: 'shop', url: `https://www.threads.com/@shop/post/${postId}`, postedAt: hoursAgo(ageHours),
});

describe('dueTargets', () => {
  it('measures new posts every run, older ones daily, very old ones weekly', () => {
    const t = [target('new', 10), target('mid', 240), target('midDue', 240), target('old', 2400), target('oldDue', 2400), target('never', 9000)];
    const last = new Map([['new', 2], ['mid', 10], ['midDue', 23], ['old', 48], ['oldDue', 170]].map(([id, h]) => [`SHOP_POST:${id}`, NOW - Number(h) * 3_600_000]));
    expect(dueTargets(t, last, NOW, 99).map((x) => x.postId).sort()).toEqual(['midDue', 'never', 'new', 'oldDue']);
  });
  it('puts own posts first and respects the limit', () => {
    expect(dueTargets([target('a', 1), target('b', 50, 'OWN_POST')], new Map(), NOW, 1).map(targetKey)).toEqual(['OWN_POST:b']);
  });
});

describe('collectMetrics', () => {
  it('stores counters, followers and empty rows for deleted posts; skips errors and other shops', async () => {
    const saved: MetricSnapshot[] = [];
    const store: MetricsStore = {
      loadRecentMetrics: async () => [],
      loadOwnPosts: async () => [{ ...target('1', 5, 'OWN_POST'), pageUsername: 'me' }],
      appendMetrics: async (r) => void saved.push(...r),
    };
    const reader: MetricsReader = {
      fetchFollowers: async (u) => (u === 'me' ? 34 : null),
      fetchPostMetrics: async (url) =>
        url.endsWith('/gone')
          ? { status: 'NOT_FOUND', metrics: null, message: '' }
          : url.endsWith('/err')
            ? { status: 'ERROR', metrics: null, message: 'x' }
            : { status: 'OK', metrics: { views: 27, likes: 1, replies: 0, reposts: 0, quotes: 0, shares: 0 }, message: '' },
    };
    const stored = (postId: string, pageUsername: string) =>
      ({ rowNumber: 2, record: { postId, pageUsername, postUrl: `https://www.threads.com/@shop/post/${postId}`, postedAt: hoursAgo(1) } }) as StoredPost;
    const res = await collectMetrics(reader, store, [stored('gone', 'shop'), stored('err', 'shop'), stored('x', 'locked')], ['shop'], {
      navTimeoutMs: 1, concurrency: 2, limit: 10, now: () => new Date(NOW),
    });
    expect(res).toEqual({ measured: 3, failed: 2 });
    expect(saved.map((r) => [r.kind, r.postId, r.views, r.followers]).sort()).toEqual([
      ['OWN_PAGE', '', null, 34],
      ['OWN_POST', '1', 27, null],
      ['SHOP_POST', 'gone', null, null],
    ]);
  });
});

const snap = (hours: number, views: number | null, over: Partial<Snapshot> = {}): Snapshot => ({
  capturedAt: hoursAgo(hours), platform: 'THREADS', kind: 'OWN_POST', postId: 'p', pageUsername: 'me', views,
  likes: views === null ? null : 0, replies: views === null ? null : 0, reposts: 0, quotes: 0, shares: 0, followers: null, ...over,
});
const info = (postId: string, ageHours: number, over: Partial<PostInfo> = {}): PostInfo => ({
  kind: 'OWN_POST', postId, pageUsername: 'me', title: postId, category: 'Áo len', postedAt: hoursAgo(ageHours), url: '', thumbId: null, published: true, queued: false, ...over,
});

describe('buildEngagement', () => {
  const days = ['2026-12-22', '2026-12-23', '2026-12-24'];
  it('computes progress, 24h gain and daily views from cumulative counters', () => {
    const e = buildEngagement([info('p', 60)], [snap(50, 10), snap(26, 100), snap(2, 130, { likes: 13 })], days, NOW);
    const p = e.posts[0]!;
    expect(p.points.map((x) => x.views)).toEqual([0, 10, 100, 130]);
    expect(p).toMatchObject({ views: 130, gain24h: 30, interactions: 13, rate: 10, removed: false });
    expect(e.daily.map((d) => d.views)).toEqual([10, 90, 30]);
  });
  it('does not present old views of a post first measured late as growth', () => {
    const e = buildEngagement([info('p', 500)], [snap(2, 2100)], days, NOW);
    expect(e.posts[0]).toMatchObject({ views: 2100, gain24h: null });
    expect(e.daily.reduce((n, d) => n + d.views, 0)).toBe(0);
  });
  it('keeps the last numbers of a removed post and warns when its product is still queued', () => {
    const shop = { kind: 'SHOP_POST' as const };
    const e = buildEngagement([info('p', 100, { ...shop, queued: true })], [snap(30, 80, shop), snap(2, null, { ...shop, reposts: null, quotes: null, shares: null })], days, NOW);
    expect(e.posts[0]).toMatchObject({ views: 80, removed: true });
    expect(e.suggestions[0]?.title).toContain('đã gỡ');
  });
  it('judges a post only with enough finished posts, and flags weak and strong ones', () => {
    const ids = ['a', 'b', 'c', 'd', 'e'];
    const infos = [...ids.map((i) => info(i, 48)), info('weak', 48), info('strong', 48), info('fresh', 3)];
    const snaps = [...ids.map((i) => snap(1, 100, { postId: i, likes: 2 })), snap(1, 30, { postId: 'weak' }), snap(1, 400, { postId: 'strong', likes: 40 }), snap(1, 20, { postId: 'fresh' })];
    const tone = (list: PostInfo[], id: string) => buildEngagement(list, snaps, days, NOW).posts.find((p) => p.postId === id)?.advice[0]?.tone;
    expect(tone(infos, 'weak')).toBe('warn');
    expect(tone(infos, 'strong')).toBe('good');
    expect(tone(infos, 'fresh')).toBe('info');
    expect(tone(infos.slice(4), 'weak')).toBe('info');
  });
});
