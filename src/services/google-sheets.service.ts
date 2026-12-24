import { google, type sheets_v4 } from 'googleapis';
import {
  CONFIG_HEADERS,
  LOGS_HEADERS,
  METRICS,
  METRICS_HEADERS,
  POSTS_HEADERS,
  SHEETS_MAX_CELL_CHARS,
  SHEET_NAMES,
} from '../config/constants.js';
import type { CrawlStatus, MediaType, PostRecord, StoredPost } from '../models/post.model.js';
import type { PageConfig, PageStatus } from '../models/page.model.js';
import type { MetricSnapshot, MetricTarget } from '../models/metrics.model.js';
import type { MetricsStore } from '../crawler/metrics-collector.js';
import { isTransientError, retry } from '../utils/retry.js';
import { errorMessage, logger } from '../utils/logger.js';
import { normalizePageUrl, normalizePostUrl } from '../utils/url-normalizer.js';
import type { GoogleAuthClient } from './google-auth.js';

// ---------------------------------------------------------------------------
// Storage interfaces (the crawler manager depends on these, not on Google APIs)
// ---------------------------------------------------------------------------

export interface PostStore {
  loadPosts(): Promise<StoredPost[]>;
  /** Inserts new records and updates existing ones. Returns the stored rows. */
  savePosts(changes: { inserts: PostRecord[]; updates: StoredPost[] }): Promise<StoredPost[]>;
}

export interface PageStore {
  /** Adds seed URLs that are not yet in CONFIG (as ACTIVE) and returns all configured pages. */
  syncPages(seedUrls: string[]): Promise<PageConfig[]>;
  updatePage(pageUrl: string, patch: Pick<PageConfig, 'lastCrawledAt' | 'totalPosts' | 'lastCrawlStatus'>): Promise<void>;
}

export interface LogEntry {
  timestamp: string;
  pageUrl: string;
  action: string;
  postsFound: number;
  postsNew: number;
  postsUpdated: number;
  postsSkipped: number;
  errors: string;
  executionStatus: string;
}

export interface RunLogStore {
  appendLogs(entries: LogEntry[]): Promise<void>;
}

// ---------------------------------------------------------------------------
// Row (de)serialisation – pure, unit-tested
// ---------------------------------------------------------------------------

type Cell = string | number;

export function truncateCell(value: string): string {
  return value.length > SHEETS_MAX_CELL_CHARS ? `${value.slice(0, SHEETS_MAX_CELL_CHARS)}…[truncated]` : value;
}

function cellString(row: unknown[], i: number): string {
  const v = row[i];
  if (v === undefined || v === null) return '';
  return typeof v === 'string' ? v : String(v);
}

