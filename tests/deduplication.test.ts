import { describe, expect, it } from 'vitest';
import {
  IncrementalStopTracker,
  PostIndex,
  buildRecord,
  decide,
  isComplete,
  missingParts,
} from '../src/services/deduplication.service.js';
import type { ExtractedPost, PostRecord } from '../src/models/post.model.js';

const NOW = '2026-12-22T10:00:00.000Z';

function extracted(overrides: Partial<ExtractedPost> = {}): ExtractedPost {
  return {
    postId: '100',
    code: 'AbCdEf1',
    authorUsername: 'oaao.studio',
    postUrl: 'https://www.threads.com/@oaao.studio/post/AbCdEf1',
    caption: 'Hello\nworld 🫠',
    mediaType: 'MIXED',
    media: [
      { index: 0, kind: 'IMAGE', url: 'https://cdn.test/1.jpg', width: 1, height: 1 },
      { index: 1, kind: 'VIDEO', url: 'https://cdn.test/2.mp4', width: 1, height: 1 },
    ],
    postedAt: '2026-12-20T00:00:00.000Z',
    isPinned: false,
    ...overrides,
  };
}

function record(overrides: Partial<PostRecord> = {}): PostRecord {
  return { ...buildRecord({ pageUsername: 'oaao.studio', post: extracted(), crawledAt: NOW, driveEnabled: false }), ...overrides };
}

describe('decide (spec §4.4)', () => {
  it('CASE 1: unknown post → NEW', () => {
    expect(decide(extracted(), new PostIndex(), false).action).toBe('NEW');
  });

  it('CASE 2: known & complete → SKIP', () => {
    const index = new PostIndex([{ record: record(), rowNumber: 2 }]);
    const d = decide(extracted(), index, false);
    expect(d.action).toBe('SKIP');
    expect(d.existing?.rowNumber).toBe(2);
  });

  it('CASE 3: known but media missing → UPDATE', () => {
    const index = new PostIndex([{ record: record({ mediaUrls: ['https://cdn.test/1.jpg'], crawlStatus: 'INCOMPLETE' }), rowNumber: 5 }]);
    const d = decide(extracted(), index, false);
    expect(d.action).toBe('UPDATE');
    expect(d.reasons).toContain('media urls');
  });

  it('CASE 3 with Drive: Drive copies missing → UPDATE', () => {
    const index = new PostIndex([{ record: record(), rowNumber: 5 }]);
    expect(decide(extracted(), index, true).reasons).toContain('drive media');
  });

  it('CASE 4: caption or info missing → UPDATE', () => {
    const index = new PostIndex([{ record: record({ caption: '', postedAt: '' }), rowNumber: 3 }]);
    const d = decide(extracted(), index, false);
    expect(d.action).toBe('UPDATE');
    expect(d.reasons).toEqual(expect.arrayContaining(['posted at', 'caption']));
  });

  it('CASE 5: previous media error → UPDATE (retry)', () => {
    const index = new PostIndex([{ record: record({ crawlStatus: 'MEDIA_ERROR' }), rowNumber: 3 }]);
    expect(decide(extracted(), index, false).action).toBe('UPDATE');
  });

  it('falls back to the normalised URL when the stored row has no post id', () => {
    const index = new PostIndex([
      { record: record({ postId: '', postUrl: 'https://threads.net/@OAAO.studio/post/AbCdEf1/' }), rowNumber: 9 },
    ]);
    expect(decide(extracted(), index, false).existing?.rowNumber).toBe(9);
  });

  it('a TEXT post with no caption is still complete', () => {
    const r = buildRecord({ pageUsername: 'p', post: extracted({ mediaType: 'TEXT', media: [], caption: '' }), crawledAt: NOW, driveEnabled: true });
    expect(r.crawlStatus).toBe('COMPLETE');
    expect(isComplete(r, true)).toBe(true);
  });
});

