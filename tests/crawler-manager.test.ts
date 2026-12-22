import { beforeAll, describe, expect, it } from 'vitest';
import { CrawlerManager, type MediaStorer, type ProfileCrawler } from '../src/crawler/crawler-manager.js';
import type { ExtractedPost, PostRecord, StoredPost } from '../src/models/post.model.js';
import type { PageConfig } from '../src/models/page.model.js';
import type { LogEntry, PageStore, PostStore, RunLogStore } from '../src/services/google-sheets.service.js';
import { normalizePageUrl } from '../src/utils/url-normalizer.js';
import { silenceLogger } from '../src/utils/logger.js';

beforeAll(() => silenceLogger());

/** In-memory stand-in for the spreadsheet (POSTS / CONFIG / LOGS). */
class MemorySheet implements PostStore, PageStore, RunLogStore {
  rows: PostRecord[] = [];
  pages: PageConfig[] = [];
  logs: LogEntry[] = [];

  async loadPosts(): Promise<StoredPost[]> {
    return this.rows.map((record, i) => ({ record: structuredClone(record), rowNumber: i + 2 }));
  }
  async savePosts(c: { inserts: PostRecord[]; updates: StoredPost[] }): Promise<StoredPost[]> {
    const out: StoredPost[] = [];
    for (const u of c.updates) {
      const i = u.rowNumber - 2;
      if (this.rows[i]?.postId !== u.record.postId) throw new Error('wrong row');
      this.rows[i] = structuredClone(u.record);
      out.push(u);
    }
    for (const r of c.inserts) {
      this.rows.push(structuredClone(r));
      out.push({ record: r, rowNumber: this.rows.length + 1 });
    }
    return out;
  }
  async syncPages(seeds: string[]): Promise<PageConfig[]> {
    for (const s of seeds) {
      const n = normalizePageUrl(s);
      if (!this.pages.some((p) => p.pageUrl === n.url)) {
        this.pages.push({ pageUrl: n.url, username: n.username, status: 'ACTIVE', lastCrawledAt: '', totalPosts: 0, lastCrawlStatus: '', rowNumber: this.pages.length + 2 });
      }
    }
    return this.pages;
  }
  async updatePage(url: string, patch: Pick<PageConfig, 'lastCrawledAt' | 'totalPosts' | 'lastCrawlStatus'>): Promise<void> {
    const p = this.pages.find((x) => x.pageUrl === url);
    if (p) Object.assign(p, patch);
  }
  async appendLogs(entries: LogEntry[]): Promise<void> {
    this.logs.push(...entries);
  }
}

function post(n: number, overrides: Partial<ExtractedPost> = {}): ExtractedPost {
  const code = `Code${String(n).padStart(4, '0')}`;
  return {
    postId: String(1000 + n),
    code,
    authorUsername: 'shop',
    postUrl: `https://www.threads.com/@shop/post/${code}`,
    caption: `Post ${n}\nline 2`,
    mediaType: 'IMAGE',
    media: [{ index: 0, kind: 'IMAGE', url: `https://cdn.test/${n}.jpg`, width: 1, height: 1 }],
    postedAt: new Date(Date.UTC(2026, 11, n)).toISOString(),
    isPinned: false,
    ...overrides,
  };
}

/** Fake Threads: returns a feed (newest first) honouring onPosts / maxPosts like the real crawler. */
class FakeThreads implements ProfileCrawler {
  feeds = new Map<string, ExtractedPost[]>();
  failing = new Set<string>();
  fetched: string[] = [];
  delivered = 0;

  async crawlProfile(target: { url: string; username: string }, opts: Parameters<ProfileCrawler['crawlProfile']>[1]) {
    if (this.failing.has(target.username)) throw new Error('net::ERR_CONNECTION_RESET');
    const feed = this.feeds.get(target.username) ?? [];
    const got: ExtractedPost[] = [];
    for (let i = 0; i < feed.length && got.length < opts.maxPosts; i += 5) {
      const batch = feed.slice(i, i + 5);
      got.push(...batch);
      this.delivered += batch.length;
      if (opts.onPosts && !opts.onPosts(batch)) break;
    }
    return { status: 'SUCCESS' as const, posts: got.slice(0, opts.maxPosts), message: 'ok' };
  }

