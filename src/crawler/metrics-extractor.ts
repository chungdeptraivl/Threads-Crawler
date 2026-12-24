import type { PostMetrics } from '../models/metrics.model.js';
import { getNumber, getRecord, getString, isRecord, type JsonRecord } from './json-helpers.js';
import { findPostNodes } from './post-extractor.js';

/** "27 views" → 27, "2.1K views" → 2100, "1,234 views" → 1234. Null when the text is anything else. */
export function parseViews(text: string): number | null {
  const m = /^\s*([\d.,]+)\s*([KMB])?\s+views?\s*$/i.exec(text);
  if (!m?.[1]) return null;
  const n = Number(m[1].replace(/,/g, ''));
  const unit = { K: 1e3, M: 1e6, B: 1e9 }[(m[2] ?? '').toUpperCase()] ?? 1;
  return Number.isFinite(n) ? Math.round(n * unit) : null;
}

function countsOf(raw: JsonRecord): PostMetrics {
  const info = getRecord(raw, 'text_post_app_info') ?? {};
  // Threads sends null for "no shares yet" while the other counters are present.
  const count = (v: number | undefined): number => v ?? 0;
  return {
    views: null, // only shown as text on the post page
    likes: raw.like_and_view_counts_disabled === true ? null : count(getNumber(raw, 'like_count')),
    replies: count(getNumber(info, 'direct_reply_count')),
    reposts: count(getNumber(info, 'repost_count')),
    quotes: count(getNumber(info, 'quote_count')),
    shares: count(getNumber(info, 'reshare_count')),
  };
}

/** Counters of the post with this shortcode (a post page also embeds replies and unrelated posts). */
export function extractPostMetrics(docs: unknown[], code: string): PostMetrics | null {
  for (const doc of docs) {
    const node = findPostNodes(doc).find((n) => getString(n, 'code') === code);
    if (node) return countsOf(node);
  }
  return null;
}

/** Follower count of `username` in a profile page's data. */
export function extractFollowers(docs: unknown[], username: string): number | null {
  const stack: unknown[] = [...docs];
  while (stack.length > 0) {
    const node = stack.pop();
    if (Array.isArray(node)) stack.push(...(node as unknown[]));
    else if (isRecord(node)) {
      const followers = getNumber(node, 'follower_count');
      if (followers !== undefined && getString(node, 'username')?.toLowerCase() === username.toLowerCase()) return followers;
      stack.push(...Object.values(node));
    }
  }
  return null;
}