function parseUrlList(value: string): string[] {
  if (!value.trim()) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    if (Array.isArray(parsed)) return parsed.filter((x): x is string => typeof x === 'string');
  } catch {
    // tolerate rows edited by hand: newline / comma separated
  }
  return value
    .split(/[\n,]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

const MEDIA_TYPES: readonly string[] = ['IMAGE', 'VIDEO', 'MIXED', 'TEXT'];
const CRAWL_STATUSES: readonly string[] = ['COMPLETE', 'INCOMPLETE', 'MEDIA_ERROR'];

export function rowToPostRecord(row: unknown[]): PostRecord {
  const mediaType = cellString(row, 5);
  const status = cellString(row, 11);
  const count = Number(cellString(row, 6));
  return {
    postId: cellString(row, 0).trim(),
    pageUsername: cellString(row, 1).trim(),
    authorUsername: cellString(row, 2).trim(),
    postUrl: cellString(row, 3).trim(),
    caption: cellString(row, 4),
    mediaType: MEDIA_TYPES.includes(mediaType) ? (mediaType as MediaType) : '',
    mediaCount: Number.isFinite(count) ? count : 0,
    mediaUrls: parseUrlList(cellString(row, 7)),
    driveMediaUrls: parseUrlList(cellString(row, 8)),
    postedAt: cellString(row, 9),
    crawledAt: cellString(row, 10),
    crawlStatus: CRAWL_STATUSES.includes(status) ? (status as CrawlStatus) : '',
    errorMessage: cellString(row, 12),
  };
}

export function postRecordToRow(r: PostRecord): Cell[] {
  return [
    r.postId,
    r.pageUsername,
    r.authorUsername,
    r.postUrl,
    truncateCell(r.caption),
    r.mediaType,
    r.mediaCount,
    truncateCell(JSON.stringify(r.mediaUrls)),
    truncateCell(JSON.stringify(r.driveMediaUrls)),
    r.postedAt,
    r.crawledAt,
    r.crawlStatus,
    truncateCell(r.errorMessage),
  ];
}

export function rowToPageConfig(row: unknown[], rowNumber: number): PageConfig | null {
  const rawUrl = cellString(row, 0).trim();
  if (!rawUrl) return null;
  let url = rawUrl;
  let username = cellString(row, 1).trim();
  try {
    const n = normalizePageUrl(rawUrl);
    url = n.url;
    username = username || n.username;
  } catch {
    // keep as-is; the crawler will report it as an invalid URL
  }
  const statusText = cellString(row, 2).trim().toUpperCase();
  const status: PageStatus = statusText === 'INACTIVE' ? 'INACTIVE' : statusText === 'ACTIVE' || statusText === '' ? 'ACTIVE' : 'INACTIVE';
  const total = Number(cellString(row, 4));
  return {
    pageUrl: url,
    username,
    status,
    lastCrawledAt: cellString(row, 3),
    totalPosts: Number.isFinite(total) ? total : 0,
    lastCrawlStatus: cellString(row, 5),
    rowNumber,
  };
}

export function metricToRow(m: MetricSnapshot): Cell[] {
  return [
    m.capturedAt,
    m.platform,
    m.kind,
    m.postId,
    m.pageUsername,
    m.views ?? '',
    m.likes ?? '',
    m.replies ?? '',
    m.reposts ?? '',
    m.quotes ?? '',
    m.shares ?? '',
    m.followers ?? '',
  ];
}

/** CONTENT rows (first row = headers) → posts published on the owner's Threads account. */
export function ownPostTargets(rows: unknown[][]): MetricTarget[] {
  const header = (rows[0] ?? []).map((h) => String(h));
  const at = (row: unknown[], name: string): string => (header.includes(name) ? cellString(row, header.indexOf(name)).trim() : '');
  const out: MetricTarget[] = [];
  for (const row of rows.slice(1)) {
    const url = at(row, 'THREADS_PERMALINK');
    const username = /\/@([^/]+)\/post\//.exec(url)?.[1];
    if (at(row, 'PUBLISH_STATUS') !== 'PUBLISHED' || !username) continue;
    out.push({ kind: 'OWN_POST', postId: at(row, 'POST_ID'), pageUsername: username, url, postedAt: at(row, 'PUBLISHED_AT') });
  }
  return out;
}

/** Identity of a POSTS row, used to verify we are about to overwrite the right row. */
export function recordIdentity(r: Pick<PostRecord, 'postId' | 'postUrl'>): string {
  return r.postId ? `id:${r.postId}` : `url:${normalizePostUrl(r.postUrl) ?? r.postUrl}`;
}

/** Parses "POSTS!A12:M14" → 12 */
export function startRowOfRange(range: string): number | null {
  const m = /![A-Z]+(\d+)/.exec(range);
  return m?.[1] ? Number(m[1]) : null;
}

function columnLetter(count: number): string {
  let n = count;
  let s = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

// ---------------------------------------------------------------------------
// Google Sheets implementation
// ---------------------------------------------------------------------------

const POSTS_LAST_COL = columnLetter(POSTS_HEADERS.length);
const CONFIG_LAST_COL = columnLetter(CONFIG_HEADERS.length);
const LOGS_LAST_COL = columnLetter(LOGS_HEADERS.length);

export class GoogleSheetsService implements PostStore, PageStore, RunLogStore, MetricsStore {
  private readonly api: sheets_v4.Sheets;

  constructor(
    auth: GoogleAuthClient,
    private readonly spreadsheetId: string,
  ) {
    this.api = google.sheets({ version: 'v4', auth });
  }

  private call<T>(label: string, fn: () => Promise<T>): Promise<T> {
    return retry(() => fn(), {
      retries: 5,
      baseDelayMs: 2_000,
      maxDelayMs: 60_000,
      shouldRetry: (err) => isTransientError(err),
      onRetry: (err, attempt, delay) =>
        logger.warn({ attempt, delayMs: delay, err: errorMessage(err) }, `Google Sheets ${label} failed, retrying`),
    });
  }

  /** Creates the POSTS / CONFIG / LOGS sheets and their header rows if missing. Validates existing headers. */
  async ensureStructure(): Promise<{ title: string; created: string[] }> {
    const meta = await this.call('get spreadsheet', () =>
      this.api.spreadsheets.get({ spreadsheetId: this.spreadsheetId, fields: 'properties.title,sheets.properties' }),
    );
    const existing = new Map(
      (meta.data.sheets ?? []).map((s) => [s.properties?.title ?? '', s.properties?.sheetId ?? 0] as const),
    );
    const wanted: Array<[string, readonly string[]]> = [
      [SHEET_NAMES.posts, POSTS_HEADERS],
      [SHEET_NAMES.config, CONFIG_HEADERS],
      [SHEET_NAMES.logs, LOGS_HEADERS],
      [SHEET_NAMES.metrics, METRICS_HEADERS],
    ];
    const missing = wanted.filter(([name]) => !existing.has(name));
    if (missing.length > 0) {
      const res = await this.call('add sheets', () =>
        this.api.spreadsheets.batchUpdate({
          spreadsheetId: this.spreadsheetId,
          requestBody: {
            requests: missing.map(([title, headers]) => ({
              addSheet: {
                properties: { title, gridProperties: { frozenRowCount: 1, columnCount: Math.max(headers.length, 26) } },
              },
            })),
          },
        }),
      );
      for (const reply of res.data.replies ?? []) {
        const p = reply.addSheet?.properties;
        if (p?.title) existing.set(p.title, p.sheetId ?? 0);
      }
    }

    const headerRanges = wanted.map(([name, headers]) => `${name}!A1:${columnLetter(headers.length)}1`);
    const current = await this.call('read headers', () =>
      this.api.spreadsheets.values.batchGet({ spreadsheetId: this.spreadsheetId, ranges: headerRanges }),
    );
    const toWrite: sheets_v4.Schema$ValueRange[] = [];
    wanted.forEach(([name, headers], i) => {
      const row = (current.data.valueRanges?.[i]?.values?.[0] ?? []).map((v) => String(v).trim());
      if (row.length === 0 || row.every((v) => v === '')) {
        toWrite.push({ range: headerRanges[i], values: [[...headers]] });
      } else if (headers.some((h, idx) => row[idx]?.toUpperCase() !== h)) {
        throw new Error(
          `Sheet "${name}" has unexpected headers [${row.join(', ')}]. Expected [${headers.join(', ')}]. ` +
            'Fix the header row (or use an empty sheet) so data is not written into the wrong columns.',
        );
      }
    });
    if (toWrite.length > 0) {
      await this.call('write headers', () =>
        this.api.spreadsheets.values.batchUpdate({
          spreadsheetId: this.spreadsheetId,
          requestBody: { valueInputOption: 'RAW', data: toWrite },
        }),
      );
    }
    return { title: meta.data.properties?.title ?? '', created: missing.map(([n]) => n) };
  }

  // ---------------- POSTS ----------------

  async loadPosts(): Promise<StoredPost[]> {
    const res = await this.call('read posts', () =>
      this.api.spreadsheets.values.get({
        spreadsheetId: this.spreadsheetId,
        range: `${SHEET_NAMES.posts}!A2:${POSTS_LAST_COL}`,
        valueRenderOption: 'UNFORMATTED_VALUE',
      }),
    );
    const rows = res.data.values ?? [];
    const out: StoredPost[] = [];
    rows.forEach((row, i) => {
      const record = rowToPostRecord(row as unknown[]);
      if (record.postId || record.postUrl) out.push({ record, rowNumber: i + 2 });
    });
    return out;
  }

  async savePosts(changes: { inserts: PostRecord[]; updates: StoredPost[] }): Promise<StoredPost[]> {
    const saved: StoredPost[] = [];

    if (changes.updates.length > 0) {
      const verified = await this.verifyRowNumbers(changes.updates);
      const data = verified.map((u) => ({
        range: `${SHEET_NAMES.posts}!A${u.rowNumber}:${POSTS_LAST_COL}${u.rowNumber}`,
        values: [postRecordToRow(u.record)],
      }));
      await this.call('update posts', () =>
        this.api.spreadsheets.values.batchUpdate({
          spreadsheetId: this.spreadsheetId,
          requestBody: { valueInputOption: 'RAW', data },
        }),
      );
      saved.push(...verified);
    }

    if (changes.inserts.length > 0) {
      const res = await this.call('append posts', () =>
        this.api.spreadsheets.values.append({
          spreadsheetId: this.spreadsheetId,
          range: `${SHEET_NAMES.posts}!A:${POSTS_LAST_COL}`,
          valueInputOption: 'RAW',
          insertDataOption: 'INSERT_ROWS',
          requestBody: { values: changes.inserts.map(postRecordToRow) },
        }),
      );
      const start = startRowOfRange(res.data.updates?.updatedRange ?? '');
      changes.inserts.forEach((record, i) => saved.push({ record, rowNumber: start !== null ? start + i : -1 }));
    }
    return saved;
  }

  /**
   * Re-reads the identity columns right before writing, so a row that moved
   * (someone sorted / deleted rows by hand) is never overwritten with another post's data.
   */
  private async verifyRowNumbers(updates: StoredPost[]): Promise<StoredPost[]> {
    const res = await this.call('verify rows', () =>
      this.api.spreadsheets.values.get({
        spreadsheetId: this.spreadsheetId,
        range: `${SHEET_NAMES.posts}!A2:D`,
        valueRenderOption: 'UNFORMATTED_VALUE',
      }),
    );
    const rowByIdentity = new Map<string, number>();
    (res.data.values ?? []).forEach((row, i) => {
      const r = row as unknown[];
      const id = cellString(r, 0).trim();
      const url = cellString(r, 3).trim();
      if (id || url) rowByIdentity.set(recordIdentity({ postId: id, postUrl: url }), i + 2);
    });
    return updates.map((u) => {
      const actual = rowByIdentity.get(recordIdentity(u.record));
      if (actual === undefined) {
        throw new Error(`Post ${u.record.postId || u.record.postUrl} is no longer in the sheet; refusing to overwrite row ${u.rowNumber}`);
      }
      if (actual !== u.rowNumber) logger.warn({ from: u.rowNumber, to: actual }, 'POSTS row moved since it was read; using new position');
      return { ...u, rowNumber: actual };
    });
  }

  // ---------------- CONFIG ----------------

  private async readPages(): Promise<PageConfig[]> {
    const res = await this.call('read config', () =>
      this.api.spreadsheets.values.get({
        spreadsheetId: this.spreadsheetId,
        range: `${SHEET_NAMES.config}!A2:${CONFIG_LAST_COL}`,
        valueRenderOption: 'UNFORMATTED_VALUE',
      }),
    );
    const pages: PageConfig[] = [];
    (res.data.values ?? []).forEach((row, i) => {
      const p = rowToPageConfig(row as unknown[], i + 2);
      if (p) pages.push(p);
    });
    return pages;
  }

  async syncPages(seedUrls: string[]): Promise<PageConfig[]> {
    const pages = await this.readPages();
    const known = new Set(pages.map((p) => p.pageUrl));
    const toAdd: Cell[][] = [];
    for (const seed of seedUrls) {
      let n: { url: string; username: string };
      try {
        n = normalizePageUrl(seed);
      } catch (err) {
        logger.error({ seed, err: errorMessage(err) }, 'Ignoring invalid THREADS_PAGES entry');
        continue;
      }
      if (known.has(n.url)) continue;
      known.add(n.url);
      toAdd.push([n.url, n.username, 'ACTIVE', '', 0, '']);
    }
    if (toAdd.length === 0) return pages;
    await this.call('append config', () =>
      this.api.spreadsheets.values.append({
        spreadsheetId: this.spreadsheetId,
        range: `${SHEET_NAMES.config}!A:${CONFIG_LAST_COL}`,
        valueInputOption: 'RAW',
        insertDataOption: 'INSERT_ROWS',
        requestBody: { values: toAdd },
      }),
    );
    logger.info({ added: toAdd.length }, 'Added pages from THREADS_PAGES to the CONFIG sheet');
    return this.readPages();
  }

  async updatePage(
    pageUrl: string,
    patch: Pick<PageConfig, 'lastCrawledAt' | 'totalPosts' | 'lastCrawlStatus'>,
  ): Promise<void> {
    // Re-read so we write to the page's current row even if CONFIG was edited during the run.
    const page = (await this.readPages()).find((p) => p.pageUrl === pageUrl);
    if (!page) {
      logger.warn({ pageUrl }, 'Page was removed from CONFIG during the run; not updating it');
      return;
    }
    await this.call('update config', () =>
      this.api.spreadsheets.values.update({
        spreadsheetId: this.spreadsheetId,
        range: `${SHEET_NAMES.config}!D${page.rowNumber}:F${page.rowNumber}`,
        valueInputOption: 'RAW',
        requestBody: { values: [[patch.lastCrawledAt, patch.totalPosts, truncateCell(patch.lastCrawlStatus)]] },
      }),
    );
  }

  // ---------------- METRICS ----------------

  async loadRecentMetrics(): Promise<Pick<MetricSnapshot, 'capturedAt' | 'platform' | 'kind' | 'postId'>[]> {
    // The sheet grows forever, so only its end is read.
    const column = await this.call('count metrics', () =>
      this.api.spreadsheets.values.get({
        spreadsheetId: this.spreadsheetId,
        range: `${SHEET_NAMES.metrics}!A2:A`,
        majorDimension: 'COLUMNS',
      }),
    );
    const count = column.data.values?.[0]?.length ?? 0;
    if (count === 0) return [];
    const from = Math.max(2, count + 2 - METRICS.recentRows);
    const res = await this.call('read metrics', () =>
      this.api.spreadsheets.values.get({ spreadsheetId: this.spreadsheetId, range: `${SHEET_NAMES.metrics}!A${from}:D` }),
    );
    return (res.data.values ?? []).map((row) => ({
      capturedAt: cellString(row, 0),
      platform: cellString(row, 1) as MetricSnapshot['platform'],
      kind: cellString(row, 2) as MetricSnapshot['kind'],
      postId: cellString(row, 3),
    }));
  }

  /** Published posts from the admin's CONTENT sheet (columns found by header name; none if there is no admin). */
  async loadOwnPosts(): Promise<MetricTarget[]> {
    const meta = await this.call('list sheets', () =>
      this.api.spreadsheets.get({ spreadsheetId: this.spreadsheetId, fields: 'sheets.properties.title' }),
    );
    if (!(meta.data.sheets ?? []).some((s) => s.properties?.title === 'CONTENT')) return [];
    const res = await this.call('read own posts', () =>
      this.api.spreadsheets.values.get({ spreadsheetId: this.spreadsheetId, range: 'CONTENT!A1:AZ' }),
    );
    return ownPostTargets(res.data.values ?? []);
  }

  async appendMetrics(rows: MetricSnapshot[]): Promise<void> {
    if (rows.length === 0) return;
    await this.call('append metrics', () =>
      this.api.spreadsheets.values.append({
        spreadsheetId: this.spreadsheetId,
        range: `${SHEET_NAMES.metrics}!A:${columnLetter(METRICS_HEADERS.length)}`,
        valueInputOption: 'RAW',
        insertDataOption: 'INSERT_ROWS',
        requestBody: { values: rows.map(metricToRow) },
      }),
    );
  }

  // ---------------- LOGS ----------------

  async appendLogs(entries: LogEntry[]): Promise<void> {
    if (entries.length === 0) return;
    await this.call('append logs', () =>
      this.api.spreadsheets.values.append({
        spreadsheetId: this.spreadsheetId,
        range: `${SHEET_NAMES.logs}!A:${LOGS_LAST_COL}`,
        valueInputOption: 'RAW',
        insertDataOption: 'INSERT_ROWS',
        requestBody: {
          values: entries.map((e) => [
            e.timestamp,
            e.pageUrl,
            e.action,
            e.postsFound,
            e.postsNew,
            e.postsUpdated,
            e.postsSkipped,
            truncateCell(e.errors),
            e.executionStatus,
          ]),
        },
      }),
    );
  }
}