  async fetchPost(postUrl: string, author: string) {
    this.fetched.push(postUrl);
    const p = (this.feeds.get(author) ?? []).find((x) => x.postUrl === postUrl);
    return p ? { status: 'OK' as const, post: p, message: '' } : { status: 'NOT_FOUND' as const, post: null, message: 'gone' };
  }
}

class FakeMedia implements MediaStorer {
  failFor = new Set<string>();
  uploads = 0;
  stored = new Set<string>();
  async storePostMedia(_page: string, postId: string, media: ExtractedPost['media']) {
    const driveUrls: string[] = [];
    const errors: string[] = [];
    for (const m of media) {
      const key = `${postId}/${m.index}`;
      if (this.failFor.has(postId)) {
        driveUrls.push('');
        errors.push(`${m.kind} #${m.index + 1}: HTTP 403`);
        continue;
      }
      if (!this.stored.has(key)) {
        this.stored.add(key);
        this.uploads++;
      }
      driveUrls.push(`https://drive.test/${key}`);
    }
    return { driveUrls, errors, uploaded: 0, reused: 0 };
  }
}

const baseOpts = {
  maxPosts: 100,
  stopAfterExisting: 5,
  maxScrolls: 10,
  pageConcurrency: 1,
  retryIncompleteLimit: 10,
  navTimeoutMs: 1000,
  driveEnabled: false,
  saveBatchSize: 4,
};

function setup(driveEnabled = false) {
  const sheet = new MemorySheet();
  const threads = new FakeThreads();
  const media = new FakeMedia();
  const manager = () =>
    new CrawlerManager({ ...baseOpts, driveEnabled }, { crawler: threads, posts: sheet, pages: sheet, logs: sheet, ...(driveEnabled ? { media } : {}) });
  return { sheet, threads, media, manager };
}

