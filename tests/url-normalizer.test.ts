import { describe, expect, it } from 'vitest';
import { buildPostUrl, extractPostCode, normalizePageUrl, normalizePostUrl } from '../src/utils/url-normalizer.js';

describe('normalizePageUrl', () => {
  it.each([
    'https://www.threads.net/@oaao.studio',
    'https://threads.net/@oaao.studio/',
    'https://www.threads.com/@OAAO.studio?hl=vi',
    'http://threads.com/@oaao.studio/replies',
    'www.threads.net/@oaao.studio',
    '@oaao.studio',
    'oaao.studio',
    '  https://www.threads.com/@oaao.studio  ',
  ])('normalises %s', (input) => {
    expect(normalizePageUrl(input)).toEqual({ url: 'https://www.threads.com/@oaao.studio', username: 'oaao.studio' });
  });

  it.each(['', 'https://instagram.com/@oaao.studio', 'https://www.threads.com/', 'https://www.threads.com/search', '@bad name!'])(
    'rejects %s',
    (input) => {
      expect(() => normalizePageUrl(input)).toThrow();
    },
  );
});

describe('normalizePostUrl', () => {
  it('normalises host, case of username, trailing parts and query', () => {
    const expected = 'https://www.threads.com/@oaao.studio/post/DhNu-GDH2uf';
    expect(normalizePostUrl('https://www.threads.net/@OAAO.studio/post/DhNu-GDH2uf/')).toBe(expected);
    expect(normalizePostUrl('https://threads.com/@oaao.studio/post/DhNu-GDH2uf/media?xmt=1')).toBe(expected);
    expect(buildPostUrl('OAAO.studio', 'DhNu-GDH2uf')).toBe(expected);
  });

  it('keeps the case of the shortcode (it is case-sensitive)', () => {
    expect(normalizePostUrl('https://www.threads.com/@a/post/AbCdEf')).toBe('https://www.threads.com/@a/post/AbCdEf');
  });

  it('returns null for non-post URLs', () => {
    expect(normalizePostUrl('https://www.threads.com/@oaao.studio')).toBeNull();
    expect(normalizePostUrl('https://example.com/@a/post/AbCdEf')).toBeNull();
    expect(normalizePostUrl('nonsense')).toBeNull();
  });

  it('extracts the shortcode', () => {
    expect(extractPostCode('https://www.threads.net/@a/post/DhKOmT3ksr_?x=1')).toBe('DhKOmT3ksr_');
    expect(extractPostCode('https://www.threads.net/@a')).toBeNull();
  });
});
