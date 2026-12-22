import type { CrawlStatus, ExtractedPost, PostRecord, StoredPost } from '../models/post.model.js';
import { normalizePostUrl } from '../utils/url-normalizer.js';

/**
 * Deduplication rules (spec §4.4):
 *  CASE 1 – unknown post                  → NEW (insert one row)
 *  CASE 2 – known and complete            → SKIP (no new row, no media re-download)
 *  CASE 3 – known, media missing          → UPDATE (fetch missing media, update the same row)
 *  CASE 4 – known, caption/info missing   → UPDATE
 *  CASE 5 – media error last time         → status MEDIA_ERROR is "not complete" → UPDATE (retry)
 * Key: post_id; fallback: normalised post URL.
 */

export type DedupAction = 'NEW' | 'SKIP' | 'UPDATE';

export interface DedupDecision {
  action: DedupAction;
  existing?: StoredPost;
  /** Why an UPDATE is needed (empty for NEW/SKIP). */
  reasons: string[];
}

export function urlKey(url: string): string | null {
  const n = normalizePostUrl(url);
  return n ? `url:${n.toLowerCase()}` : null;
}

/** In-memory index of the POSTS sheet, by post id and by normalised URL. */
export class PostIndex {
  private readonly byId = new Map<string, StoredPost>();
  private readonly byUrl = new Map<string, StoredPost>();

  constructor(stored: StoredPost[] = []) {
    for (const s of stored) this.put(s);
  }

  put(stored: StoredPost): void {
    if (stored.record.postId) this.byId.set(stored.record.postId, stored);
    const k = urlKey(stored.record.postUrl);
    if (k) this.byUrl.set(k, stored);
  }

  find(post: Pick<ExtractedPost, 'postId' | 'postUrl'>): StoredPost | undefined {
    if (post.postId) {
      const hit = this.byId.get(post.postId);
      if (hit) return hit;
    }
    const k = urlKey(post.postUrl);
    return k ? this.byUrl.get(k) : undefined;
  }

  all(): StoredPost[] {
    const unique = new Set<StoredPost>([...this.byId.values(), ...this.byUrl.values()]);
    return [...unique];
  }

  countForPage(pageUsername: string): number {
    const u = pageUsername.toLowerCase();
    return this.all().filter((s) => s.record.pageUsername.toLowerCase() === u).length;
  }

  /** Stored posts of a page that still need work, oldest crawl first. */
  incompleteForPage(pageUsername: string, driveEnabled: boolean): StoredPost[] {
    const u = pageUsername.toLowerCase();
    return this.all()
      .filter((s) => s.record.pageUsername.toLowerCase() === u && missingParts(s.record, driveEnabled).length > 0)
      .sort((a, b) => a.record.crawledAt.localeCompare(b.record.crawledAt));
  }
}

/** Lists what is missing from a stored record. Empty array = complete. */
export function missingParts(r: PostRecord, driveEnabled: boolean): string[] {
  const missing: string[] = [];
  if (r.crawlStatus !== 'COMPLETE') missing.push(`status ${r.crawlStatus || 'empty'}`);
  if (!r.postId) missing.push('post id');
  if (!r.postUrl) missing.push('post url');
  if (!r.authorUsername) missing.push('author');
  if (!r.postedAt) missing.push('posted at');
  if (!r.mediaType) missing.push('media type');
  if (r.mediaType && r.mediaType !== 'TEXT') {
    const sourceCount = r.mediaUrls.filter(Boolean).length;
    const driveCount = r.driveMediaUrls.filter(Boolean).length;
    if (r.mediaCount <= 0) missing.push('media count');
    if (driveEnabled) {
      // With Drive, the stored copies are what matters (source URLs expire anyway).
      if (driveCount < r.mediaCount) missing.push('drive media');
    } else if (sourceCount < r.mediaCount) {
      missing.push('media urls');
    }
  }
  return missing;
}

export function isComplete(r: PostRecord, driveEnabled: boolean): boolean {
  return missingParts(r, driveEnabled).length === 0;
}

export function decide(incoming: ExtractedPost, index: PostIndex, driveEnabled: boolean): DedupDecision {
  const existing = index.find(incoming);
  if (!existing) return { action: 'NEW', reasons: [] };

  const reasons = missingParts(existing.record, driveEnabled);
  if (!existing.record.caption && incoming.caption) reasons.push('caption');
  if (incoming.media.length > existing.record.mediaCount) reasons.push('new media');
  return reasons.length === 0 ? { action: 'SKIP', existing, reasons } : { action: 'UPDATE', existing, reasons };
}

export interface MediaStoreOutcome {
  driveUrls: string[];
  errors: string[];
}

/**
 * Builds the row to write for a post. Never erases data that was already stored
 * (an empty incoming caption does not wipe a stored one; stored Drive links are kept).
 */
export function buildRecord(args: {
  pageUsername: string;
  post: ExtractedPost;
  existing?: PostRecord;
  crawledAt: string;
  driveEnabled: boolean;
  /** Result of storing media on Drive (only when Drive is enabled). */
  mediaOutcome?: MediaStoreOutcome;
  /** Errors not related to Drive (e.g. extractor warnings). */
  extraErrors?: string[];
}): PostRecord {
  const { post, existing, driveEnabled, mediaOutcome } = args;
  const errors: string[] = [...(args.extraErrors ?? [])];

  const mediaUrls = post.media.map((m) => m.url ?? '');
  for (const m of post.media) {
    if (!m.url && !mediaOutcome?.driveUrls[m.index]) {
      errors.push(`${m.kind} #${m.index + 1}: Threads did not provide a direct URL`);
    }
  }

  let driveMediaUrls: string[] = [];
  if (driveEnabled) {
    driveMediaUrls = post.media.map((m, i) => mediaOutcome?.driveUrls[i] || existing?.driveMediaUrls[i] || '');
    for (const e of mediaOutcome?.errors ?? []) if (!errors.includes(e)) errors.push(e);
  }

  let status: CrawlStatus = 'COMPLETE';
  if (driveEnabled && post.media.length > 0 && driveMediaUrls.filter(Boolean).length < post.media.length) {
    status = 'MEDIA_ERROR';
  } else if (mediaUrls.some((u) => !u) && !(driveEnabled && driveMediaUrls.every(Boolean))) {
    status = 'INCOMPLETE';
  }

  return {
    postId: existing?.postId || post.postId,
    pageUsername: args.pageUsername.toLowerCase(),
    authorUsername: post.authorUsername || existing?.authorUsername || '',
    postUrl: post.postUrl || existing?.postUrl || '',
    caption: post.caption || existing?.caption || '',
    mediaType: post.mediaType,
    mediaCount: post.media.length,
    mediaUrls,
    driveMediaUrls,
    postedAt: post.postedAt || existing?.postedAt || '',
    crawledAt: args.crawledAt,
    crawlStatus: status,
    errorMessage: status === 'COMPLETE' ? '' : errors.join(' | '),
  };
}

/**
 * Incremental stop rule: once `threshold` consecutive (non-pinned) posts in feed
 * order are already stored and complete, older posts are assumed done.
 * Pinned posts are ignored because they sit on top regardless of age.
 */
export class IncrementalStopTracker {
  private consecutive = 0;

  constructor(private readonly threshold: number) {}

  observe(post: Pick<ExtractedPost, 'isPinned'>, completeAndStored: boolean): void {
    if (post.isPinned) return;
    this.consecutive = completeAndStored ? this.consecutive + 1 : 0;
  }

  get shouldStop(): boolean {
    return this.consecutive >= this.threshold;
  }
}