describe('CrawlerManager', () => {
  it('first run stores all posts; re-runs never create duplicate rows', async () => {
    const { sheet, threads, manager } = setup();
    threads.feeds.set('shop', Array.from({ length: 12 }, (_, i) => post(12 - i)));

    const r1 = await manager().run(['https://www.threads.net/@shop']);
    expect(r1.pages[0]).toMatchObject({ status: 'SUCCESS', postsNew: 12, postsUpdated: 0 });
    expect(sheet.rows).toHaveLength(12);

    const r2 = await manager().run(['https://www.threads.net/@shop']);
    expect(sheet.rows).toHaveLength(12);
    expect(r2.pages[0]!.postsNew).toBe(0);
    expect(sheet.pages).toHaveLength(1);
    expect(sheet.pages[0]!.totalPosts).toBe(12);
  });

  it('incremental: stops loading older posts after N stored ones and only adds new posts', async () => {
    const { sheet, threads, manager } = setup();
    threads.feeds.set('shop', Array.from({ length: 30 }, (_, i) => post(30 - i)));
    await manager().run(['@shop']);
    expect(sheet.rows).toHaveLength(30);

    threads.feeds.set('shop', [post(32), post(31), ...threads.feeds.get('shop')!]);
    threads.delivered = 0;
    const r = await manager().run(['@shop']);
    expect(r.pages[0]!.postsNew).toBe(2);
    expect(sheet.rows).toHaveLength(32);
    expect(threads.delivered).toBeLessThan(15); // did not walk the whole feed again
  });

  it('updates an incomplete post in place (missing video URL), then skips it once complete', async () => {
    const { sheet, threads, manager } = setup();
    const broken = post(1, { mediaType: 'VIDEO', media: [{ index: 0, kind: 'VIDEO', url: null, width: null, height: null }] });
    threads.feeds.set('shop', [broken]);
    await manager().run(['@shop']);
    expect(sheet.rows[0]!.crawlStatus).toBe('INCOMPLETE');

    threads.feeds.set('shop', [post(1, { mediaType: 'VIDEO', media: [{ index: 0, kind: 'VIDEO', url: 'https://cdn.test/v.mp4', width: 1, height: 1 }] })]);
    const r = await manager().run(['@shop']);
    expect(r.pages[0]!.postsUpdated).toBe(1);
    expect(sheet.rows).toHaveLength(1);
    expect(sheet.rows[0]).toMatchObject({ crawlStatus: 'COMPLETE', mediaUrls: ['https://cdn.test/v.mp4'], errorMessage: '' });

    const r3 = await manager().run(['@shop']);
    expect(r3.pages[0]).toMatchObject({ postsUpdated: 0, postsSkipped: 1 });
  });

  it('Drive: media errors are retried on the next run without re-uploading stored files', async () => {
    const { sheet, threads, media, manager } = setup(true);
    threads.feeds.set('shop', [post(2), post(1)]);
    media.failFor.add('1001');
    await manager().run(['@shop']);
    expect(sheet.rows.find((r) => r.postId === '1001')!.crawlStatus).toBe('MEDIA_ERROR');
    expect(sheet.rows.find((r) => r.postId === '1002')!.crawlStatus).toBe('COMPLETE');
    expect(media.uploads).toBe(1);

    media.failFor.clear();
    await manager().run(['@shop']);
    expect(sheet.rows).toHaveLength(2);
    expect(sheet.rows.every((r) => r.crawlStatus === 'COMPLETE')).toBe(true);
    expect(media.uploads).toBe(2);
  });

  it('re-fetches incomplete posts that are no longer in the visible feed', async () => {
    const { sheet, threads, manager } = setup();
    const old = post(1, { media: [{ index: 0, kind: 'IMAGE', url: null, width: null, height: null }] });
    threads.feeds.set('shop', [old]);
    await manager().run(['@shop']);
    expect(sheet.rows[0]!.crawlStatus).toBe('INCOMPLETE');

    // Post 1 dropped out of the visible feed, but its permalink now has the media.
    const fixed = post(1);
    threads.feeds.set('shop', [post(3), post(2)]);
    threads.fetchPost = async (url) => {
      threads.fetched.push(url);
      return { status: 'OK' as const, post: fixed, message: '' };
    };
    await manager().run(['@shop']);
    expect(threads.fetched).toEqual([old.postUrl]);
    expect(sheet.rows.find((r) => r.postId === '1001')!.crawlStatus).toBe('COMPLETE');
  });

  it('a failing page does not stop the others; logs record both', async () => {
    const { sheet, threads, manager } = setup();
    threads.feeds.set('good', [post(1, { authorUsername: 'good' })]);
    threads.failing.add('bad');
    const r = await manager().run(['@bad', '@good']);
    expect(r.pages.map((p) => [p.username, p.status])).toEqual([
      ['bad', 'ERROR'],
      ['good', 'SUCCESS'],
    ]);
    expect(sheet.rows).toHaveLength(1);
    expect(sheet.logs.map((l) => l.action)).toEqual(['CRAWL_PAGE', 'CRAWL_PAGE', 'RUN_SUMMARY']);
    expect(sheet.logs[2]!.executionStatus).toBe('PARTIAL');
    expect(sheet.pages.find((p) => p.username === 'bad')!.lastCrawlStatus).toContain('ERROR');
  });

  it('skips INACTIVE pages', async () => {
    const { sheet, threads, manager } = setup();
    await sheet.syncPages(['@shop']);
    sheet.pages[0]!.status = 'INACTIVE';
    threads.feeds.set('shop', [post(1)]);
    const r = await manager().run([]);
    expect(r.pages).toHaveLength(0);
    expect(sheet.rows).toHaveLength(0);
  });
});
