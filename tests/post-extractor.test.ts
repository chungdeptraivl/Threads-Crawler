import { describe, expect, it } from 'vitest';
import {
  extractHasNextPage,
  extractPostsFromDocuments,
  extractPostsFromText,
  parsePayload,
} from '../src/crawler/post-extractor.js';
import { classifyMediaType, extractMedia, pickBestImage } from '../src/crawler/media-extractor.js';
import {
  CAPTION_WITH_FORMATTING,
  graphqlFeed,
  mixedPinnedPost,
  otherAuthorPost,
  quotingPost,
  singleImagePost,
  singleVideoPost,
  ssrIsland,
  textPost,
  videoWithoutUrlPost,
} from './fixtures/threads-payloads.js';

describe('post-extractor', () => {
  const feed = graphqlFeed(
    [mixedPinnedPost, singleImagePost, singleVideoPost, textPost, videoWithoutUrlPost, quotingPost, otherAuthorPost],
    true,
  );

  it('extracts posts in feed order and filters other authors', () => {
    const posts = extractPostsFromDocuments([feed], 'oaao.studio');
    expect(posts.map((p) => p.code)).toEqual(['DhNu-GDH2uf', 'DhKUZ0cnzgJ', 'DhKOmT3ksr_', 'DhKFqi7kiS6', 'DhKDb8ZGFJy', 'DhJ_a5BkhcL']);
  });

  it('keeps the caption byte-for-byte (line breaks, emoji, leading "=")', () => {
    const [p] = extractPostsFromDocuments([feed], 'oaao.studio');
    expect(p!.caption).toBe(CAPTION_WITH_FORMATTING);
  });

  it('builds id, url, author, posted_at and pinned flag', () => {
    const [p] = extractPostsFromDocuments([feed], 'oaao.studio');
    expect(p).toMatchObject({
      postId: '4057105416572595103',
      authorUsername: 'oaao.studio',
      postUrl: 'https://www.threads.com/@oaao.studio/post/DhNu-GDH2uf',
      postedAt: new Date(1797864676 * 1000).toISOString(),
      isPinned: true,
    });
  });

  it('classifies IMAGE / VIDEO / MIXED / TEXT', () => {
    const byCode = new Map(extractPostsFromDocuments([feed], 'oaao.studio').map((p) => [p.code, p]));
    expect(byCode.get('DhNu-GDH2uf')!.mediaType).toBe('MIXED');
    expect(byCode.get('DhKUZ0cnzgJ')!.mediaType).toBe('IMAGE');
    expect(byCode.get('DhKOmT3ksr_')!.mediaType).toBe('VIDEO');
    expect(byCode.get('DhKFqi7kiS6')!.mediaType).toBe('TEXT');
    expect(byCode.get('DhKFqi7kiS6')!.media).toEqual([]);
  });

  it('returns carousel media in display order with the best URLs', () => {
    const [p] = extractPostsFromDocuments([feed], 'oaao.studio');
    expect(p!.media.map((m) => [m.index, m.kind])).toEqual([
      [0, 'IMAGE'],
      [1, 'IMAGE'],
      [2, 'VIDEO'],
    ]);
    expect(p!.media[0]!.url).toContain('a_full.jpg');
    expect(p!.media[1]!.url).toContain('b_full.jpg');
    expect(p!.media[2]!.url).toContain('c_720.mp4');
  });

  it('never uses a thumbnail as a video URL', () => {
    const p = extractPostsFromDocuments([feed], 'oaao.studio').find((x) => x.code === 'DhKDb8ZGFJy')!;
    expect(p.mediaType).toBe('VIDEO');
    expect(p.media[0]!.url).toBeNull();
  });

  it('does not extract quoted posts and falls back to text fragments for the caption', () => {
    const all = extractPostsFromDocuments([feed]);
    expect(all.some((p) => p.code === 'QuotedCode1')).toBe(false);
    expect(all.find((p) => p.code === 'DhJ_a5BkhcL')!.caption).toBe('Xem bài này @someone');
  });

  it('finds posts inside deeply nested SSR data islands', () => {
    const posts = extractPostsFromDocuments([ssrIsland([mixedPinnedPost, singleImagePost])], 'oaao.studio');
    expect(posts.map((p) => p.code)).toEqual(['DhNu-GDH2uf', 'DhKUZ0cnzgJ']);
  });

  it('de-duplicates the same post across documents', () => {
    const posts = extractPostsFromDocuments([graphqlFeed([singleImagePost], true), graphqlFeed([singleImagePost], false)]);
    expect(posts).toHaveLength(1);
  });

  it('reads page_info.has_next_page', () => {
    expect(extractHasNextPage([graphqlFeed([singleImagePost], true)])).toBe(true);
    expect(extractHasNextPage([graphqlFeed([singleImagePost], false)])).toBe(false);
    expect(extractHasNextPage([{ data: {} }])).toBeUndefined();
  });

  it('parses prefixed and multi-document payloads', () => {
    const a = JSON.stringify(graphqlFeed([singleImagePost], true));
    const b = JSON.stringify(graphqlFeed([textPost], false));
    expect(parsePayload(`for (;;);${a}`)).toHaveLength(1);
    expect(parsePayload(`${a}\n${b}\n`)).toHaveLength(2);
    expect(extractPostsFromText(`${a}\n${b}`).map((p) => p.code)).toEqual(['DhKUZ0cnzgJ', 'DhKFqi7kiS6']);
    expect(parsePayload('not json')).toEqual([]);
  });
});

describe('media-extractor', () => {
  it('prefers the original aspect ratio over a larger square crop', () => {
    const best = pickBestImage({
      original_width: 640,
      original_height: 1136,
      image_versions2: {
        candidates: [
          { url: 'https://x.test/sq.jpg', width: 1080, height: 1080 },
          { url: 'https://x.test/orig.jpg', width: 640, height: 1136 },
        ],
      },
    });
    expect(best?.url).toBe('https://x.test/orig.jpg');
  });

  it('infers the kind when media_type is unknown', () => {
    expect(extractMedia({ media_type: 99, video_versions: [{ url: 'https://x.test/v.mp4', width: 1, height: 1 }] })[0]!.kind).toBe('VIDEO');
    expect(extractMedia({ media_type: 99 })).toEqual([]);
  });

  it('classifies media sets', () => {
    expect(classifyMediaType([])).toBe('TEXT');
    expect(classifyMediaType([{ kind: 'IMAGE' }, { kind: 'IMAGE' }])).toBe('IMAGE');
    expect(classifyMediaType([{ kind: 'VIDEO' }])).toBe('VIDEO');
    expect(classifyMediaType([{ kind: 'IMAGE' }, { kind: 'VIDEO' }])).toBe('MIXED');
  });
});
