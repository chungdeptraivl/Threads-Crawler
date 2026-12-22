export type PageStatus = 'ACTIVE' | 'INACTIVE';

/**
 * Result of crawling one Threads page.
 *  SUCCESS            – crawl finished normally (end of feed, limit, or incremental stop).
 *  LOGIN_WALL         – posts were collected but Threads required login to load more; stopped safely.
 *  LOGIN_REQUIRED     – Threads redirected to the login page (private / non-existent profile, or login needed).
 *  NO_POSTS           – the profile loaded but has no posts.
 *  STRUCTURE_CHANGED  – the page shows posts but the extractor could not parse them (maintenance needed).
 *  ERROR              – unexpected failure (network, timeout, storage...).
 */
export type PageCrawlStatus =
  | 'SUCCESS'
  | 'LOGIN_WALL'
  | 'LOGIN_REQUIRED'
  | 'NO_POSTS'
  | 'STRUCTURE_CHANGED'
  | 'ERROR';

export interface PageConfig {
  pageUrl: string;
  username: string;
  status: PageStatus;
  lastCrawledAt: string;
  totalPosts: number;
  lastCrawlStatus: string;
  /** 1-based row in the CONFIG sheet. */
  rowNumber: number;
}

export interface PageRunSummary {
  pageUrl: string;
  username: string;
  status: PageCrawlStatus;
  postsFound: number;
  postsNew: number;
  postsUpdated: number;
  postsSkipped: number;
  errors: string[];
  message: string;
}
