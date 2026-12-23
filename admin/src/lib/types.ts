// Shared (client-safe) types.

export type MediaKind = 'image' | 'video';

export interface MediaFile {
  index: number;
  kind: MediaKind;
  /** Google Drive file id of the stored copy (null if not stored on Drive yet). */
  driveId: string | null;
  /** Original Threads CDN URL (expires after a few days). */
  sourceUrl: string | null;
}

export type PublishStatus = '' | 'PROCESSING' | 'PUBLISHED' | 'ERROR';

export interface PostContent {
  postId: string;
  category: string;
  productName: string;
  tags: string[];
  targetAudience: string;
  sellingPoints: string[];
  price: string;
  caption: string;
  topicTag: string;
  cta: string;
  bestTime: string;
  score: number | null;
  scoreReason: string;
  tips: string[];
  aiModel: string;
  analyzedAt: string;
  publishStatus: PublishStatus;
  publishState: string;
  publishMedia: string[];
  threadsMediaId: string;
  threadsPermalink: string;
  publishedAt: string;
  publishError: string;
  /** '' = in the auto-post queue, SKIP = excluded by the user, FAILED = auto-post failed (excluded until retried). */
  queue: QueueFlag;
  /** Instagram cross-post: feed post status, its state machine, link, time, error, and story result. */
  igStatus: PublishStatus;
  igState: string;
  igPermalink: string;
  igPublishedAt: string;
  igError: string;
  igStory: StoryStatus;
  /** Instagram highlight ids (see lib/highlights.ts) this product belongs to. */
  highlights: string[];
  /** When the last story for this post was published. */
  igStoryAt: string;
  /** When the owner moved this product to the trash ('' = not deleted). */
  deletedAt: string;
}

/** '' = not posted, PUBLISHED = every story frame posted, PARTIAL = some, ERROR = none, PROCESSING = in progress. */
export type StoryStatus = '' | 'PROCESSING' | 'PUBLISHED' | 'PARTIAL' | 'ERROR';

export interface InstagramConnection {
  configured: boolean;
  connected: boolean;
  username: string;
  expiresAt: string;
  autoFeed: boolean;
  autoStory: boolean;
}

export const IG_CAPTION_LIMIT = 2200;
export const IG_CAROUSEL_MAX = 10;
export const IG_STORY_MAX = 3;

export type QueueFlag = '' | 'SKIP' | 'FAILED';

export interface PublishLogEntry {
  timestamp: string;
  postId: string;
  pageUsername: string;
  source: 'AUTO' | 'MANUAL';
  slot: string;
  status: 'PUBLISHED' | 'ERROR';
  permalink: string;
  category: string;
  message: string;
}

export interface Post {
  postId: string;
  pageUsername: string;
  authorUsername: string;
  postUrl: string;
  caption: string;
  mediaType: string;
  mediaCount: number;
  media: MediaFile[];
  postedAt: string;
  crawledAt: string;
  crawlStatus: string;
  content: PostContent | null;
}

export interface ThreadsConnection {
  configured: boolean;
  connected: boolean;
  username: string;
  expiresAt: string;
}

export const THREADS_TEXT_LIMIT = 500;
export const THREADS_CAROUSEL_MAX = 20;

/**
 * Threads counts text in characters, but emoji count as their UTF-8 byte length.
 * Counting that way keeps us on the safe side of the 500 limit.
 */
export function threadsTextLength(text: string): number {
  let n = 0;
  for (const ch of text) {
    n += /\p{Extended_Pictographic}/u.test(ch) ? new TextEncoder().encode(ch).length : 1;
  }
  return n;
}

export function emptyContent(postId: string): PostContent {
  return {
    postId,
    category: '',
    productName: '',
    tags: [],
    targetAudience: '',
    sellingPoints: [],
    price: '',
    caption: '',
    topicTag: '',
    cta: '',
    bestTime: '',
    score: null,
    scoreReason: '',
    tips: [],
    aiModel: '',
    analyzedAt: '',
    publishStatus: '',
    publishState: '',
    publishMedia: [],
    threadsMediaId: '',
    threadsPermalink: '',
    publishedAt: '',
    publishError: '',
    queue: '',
    igStatus: '',
    igState: '',
    igPermalink: '',
    igPublishedAt: '',
    igError: '',
    igStory: '',
    highlights: [],
    igStoryAt: '',
    deletedAt: '',
  };
}

/** PAGE_USERNAME of products added by hand (Threads usernames cannot contain "-", so it never clashes). */
export const MANUAL_PAGE = 'tu-them';
export const MANUAL_MEDIA_MAX = 10;

export const pageLabel = (page: string): string => (page === MANUAL_PAGE ? 'Tự thêm' : `@${page}`);