describe('buildRecord', () => {
  it('stores source URLs in display order, JSON-ready', () => {
    const r = buildRecord({ pageUsername: 'OAAO.studio', post: extracted(), crawledAt: NOW, driveEnabled: false });
    expect(r).toMatchObject({
      postId: '100',
      pageUsername: 'oaao.studio',
      mediaType: 'MIXED',
      mediaCount: 2,
      mediaUrls: ['https://cdn.test/1.jpg', 'https://cdn.test/2.mp4'],
      driveMediaUrls: [],
      crawlStatus: 'COMPLETE',
      errorMessage: '',
    });
  });

  it('marks a missing direct video URL as INCOMPLETE', () => {
    const post = extracted({ media: [{ index: 0, kind: 'VIDEO', url: null, width: null, height: null }], mediaType: 'VIDEO' });
    const r = buildRecord({ pageUsername: 'p', post, crawledAt: NOW, driveEnabled: false });
    expect(r.crawlStatus).toBe('INCOMPLETE');
    expect(r.errorMessage).toContain('VIDEO #1');
    expect(missingParts(r, false)).toContain('media urls');
  });

  it('marks Drive failures as MEDIA_ERROR and keeps successful Drive links', () => {
    const r = buildRecord({
      pageUsername: 'p',
      post: extracted(),
      crawledAt: NOW,
      driveEnabled: true,
      mediaOutcome: { driveUrls: ['https://drive.test/1', ''], errors: ['VIDEO #2: HTTP 403 while downloading media'] },
    });
    expect(r.crawlStatus).toBe('MEDIA_ERROR');
    expect(r.driveMediaUrls).toEqual(['https://drive.test/1', '']);
    expect(r.errorMessage).toContain('HTTP 403');
  });

  it('never wipes stored data with empty incoming values', () => {
    const existing = record({ caption: 'old caption', driveMediaUrls: ['https://drive.test/1', 'https://drive.test/2'] });
    const r = buildRecord({
      pageUsername: 'p',
      post: extracted({ caption: '' }),
      existing,
      crawledAt: NOW,
      driveEnabled: true,
      mediaOutcome: { driveUrls: ['', ''], errors: [] },
    });
    expect(r.caption).toBe('old caption');
    expect(r.driveMediaUrls).toEqual(['https://drive.test/1', 'https://drive.test/2']);
    expect(r.crawlStatus).toBe('COMPLETE');
  });
});

describe('IncrementalStopTracker', () => {
  it('stops after N consecutive stored posts, ignoring pinned ones and resetting on new posts', () => {
    const t = new IncrementalStopTracker(3);
    t.observe({ isPinned: true }, false); // pinned new post: ignored
    t.observe({ isPinned: false }, true);
    t.observe({ isPinned: false }, true);
    t.observe({ isPinned: false }, false); // a new post breaks the streak
    expect(t.shouldStop).toBe(false);
    t.observe({ isPinned: false }, true);
    t.observe({ isPinned: true }, true);
    t.observe({ isPinned: false }, true);
    expect(t.shouldStop).toBe(false);
    t.observe({ isPinned: false }, true);
    expect(t.shouldStop).toBe(true);
  });
});

describe('PostIndex', () => {
  it('lists incomplete posts per page, oldest crawl first', () => {
    const index = new PostIndex([
      { record: record({ postId: '1', postUrl: 'https://www.threads.com/@oaao.studio/post/Code1x', crawlStatus: 'MEDIA_ERROR', crawledAt: '2026-12-21' }), rowNumber: 2 },
      { record: record({ postId: '2', postUrl: 'https://www.threads.com/@oaao.studio/post/Code2x', crawlStatus: 'COMPLETE' }), rowNumber: 3 },
      { record: record({ postId: '3', postUrl: 'https://www.threads.com/@oaao.studio/post/Code3x', crawlStatus: 'INCOMPLETE', crawledAt: '2026-12-20' }), rowNumber: 4 },
      { record: record({ postId: '4', postUrl: 'https://www.threads.com/@oaao.studio/post/Code4x', pageUsername: 'other', crawlStatus: 'INCOMPLETE' }), rowNumber: 5 },
    ]);
    expect(index.incompleteForPage('OAAO.studio', false).map((s) => s.record.postId)).toEqual(['3', '1']);
    expect(index.countForPage('oaao.studio')).toBe(3);
  });
});
