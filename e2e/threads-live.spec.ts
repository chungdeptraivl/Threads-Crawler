import { test, expect } from '@playwright/test';
import { config as loadDotenv } from 'dotenv';
import { BrowserManager } from '../src/crawler/browser.js';
import { PageCrawler } from '../src/crawler/page-crawler.js';
import { parsePageList } from '../src/config/env.js';
import { normalizePageUrl } from '../src/utils/url-normalizer.js';

loadDotenv({ quiet: true });
const pageInput = process.env.LIVE_TEST_PAGE ?? parsePageList(process.env.THREADS_PAGES)[0];

test.describe('Threads live structure check', () => {
  test.skip(!pageInput, 'Set LIVE_TEST_PAGE (or THREADS_PAGES) to a public Threads profile');

  test('extracts posts with complete fields from a public profile', async () => {
    const target = normalizePageUrl(pageInput!);
    const browser = new BrowserManager({ headless: true });
    try {
      const crawler = new PageCrawler(browser);
      const result = await crawler.crawlProfile(target, { maxPosts: 10, maxScrolls: 3, navTimeoutMs: 60_000 });
      console.log(`${result.status}: ${result.message}`);
      expect(['SUCCESS', 'LOGIN_WALL']).toContain(result.status);
      expect(result.posts.length).toBeGreaterThan(0);
      for (const p of result.posts) {
        expect(p.postId).toMatch(/^\d+$/);
        expect(p.postUrl).toMatch(/^https:\/\/www\.threads\.com\/@[^/]+\/post\/[\w-]+$/);
        expect(p.authorUsername).toBe(target.username);
        expect(p.postedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
        expect(['IMAGE', 'VIDEO', 'MIXED', 'TEXT']).toContain(p.mediaType);
        for (const m of p.media) if (m.url) expect(m.url).toMatch(/^https:\/\//);
      }
      const withMedia = result.posts.find((p) => p.media.length > 0);
      if (withMedia) {
        const single = await crawler.fetchPost(withMedia.postUrl, target.username, 60_000);
        expect(single.status).toBe('OK');
        expect(single.post?.media.length).toBe(withMedia.media.length);
      }
    } finally {
      await browser.close();
    }
  });
});
