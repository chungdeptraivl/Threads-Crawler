/**
 * Centralised constants. Everything that depends on Threads' page structure
 * (hosts, URL shapes, DOM markers, JSON field names) lives here so that a
 * change on Threads' side only needs to be fixed in one place.
 */

export const THREADS = {
  /** Canonical host. threads.net redirects here. */
  canonicalOrigin: 'https://www.threads.com',
  hosts: ['threads.com', 'www.threads.com', 'threads.net', 'www.threads.net'] as const,
  /** Username rules used by Threads/Instagram. */
  usernamePattern: /^[A-Za-z0-9._]{1,30}$/,
  /** Shortcode of a post in /@user/post/<code>. */
  postCodePattern: /^[A-Za-z0-9_-]{5,}$/,
} as const;

/**
 * Markers used to understand what state a loaded Threads page is in.
 * Content itself is read from structured JSON, not from the DOM.
 */
export const THREADS_PAGE_MARKERS = {
  /** URL path prefix Threads redirects to when login is required (or the profile does not exist). */
  loginPathPrefix: '/login',
  /** Embedded data islands that contain server-rendered post data. */
  embeddedJsonSelector: 'script[type="application/json"]',
  /** Network responses that carry paginated post data. */
  graphqlUrlFragment: '/graphql',
  /** Substring every payload containing post objects has (cheap pre-filter before JSON parsing). */
  postPayloadMarker: '"taken_at"',
  /** Modal dialogs (the "Say more with Threads" sign-up prompt is one). */
  dialogSelector: '[role="dialog"]',
  /** Inline prompt at the end of a public feed when more posts need login (browser locale is en-US). */
  loginToSeeMoreText: /log in to see more/i,
  /** The view counter of a post page, e.g. "2.1K views" (browser locale is en-US). */
  viewsText: /^\s*[\d.,]+\s*[KMB]?\s+views?\s*$/i,
  /** Links to individual posts – used only for structure-change detection. */
  postLinkSelector: 'a[href*="/post/"]',
} as const;

/** Raw Threads `media_type` values seen in the JSON payloads. */
export const RAW_MEDIA_TYPE = {
  IMAGE: 1,
  VIDEO: 2,
  CAROUSEL: 8,
  TEXT: 19,
} as const;

export const SHEET_NAMES = {
  posts: 'POSTS',
  config: 'CONFIG',
  logs: 'LOGS',
  metrics: 'METRICS',
} as const;

export const POSTS_HEADERS = [
  'POST_ID',
  'PAGE_USERNAME',
  'AUTHOR_USERNAME',
  'POST_URL',
  'CAPTION',
  'MEDIA_TYPE',
  'MEDIA_COUNT',
  'MEDIA_URLS',
  'DRIVE_MEDIA_URLS',
  'POSTED_AT',
  'CRAWLED_AT',
  'CRAWL_STATUS',
  'ERROR_MESSAGE',
] as const;

export const CONFIG_HEADERS = [
  'PAGE_URL',
  'PAGE_USERNAME',
  'STATUS',
  'LAST_CRAWLED_AT',
  'TOTAL_POSTS',
  'LAST_CRAWL_STATUS',
] as const;

export const LOGS_HEADERS = [
  'TIMESTAMP',
  'PAGE_URL',
  'ACTION',
  'POSTS_FOUND',
  'POSTS_NEW',
  'POSTS_UPDATED',
  'POSTS_SKIPPED',
  'ERRORS',
  'EXECUTION_STATUS',
] as const;

export const METRICS_HEADERS = [
  'CAPTURED_AT',
  'PLATFORM',
  'KIND',
  'POST_ID',
  'PAGE_USERNAME',
  'VIEWS',
  'LIKES',
  'REPLIES',
  'REPOSTS',
  'QUOTES',
  'SHARES',
  'FOLLOWERS',
] as const;

export const METRICS = {
  /** Posts measured per run (about 5 seconds each, a few at a time). */
  maxPostsPerRun: 60,
  concurrency: 3,
  /** How many of the latest rows are read to know when each post was last measured. */
  recentRows: 6_000,
} as const;

/** Google Sheets hard limit is 50,000 characters per cell. Keep a margin. */
export const SHEETS_MAX_CELL_CHARS = 49_000;

export const DRIVE = {
  rootFolderName: 'ThreadsCrawler',
  folderMimeType: 'application/vnd.google-apps.folder',
} as const;

export const GOOGLE_SCOPES = {
  sheets: 'https://www.googleapis.com/auth/spreadsheets',
  drive: 'https://www.googleapis.com/auth/drive',
} as const;

export const BROWSER_DEFAULTS = {
  userAgent:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  locale: 'en-US',
  viewport: { width: 1280, height: 900 },
  /** Wait after navigation for client-side data requests to settle. */
  settleMs: 4_000,
  /** Wait after each scroll step for new data to arrive. */
  scrollWaitMs: 2_500,
  scrollStepPx: 3_000,
} as const;

export const MEDIA_DOWNLOAD = {
  timeoutMs: 120_000,
  /** Refuse to store unexpectedly huge files (protects CI disk/memory and Drive). */
  maxBytes: 500 * 1024 * 1024,
} as const;
