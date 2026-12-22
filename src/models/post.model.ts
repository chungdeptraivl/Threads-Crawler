export type MediaType = 'IMAGE' | 'VIDEO' | 'MIXED' | 'TEXT';

export type MediaKind = 'IMAGE' | 'VIDEO';

/**
 * COMPLETE      – all data and (if Drive is enabled) all media are stored.
 * INCOMPLETE    – some data or media is missing (e.g. no direct video URL yet); retried next run.
 * MEDIA_ERROR   – downloading/uploading media failed; retried next run.
 */
export type CrawlStatus = 'COMPLETE' | 'INCOMPLETE' | 'MEDIA_ERROR';

export interface MediaItem {
  /** Position in the post as displayed (0-based). */
  index: number;
  kind: MediaKind;
  /** Best available direct URL, or null if the platform did not expose one (e.g. video without a direct URL). */
  url: string | null;
  width: number | null;
  height: number | null;
}

/** A post as extracted from Threads (crawler output, storage-agnostic). */
export interface ExtractedPost {
  postId: string;
  /** Shortcode used in the post URL. */
  code: string;
  authorUsername: string;
  postUrl: string;
  /** Caption exactly as published (line breaks and emoji preserved). Empty string if none. */
  caption: string;
  mediaType: MediaType;
  media: MediaItem[];
  /** ISO-8601 UTC. */
  postedAt: string | null;
  isPinned: boolean;
}

/** One row of the POSTS sheet. */
export interface PostRecord {
  postId: string;
  pageUsername: string;
  authorUsername: string;
  postUrl: string;
  caption: string;
  mediaType: MediaType | '';
  mediaCount: number;
  mediaUrls: string[];
  driveMediaUrls: string[];
  postedAt: string;
  crawledAt: string;
  crawlStatus: CrawlStatus | '';
  errorMessage: string;
}

/** A POSTS row together with its 1-based sheet row number. */
export interface StoredPost {
  record: PostRecord;
  rowNumber: number;
}
