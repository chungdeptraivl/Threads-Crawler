/**
 * One row of the METRICS sheet: the public numbers of a post or a page at one moment.
 * OWN_* is the account the admin publishes to; SHOP_* are the crawled source shops.
 * An OWN_POST keeps the POST_ID of the source post it was made from.
 * The admin reads this sheet (admin/src/lib/metrics.ts): keep the columns in step.
 */
export type MetricKind = 'OWN_POST' | 'SHOP_POST' | 'OWN_PAGE' | 'SHOP_PAGE';

export interface MetricSnapshot {
  capturedAt: string;
  platform: 'THREADS' | 'INSTAGRAM';
  kind: MetricKind;
  postId: string;
  pageUsername: string;
  /** null = not shown by the platform (never stored as 0). */
  views: number | null;
  likes: number | null;
  replies: number | null;
  reposts: number | null;
  quotes: number | null;
  shares: number | null;
  followers: number | null;
}

/** A post whose numbers can be read. */
export interface MetricTarget {
  kind: 'OWN_POST' | 'SHOP_POST';
  postId: string;
  pageUsername: string;
  url: string;
  postedAt: string;
}

export type PostMetrics = Pick<MetricSnapshot, 'views' | 'likes' | 'replies' | 'reposts' | 'quotes' | 'shares'>;

export const NO_METRICS: PostMetrics = { views: null, likes: null, replies: null, reposts: null, quotes: null, shares: null };
