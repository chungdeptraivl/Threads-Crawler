import type { ExtractedPost } from '../models/post.model.js';
import { buildPostUrl, normalizePostUrl } from '../utils/url-normalizer.js';
import { THREADS } from '../config/constants.js';
import { getArray, getBoolean, getNumber, getRecord, getString, isRecord, type JsonRecord } from './json-helpers.js';
import { classifyMediaType, extractMedia } from './media-extractor.js';

/**
 * Threads ships post data as structured JSON (server-rendered data islands and
 * GraphQL responses). We read posts from that JSON instead of the visual DOM,
 * which is far more stable than CSS selectors. A "post node" is any object that
 * has a shortcode, a creation time and an author. Its exact location in the
 * payload is not assumed, so wrapper changes don't break extraction.
 */
export function isPostNode(v: unknown): v is JsonRecord {
  if (!isRecord(v)) return false;
  const code = getString(v, 'code');
  const user = getRecord(v, 'user');
  return (
    typeof code === 'string' &&
    THREADS.postCodePattern.test(code) &&
    getNumber(v, 'taken_at') !== undefined &&
    user !== undefined &&
    typeof getString(user, 'username') === 'string' &&
    (getString(v, 'pk') !== undefined || getString(v, 'id') !== undefined)
  );
}

/** Finds post nodes in document order. Does not descend into a post (skips quoted/reposted inner posts). */
export function findPostNodes(root: unknown, maxDepth = 200): JsonRecord[] {
  const out: JsonRecord[] = [];
  const stack: Array<{ node: unknown; depth: number }> = [{ node: root, depth: 0 }];
  while (stack.length > 0) {
    const { node, depth } = stack.pop()!;
    if (depth > maxDepth) continue;
    if (Array.isArray(node)) {
      for (let i = node.length - 1; i >= 0; i--) stack.push({ node: node[i], depth: depth + 1 });
    } else if (isRecord(node)) {
      if (isPostNode(node)) {
        out.push(node);
        continue;
      }
      const values = Object.values(node);
      for (let i = values.length - 1; i >= 0; i--) stack.push({ node: values[i], depth: depth + 1 });
    }
  }
  return out;
}

/**
 * Parses a payload that may be: plain JSON, JSON prefixed with "for (;;);",
 * or several JSON documents separated by newlines (streamed/deferred GraphQL).
 */
export function parsePayload(text: string): unknown[] {
  const cleaned = text.replace(/^\s*for\s*\(;;\);\s*/, '').trim();
  if (!cleaned) return [];
  try {
    return [JSON.parse(cleaned) as unknown];
  } catch {
    const docs: unknown[] = [];
    for (const line of cleaned.split(/\r?\n/)) {
      const l = line.trim();
      if (!l.startsWith('{') && !l.startsWith('[')) continue;
      try {
        docs.push(JSON.parse(l) as unknown);
      } catch {
        // ignore partial lines
      }
    }
    return docs;
  }
}

/** Exact caption text. Falls back to joining text fragments when `caption` is absent. */
export function extractCaption(raw: JsonRecord): string {
  const caption = getRecord(raw, 'caption');
  const text = caption ? getString(caption, 'text') : undefined;
  if (typeof text === 'string') return text;
  const fragments = getArray(getRecord(getRecord(raw, 'text_post_app_info') ?? {}, 'text_fragments') ?? {}, 'fragments');
  return fragments
    .filter(isRecord)
    .map((f) => getString(f, 'plaintext') ?? '')
    .join('');
}

export function toExtractedPost(raw: JsonRecord): ExtractedPost | null {
  const code = getString(raw, 'code');
  const user = getRecord(raw, 'user');
  const username = user ? getString(user, 'username') : undefined;
  const pk = getString(raw, 'pk') ?? getString(raw, 'id')?.split('_')[0];
  if (!code || !username || !pk) return null;

  const takenAt = getNumber(raw, 'taken_at');
  const media = extractMedia(raw);
  const permalink = getString(raw, 'permalink');
  const pinnedInfo = getRecord(getRecord(raw, 'text_post_app_info') ?? {}, 'pinned_post_info');

  return {
    postId: pk,
    code,
    authorUsername: username.toLowerCase(),
    postUrl: (permalink && normalizePostUrl(permalink)) || buildPostUrl(username, code),
    caption: extractCaption(raw),
    mediaType: classifyMediaType(media),
    media,
    postedAt: takenAt ? new Date(takenAt * 1000).toISOString() : null,
    isPinned: pinnedInfo ? getBoolean(pinnedInfo, 'is_pinned_to_profile') : false,
  };
}

/**
 * Extracts posts from parsed JSON documents, in order, de-duplicated by post id.
 * When `authorUsername` is given, only that author's posts are kept (a profile feed
 * may embed other people's posts, e.g. quoted content).
 */
export function extractPostsFromDocuments(docs: unknown[], authorUsername?: string): ExtractedPost[] {
  const seen = new Set<string>();
  const out: ExtractedPost[] = [];
  const author = authorUsername?.toLowerCase();
  for (const doc of docs) {
    for (const node of findPostNodes(doc)) {
      const post = toExtractedPost(node);
      if (!post || seen.has(post.postId)) continue;
      if (author && post.authorUsername !== author) continue;
      seen.add(post.postId);
      out.push(post);
    }
  }
  return out;
}

export function extractPostsFromText(text: string, authorUsername?: string): ExtractedPost[] {
  return extractPostsFromDocuments(parsePayload(text), authorUsername);
}

/**
 * Reads `page_info.has_next_page` of a profile feed payload, if present.
 * Returns undefined when the payload has no pagination info.
 */
export function extractHasNextPage(docs: unknown[]): boolean | undefined {
  let result: boolean | undefined;
  const visit = (node: unknown, depth: number): void => {
    if (depth > 60 || result !== undefined) return;
    if (Array.isArray(node)) {
      node.forEach((n) => visit(n, depth + 1));
    } else if (isRecord(node)) {
      const pageInfo = getRecord(node, 'page_info');
      if (pageInfo && Array.isArray(node.edges) && typeof pageInfo.has_next_page === 'boolean') {
        result = pageInfo.has_next_page;
        return;
      }
      if (isPostNode(node)) return;
      Object.values(node).forEach((n) => visit(n, depth + 1));
    }
  };
  docs.forEach((d) => visit(d, 0));
  return result;
}
