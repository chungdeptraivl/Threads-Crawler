import 'server-only';
import { cache } from 'react';
import {
  emptyContent,
  MANUAL_PAGE,
  type MediaFile,
  type Post,
  type PostContent,
  type PublishLogEntry,
  type PublishStatus,
  type QueueFlag,
  type StoryStatus,
} from '../types';
import type { MetricKind, Platform, Snapshot } from '../metrics';
import { env } from './env';
import { fetchJson, sheetsAccessToken } from './google';

/**
 * Data model in the crawler's spreadsheet:
 *  - POSTS    (owned by the crawler; the admin only appends products added by hand)
 *  - CONTENT  (owned by this admin: AI analysis, edited caption, publishing state; one row per POST_ID)
 *  - SETTINGS (key/value: Threads connection)
 *  - METRICS  (append-only statistics: Threads rows from the crawler, Instagram rows from this admin)
 */
const CONTENT_HEADERS = [
  'POST_ID',
  'CATEGORY',
  'PRODUCT_NAME',
  'TAGS',
  'TARGET_AUDIENCE',
  'SELLING_POINTS',
  'PRICE',
  'CAPTION',
  'TOPIC_TAG',
  'CTA',
  'BEST_TIME',
  'SCORE',
  'SCORE_REASON',
  'TIPS',
  'AI_MODEL',
  'ANALYZED_AT',
  'PUBLISH_STATUS',
  'PUBLISH_STATE',
  'PUBLISH_MEDIA',
  'THREADS_MEDIA_ID',
  'THREADS_PERMALINK',
  'PUBLISHED_AT',
  'PUBLISH_ERROR',
  'QUEUE',
  'IG_STATUS',
  'IG_STATE',
  'IG_PERMALINK',
  'IG_PUBLISHED_AT',
  'IG_ERROR',
  'IG_STORY',
  'HIGHLIGHTS',
  'IG_STORY_AT',
  'DELETED_AT',
] as const;
const CONTENT_LAST_COL = 'AG';
const PUBLISH_LOG_HEADERS = [
  'TIMESTAMP',
  'POST_ID',
  'PAGE_USERNAME',
  'SOURCE',
  'SLOT',
  'STATUS',
  'PERMALINK',
  'CATEGORY',
  'MESSAGE',
] as const;
/** Same columns as METRICS_HEADERS in the crawler (src/config/constants.ts). */
const METRICS_HEADERS = [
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
/** METRICS grows forever; its last rows cover well over a month. */
const METRICS_READ_ROWS = 15_000;
const SETTINGS_HEADERS = ['KEY', 'VALUE', 'UPDATED_AT'] as const;
const CELL_LIMIT = 49_000;

type Row = string[];

function base(): string {
  return `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(env().spreadsheetId)}`;
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = await sheetsAccessToken();
  return fetchJson<T>(`${base()}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...init.headers },
  });
}

const enc = encodeURIComponent;

let ensured: Promise<void> | undefined;

/** Creates the CONTENT and SETTINGS sheets (with headers) the first time the admin runs. */
function ensureAdminSheets(): Promise<void> {
  ensured ??= (async () => {
    const meta = await call<{ sheets: { properties: { title: string } }[] }>('?fields=sheets.properties.title');
    const titles = new Set(meta.sheets.map((s) => s.properties.title));
    if (!titles.has('POSTS')) throw new Error('The spreadsheet has no POSTS sheet – run the crawler first.');
    const wanted: [string, readonly string[]][] = [
      ['CONTENT', CONTENT_HEADERS],
      ['SETTINGS', SETTINGS_HEADERS],
      ['PUBLISH_LOG', PUBLISH_LOG_HEADERS],
      ['METRICS', METRICS_HEADERS],
    ];
    const missing = wanted.filter(([t]) => !titles.has(t));
    if (missing.length > 0) await createSheets(missing);
    await ensureExtraColumns();
    if (missing.some(([t]) => t === 'PUBLISH_LOG')) await backfillPublishLog();
  })().catch((err: unknown) => {
    ensured = undefined;
    throw err;
  });
  return ensured;
}

async function createSheets(missing: [string, readonly string[]][]): Promise<void> {
  await call(':batchUpdate', {
    method: 'POST',
    body: JSON.stringify({
      requests: missing.map(([title]) => ({
        addSheet: { properties: { title, gridProperties: { frozenRowCount: 1 } } },
      })),
    }),
  });
  await call('/values:batchUpdate', {
    method: 'POST',
    body: JSON.stringify({
      valueInputOption: 'RAW',
      data: missing.map(([title, headers]) => ({ range: `${title}!A1`, values: [headers] })),
    }),
  });
}

/**
 * Adds read-only publishing columns to the crawler's POSTS sheet (N, O, P), computed from CONTENT
 * with ARRAYFORMULA, so every crawled row shows whether it was posted to Threads. The crawler only
 * reads/writes A:M, so these columns never interfere with it. Re-created if someone deletes them.
 */
const POSTS_STATUS_HEADERS = ['TRẠNG THÁI ĐĂNG', 'THỜI GIAN ĐĂNG', 'LINK BÀI ĐÃ ĐĂNG'];

function postsStatusFormulas(sep: string): string[] {
  const lookup = (col: string) => `IFERROR(XLOOKUP(A2:A&""${sep}CONTENT!A2:A&""${sep}CONTENT!${col}2:${col}${sep}"")${sep}"")`;
  return [
    `=ARRAYFORMULA(IF(A2:A=""${sep}${sep}LET(s${sep}${lookup('Q')}${sep}IF(s="PUBLISHED"${sep}"✅ Đã đăng"${sep}IF(s="PROCESSING"${sep}"⏳ Đang đăng"${sep}IF(s="ERROR"${sep}"⚠️ Lỗi đăng"${sep}"Chưa đăng"))))))`,
    `=ARRAYFORMULA(IF(A2:A=""${sep}${sep}LET(v${sep}${lookup('V')}${sep}IF(v=""${sep}""${sep}DATEVALUE(LEFT(v${sep}10))+TIMEVALUE(MID(v${sep}12${sep}8))+7/24))))`,
    `=ARRAYFORMULA(IF(A2:A=""${sep}${sep}LET(u${sep}${lookup('U')}${sep}IF(u=""${sep}""${sep}HYPERLINK(u${sep}"Xem bài")))))`,
  ];
}

/** Instagram columns Q, R of POSTS. */
const POSTS_IG_HEADERS = ['INSTAGRAM', 'LINK INSTAGRAM'];

function postsInstagramFormulas(sep: string): string[] {
  const lookup = (col: string) => `IFERROR(XLOOKUP(A2:A&""${sep}CONTENT!A2:A&""${sep}CONTENT!${col}2:${col}${sep}"")${sep}"")`;
  const story = `IF(t="PUBLISHED"${sep}" + story"${sep}IF(t="PARTIAL"${sep}" + 1 phần story"${sep}""))`;
  return [
    `=ARRAYFORMULA(IF(A2:A=""${sep}${sep}LET(s${sep}${lookup('Y')}${sep}t${sep}${lookup('AD')}${sep}IF(s="PUBLISHED"${sep}"✅ Đã đăng"&${story}${sep}IF(s="PROCESSING"${sep}"⏳ Đang đăng"${sep}IF(s="ERROR"${sep}IF(t="PUBLISHED"${sep}"⚠️ Lỗi bài · ✅ story"${sep}"⚠️ Lỗi đăng")${sep}IF(t="PUBLISHED"${sep}"✅ Chỉ story"${sep}"Chưa đăng")))))))`,
    `=ARRAYFORMULA(IF(A2:A=""${sep}${sep}LET(u${sep}${lookup('AA')}${sep}IF(u=""${sep}""${sep}HYPERLINK(u${sep}"Xem bài IG")))))`,
  ];
}

const CONTENT_EXTRA_FROM = 23; // X: columns added after the first release

/** Widens a sheet's grid when a release adds more columns than it has. */
async function ensureColumnCount(title: string, count: number): Promise<void> {
  const meta = await call<{ sheets: { properties: { title: string; sheetId: number; gridProperties?: { columnCount?: number } } }[] }>(
    '?fields=sheets.properties(title,sheetId,gridProperties.columnCount)',
  );
  const p = meta.sheets.find((x) => x.properties.title === title)?.properties;
  const missing = count - (p?.gridProperties?.columnCount ?? count);
  if (!p || missing <= 0) return;
  await call(':batchUpdate', {
    method: 'POST',
    body: JSON.stringify({ requests: [{ appendDimension: { sheetId: p.sheetId, dimension: 'COLUMNS', length: missing } }] }),
  });
}

async function ensureExtraColumns(): Promise<void> {
  const extraRange = `CONTENT!X1:${CONTENT_LAST_COL}1`;
  const res = await call<{ valueRanges: { values?: Row[] }[] }>(
    `/values:batchGet?ranges=${enc('POSTS!N1:R2')}&ranges=${enc(extraRange)}&valueRenderOption=FORMULA`,
  );
  // CONTENT gained QUEUE and the Instagram columns after the first release.
  const extra = CONTENT_HEADERS.slice(CONTENT_EXTRA_FROM);
  const have = res.valueRanges[1]?.values?.[0] ?? [];
  if (extra.some((h, i) => cell(have, i) !== h)) {
    await ensureColumnCount('CONTENT', CONTENT_HEADERS.length);
    await call(`/values/${enc(extraRange)}?valueInputOption=RAW`, {
      method: 'PUT',
      body: JSON.stringify({ range: extraRange, values: [[...extra]] }),
    });
  }
  const rows = res.valueRanges[0]?.values ?? [];
  const needThreads = !(cell(rows[0] ?? [], 0) === POSTS_STATUS_HEADERS[0] && cell(rows[1] ?? [], 0).startsWith('='));
  const needIg = !(cell(rows[0] ?? [], 3) === POSTS_IG_HEADERS[0] && cell(rows[1] ?? [], 3).startsWith('='));
  if (!needThreads && !needIg) return;

  const meta = await call<{ properties: { locale?: string }; sheets: { properties: { title: string; sheetId: number } }[] }>(
    '?fields=properties.locale,sheets.properties(title,sheetId)',
  );
  // Locales with a decimal comma (e.g. vi_VN) separate function arguments with ";".
  const locale = (meta.properties.locale ?? 'en_US').replace('_', '-');
  let sep = ',';
  try {
    sep = new Intl.NumberFormat(locale).format(1.5).includes(',') ? ';' : ',';
  } catch {
    // unknown locale → default
  }
  const sheetId = meta.sheets.find((s) => s.properties.title === 'POSTS')?.properties.sheetId;

  await call('/values:batchUpdate', {
    method: 'POST',
    body: JSON.stringify({
      valueInputOption: 'USER_ENTERED',
      data: [
        ...(needThreads
          ? [
              { range: 'POSTS!N1:P1', values: [POSTS_STATUS_HEADERS] },
              { range: 'POSTS!N2:P2', values: [postsStatusFormulas(sep)] },
            ]
          : []),
        ...(needIg
          ? [
              { range: 'POSTS!Q1:R1', values: [POSTS_IG_HEADERS] },
              { range: 'POSTS!Q2:R2', values: [postsInstagramFormulas(sep)] },
            ]
          : []),
      ],
    }),
  });
  if (sheetId === undefined) return;
  if (needIg) await formatInstagramColumns(sheetId);
  if (!needThreads) return;

  const column = (start: number) => ({ sheetId, startRowIndex: 1, startColumnIndex: start, endColumnIndex: start + 1 });
  const textRule = (text: string, bg: { red: number; green: number; blue: number }, fg: { red: number; green: number; blue: number }) => ({
    addConditionalFormatRule: {
      index: 0,
      rule: {
        ranges: [column(13)],
        booleanRule: {
          condition: { type: 'TEXT_CONTAINS', values: [{ userEnteredValue: text }] },
          format: { backgroundColor: bg, textFormat: { foregroundColor: fg, bold: true } },
        },
      },
    },
  });
  await call(':batchUpdate', {
    method: 'POST',
    body: JSON.stringify({
      requests: [
        textRule('Đã đăng', { red: 0.85, green: 0.95, blue: 0.87 }, { red: 0.05, green: 0.45, blue: 0.2 }),
        textRule('Đang đăng', { red: 1, green: 0.95, blue: 0.8 }, { red: 0.6, green: 0.4, blue: 0 }),
        textRule('Lỗi', { red: 0.99, green: 0.88, blue: 0.88 }, { red: 0.7, green: 0.1, blue: 0.1 }),
        {
          repeatCell: {
            range: column(14),
            cell: { userEnteredFormat: { numberFormat: { type: 'DATE_TIME', pattern: 'dd/mm/yyyy hh:mm' } } },
            fields: 'userEnteredFormat.numberFormat',
          },
        },
        {
          repeatCell: {
            range: { sheetId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 13, endColumnIndex: 16 },
            cell: { userEnteredFormat: { textFormat: { bold: true }, backgroundColor: { red: 0.99, green: 0.93, blue: 0.89 } } },
            fields: 'userEnteredFormat(textFormat,backgroundColor)',
          },
        },
        {
          updateDimensionProperties: {
            range: { sheetId, dimension: 'COLUMNS', startIndex: 13, endIndex: 16 },
            properties: { pixelSize: 150 },
            fields: 'pixelSize',
          },
        },
      ],
    }),
  });
}

function cell(row: Row, i: number): string {
  const v = row[i];
  return v === undefined || v === null ? '' : String(v);
}

function jsonArray(text: string): string[] {
  if (!text.trim()) return [];
  try {
    const parsed: unknown = JSON.parse(text);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function driveIdFromUrl(url: string): string | null {
  return /\/d\/([A-Za-z0-9_-]{10,})/.exec(url)?.[1] ?? /[?&]id=([A-Za-z0-9_-]{10,})/.exec(url)?.[1] ?? null;
}

function isVideoUrl(url: string): boolean {
  try {
    return /\.(mp4|mov|m4v|webm)$/i.test(new URL(url).pathname);
  } catch {
    return /\.(mp4|mov|m4v|webm)(\?|$)/i.test(url);
  }
}

export function buildMedia(sourceUrls: string[], driveUrls: string[], mediaType: string): MediaFile[] {
  const count = Math.max(sourceUrls.length, driveUrls.length);
  const media: MediaFile[] = [];
  for (let i = 0; i < count; i++) {
    const source = sourceUrls[i] ?? null;
    const kind = source ? (isVideoUrl(source) ? 'video' : 'image') : mediaType === 'VIDEO' ? 'video' : 'image';
    const drive = driveUrls[i];
    media.push({ index: i, kind, driveId: drive ? driveIdFromUrl(drive) : null, sourceUrl: source });
  }
  return media;
}

function rowToContent(row: Row): PostContent {
  const scoreText = cell(row, 11);
  const score = scoreText === '' ? null : Number(scoreText);
  const status = cell(row, 16) as PublishStatus;
  return {
    postId: cell(row, 0),
    category: cell(row, 1),
    productName: cell(row, 2),
    tags: jsonArray(cell(row, 3)),
    targetAudience: cell(row, 4),
    sellingPoints: jsonArray(cell(row, 5)),
    price: cell(row, 6),
    caption: cell(row, 7),
    topicTag: cell(row, 8),
    cta: cell(row, 9),
    bestTime: cell(row, 10),
    score: score !== null && Number.isFinite(score) ? score : null,
    scoreReason: cell(row, 12),
    tips: jsonArray(cell(row, 13)),
    aiModel: cell(row, 14),
    analyzedAt: cell(row, 15),
    publishStatus: ['', 'PROCESSING', 'PUBLISHED', 'ERROR'].includes(status) ? status : '',
    publishState: cell(row, 17),
    publishMedia: jsonArray(cell(row, 18)),
    threadsMediaId: cell(row, 19),
    threadsPermalink: cell(row, 20),
    publishedAt: cell(row, 21),
    publishError: cell(row, 22),
    queue: (['SKIP', 'FAILED'].includes(cell(row, 23)) ? cell(row, 23) : '') as QueueFlag,
    igStatus: (['PROCESSING', 'PUBLISHED', 'ERROR'].includes(cell(row, 24)) ? cell(row, 24) : '') as PublishStatus,
    igState: cell(row, 25),
    igPermalink: cell(row, 26),
    igPublishedAt: cell(row, 27),
    igError: cell(row, 28),
    igStory: (['PROCESSING', 'PUBLISHED', 'PARTIAL', 'ERROR'].includes(cell(row, 29)) ? cell(row, 29) : '') as StoryStatus,
    highlights: jsonArray(cell(row, 30)),
    igStoryAt: cell(row, 31),
    deletedAt: cell(row, 32),
  };
}

function limit(text: string): string {
  return text.length > CELL_LIMIT ? text.slice(0, CELL_LIMIT) : text;
}

function contentToRow(c: PostContent): string[] {
  return [
    c.postId,
    c.category,
    c.productName,
    JSON.stringify(c.tags),
    c.targetAudience,
    JSON.stringify(c.sellingPoints),
    c.price,
    limit(c.caption),
    c.topicTag,
    c.cta,
    c.bestTime,
    c.score === null ? '' : String(c.score),
    c.scoreReason,
    JSON.stringify(c.tips),
    c.aiModel,
    c.analyzedAt,
    c.publishStatus,
    limit(c.publishState),
    JSON.stringify(c.publishMedia),
    c.threadsMediaId,
    c.threadsPermalink,
    c.publishedAt,
    limit(c.publishError),
    c.queue,
    c.igStatus,
    limit(c.igState),
    c.igPermalink,
    c.igPublishedAt,
    limit(c.igError),
    c.igStory,
    JSON.stringify(c.highlights),
    c.igStoryAt,
    c.deletedAt,
  ];
}

function rowToPost(row: Row, content: Map<string, PostContent>): Post | null {
  const postId = cell(row, 0).trim();
  if (!postId) return null;
  const mediaType = cell(row, 5) || 'TEXT';
  return {
    postId,
    pageUsername: cell(row, 1),
    authorUsername: cell(row, 2),
    postUrl: cell(row, 3),
    caption: cell(row, 4),
    mediaType,
    mediaCount: Number(cell(row, 6)) || 0,
    media: buildMedia(jsonArray(cell(row, 7)), jsonArray(cell(row, 8)), mediaType),
    postedAt: cell(row, 9),
    crawledAt: cell(row, 10),
    crawlStatus: cell(row, 11),
    content: content.get(postId) ?? null,
  };
}

/** Every post (newest first) with its admin content, including the trash. Cached per request. */
export const getAllPosts = cache(async (): Promise<Post[]> => {
  await ensureAdminSheets();
  const res = await call<{ valueRanges: { values?: Row[] }[] }>(
    `/values:batchGet?ranges=${enc('POSTS!A2:M')}&ranges=${enc(`CONTENT!A2:${CONTENT_LAST_COL}`)}`,
  );
  const [postRows, contentRows] = [res.valueRanges[0]?.values ?? [], res.valueRanges[1]?.values ?? []];
  const content = new Map<string, PostContent>();
  for (const row of contentRows) {
    const c = rowToContent(row);
    if (c.postId) content.set(c.postId, c);
  }
  const posts = postRows.map((r) => rowToPost(r, content)).filter((p): p is Post => p !== null);
  return posts.sort((a, b) => (b.postedAt || '').localeCompare(a.postedAt || ''));
});

/** Posts that are not in the trash – what every feature (list, shop, schedule, publishing) works with. */
export async function getPosts(): Promise<Post[]> {
  return (await getAllPosts()).filter((p) => !p.content?.deletedAt);
}

export async function getPost(postId: string): Promise<Post | null> {
  return (await getPosts()).find((p) => p.postId === postId) ?? null;
}

/** Reads one CONTENT row directly (uncached) – used before read-modify-write. */
async function findContentRow(postId: string): Promise<{ rowNumber: number; content: PostContent } | null> {
  await ensureAdminSheets();
  const res = await call<{ values?: Row[] }>(`/values/${enc(`CONTENT!A2:${CONTENT_LAST_COL}`)}`);
  const rows = res.values ?? [];
  const i = rows.findIndex((r) => cell(r, 0) === postId);
  if (i < 0) return null;
  return { rowNumber: i + 2, content: rowToContent(rows[i] ?? []) };
}

export async function readContent(postId: string): Promise<PostContent> {
  return (await findContentRow(postId))?.content ?? emptyContent(postId);
}

/** Merges `patch` into the post's CONTENT row (creating it if needed) and returns the saved content. */
export async function saveContent(postId: string, patch: Partial<PostContent>): Promise<PostContent> {
  const existing = await findContentRow(postId);
  const next: PostContent = { ...(existing?.content ?? emptyContent(postId)), ...patch, postId };
  const values = [contentToRow(next)];
  if (existing) {
    const range = `CONTENT!A${existing.rowNumber}:${CONTENT_LAST_COL}${existing.rowNumber}`;
    await call(`/values/${enc(range)}?valueInputOption=RAW`, { method: 'PUT', body: JSON.stringify({ range, values }) });
  } else {
    await call(`/values/${enc('CONTENT!A1')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, {
      method: 'POST',
      body: JSON.stringify({ values }),
    });
  }
  return next;
}

/**
 * Sets the HIGHLIGHTS column for many posts with one read and one batch write (creating CONTENT
 * rows for posts that have none yet), so classifying the whole catalogue stays within Sheets quota.
 */
export async function saveHighlights(map: Map<string, string[]>): Promise<number> {
  if (map.size === 0) return 0;
  await ensureAdminSheets();
  const res = await call<{ values?: Row[] }>(`/values/${enc('CONTENT!A2:A')}`);
  const rows = (res.values ?? []).map((r) => cell(r, 0));
  const col = 'AE';
  const data: { range: string; values: string[][] }[] = [];
  const appends: string[][] = [];
  for (const [postId, ids] of map) {
    const i = rows.indexOf(postId);
    if (i >= 0) data.push({ range: `CONTENT!${col}${i + 2}`, values: [[JSON.stringify(ids)]] });
    else appends.push(contentToRow({ ...emptyContent(postId), highlights: ids }));
  }
  if (data.length > 0) {
    await call('/values:batchUpdate', { method: 'POST', body: JSON.stringify({ valueInputOption: 'RAW', data }) });
  }
  if (appends.length > 0) {
    await call(`/values/${enc('CONTENT!A1')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, {
      method: 'POST',
      body: JSON.stringify({ values: appends }),
    });
  }
  return map.size;
}

/**
 * Moves posts to the trash (`deletedAt` set) or restores them (''). The POSTS row is kept on
 * purpose: it is how the crawler knows the post already, so a deleted product never comes back.
 */
export async function setDeleted(postIds: string[], deletedAt: string): Promise<void> {
  if (postIds.length === 0) return;
  await ensureAdminSheets();
  const res = await call<{ values?: Row[] }>(`/values/${enc('CONTENT!A2:A')}`);
  const rows = (res.values ?? []).map((r) => cell(r, 0));
  const data: { range: string; values: string[][] }[] = [];
  const appends: string[][] = [];
  for (const postId of postIds) {
    const i = rows.indexOf(postId);
    if (i >= 0) data.push({ range: `CONTENT!${CONTENT_LAST_COL}${i + 2}`, values: [[deletedAt]] });
    else if (deletedAt) appends.push(contentToRow({ ...emptyContent(postId), deletedAt }));
  }
  if (data.length > 0) {
    await call('/values:batchUpdate', { method: 'POST', body: JSON.stringify({ valueInputOption: 'RAW', data }) });
  }
  if (appends.length > 0) {
    await call(`/values/${enc('CONTENT!A1')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, {
      method: 'POST',
      body: JSON.stringify({ values: appends }),
    });
  }
}

/** Appends a product added by hand to POSTS (columns A:M, same layout as the crawler) and returns its id. */
export async function appendManualPost(caption: string, driveIds: string[]): Promise<string> {
  await ensureAdminSheets();
  const postId = `m${Date.now()}${Math.floor(Math.random() * 1000).toString().padStart(3, '0')}`;
  const now = new Date().toISOString();
  const driveUrls = driveIds.map((id) => `https://drive.google.com/file/d/${id}/view`);
  const row = [
    postId,
    MANUAL_PAGE,
    MANUAL_PAGE,
    '',
    limit(caption),
    driveIds.length > 0 ? 'IMAGE' : 'TEXT',
    driveIds.length,
    '[]',
    JSON.stringify(driveUrls),
    now,
    now,
    'COMPLETE',
    '',
  ];
  await call(`/values/${enc('POSTS!A:M')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, {
    method: 'POST',
    body: JSON.stringify({ values: [row] }),
  });
  return postId;
}

// ---------- SETTINGS ----------

export async function getSettings(): Promise<Record<string, string>> {
  await ensureAdminSheets();
  const res = await call<{ values?: Row[] }>(`/values/${enc('SETTINGS!A2:C')}`);
  const out: Record<string, string> = {};
  for (const row of res.values ?? []) {
    const key = cell(row, 0);
    if (key) out[key] = cell(row, 1);
  }
  return out;
}

export async function setSettings(values: Record<string, string>): Promise<void> {
  await ensureAdminSheets();
  const res = await call<{ values?: Row[] }>(`/values/${enc('SETTINGS!A2:A')}`);
  const keys = (res.values ?? []).map((r) => cell(r, 0));
  const now = new Date().toISOString();
  const updates: { range: string; values: string[][] }[] = [];
  const appends: string[][] = [];
  for (const [key, value] of Object.entries(values)) {
    const i = keys.indexOf(key);
    if (i >= 0) updates.push({ range: `SETTINGS!A${i + 2}:C${i + 2}`, values: [[key, value, now]] });
    else appends.push([key, value, now]);
  }
  if (updates.length > 0) {
    await call('/values:batchUpdate', { method: 'POST', body: JSON.stringify({ valueInputOption: 'RAW', data: updates }) });
  }
  if (appends.length > 0) {
    await call(`/values/${enc('SETTINGS!A1')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, {
      method: 'POST',
      body: JSON.stringify({ values: appends }),
    });
  }
}

export function spreadsheetUrl(): string {
  return `https://docs.google.com/spreadsheets/d/${env().spreadsheetId}/edit`;
}

// ---------- PUBLISH_LOG ----------

function logToRow(e: PublishLogEntry): string[] {
  return [e.timestamp, e.postId, e.pageUsername, e.source, e.slot, e.status, e.permalink, e.category, limit(e.message)];
}

export async function appendPublishLog(entries: PublishLogEntry[]): Promise<void> {
  if (entries.length === 0) return;
  await ensureAdminSheets();
  await call(`/values/${enc('PUBLISH_LOG!A1')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, {
    method: 'POST',
    body: JSON.stringify({ values: entries.map(logToRow) }),
  });
}

export async function readPublishLog(): Promise<PublishLogEntry[]> {
  await ensureAdminSheets();
  const res = await call<{ values?: Row[] }>(`/values/${enc('PUBLISH_LOG!A2:I')}`);
  return (res.values ?? [])
    .map((r) => ({
      timestamp: cell(r, 0),
      postId: cell(r, 1),
      pageUsername: cell(r, 2),
      source: (cell(r, 3) === 'AUTO' ? 'AUTO' : 'MANUAL') as PublishLogEntry['source'],
      slot: cell(r, 4),
      status: (cell(r, 5) === 'PUBLISHED' ? 'PUBLISHED' : 'ERROR') as PublishLogEntry['status'],
      permalink: cell(r, 6),
      category: cell(r, 7),
      message: cell(r, 8),
    }))
    .filter((e) => e.timestamp && e.postId);
}

// ---------- METRICS ----------

export async function readMetrics(): Promise<Snapshot[]> {
  await ensureAdminSheets();
  const col = await call<{ values?: Row[] }>(`/values/${enc('METRICS!A2:A')}?majorDimension=COLUMNS`);
  const count = col.values?.[0]?.length ?? 0;
  if (count === 0) return [];
  const res = await call<{ values?: Row[] }>(
    `/values/${enc(`METRICS!A${Math.max(2, count + 2 - METRICS_READ_ROWS)}:L`)}?valueRenderOption=UNFORMATTED_VALUE`,
  );
  const num = (r: Row, i: number): number | null => (cell(r, i) === '' || !Number.isFinite(Number(cell(r, i))) ? null : Number(cell(r, i)));
  return (res.values ?? [])
    .filter((r) => !Number.isNaN(Date.parse(cell(r, 0))))
    .map((r) => ({
      capturedAt: cell(r, 0),
      platform: cell(r, 1) as Platform,
      kind: cell(r, 2) as MetricKind,
      postId: cell(r, 3),
      pageUsername: cell(r, 4),
      views: num(r, 5),
      likes: num(r, 6),
      replies: num(r, 7),
      reposts: num(r, 8),
      quotes: num(r, 9),
      shares: num(r, 10),
      followers: num(r, 11),
    }));
}

export async function appendMetrics(rows: Snapshot[]): Promise<void> {
  if (rows.length === 0) return;
  await ensureAdminSheets();
  await call(`/values/${enc('METRICS!A1')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, {
    method: 'POST',
    body: JSON.stringify({
      values: rows.map((m) => [
        m.capturedAt,
        m.platform,
        m.kind,
        m.postId,
        m.pageUsername,
        ...[m.views, m.likes, m.replies, m.reposts, m.quotes, m.shares, m.followers].map((v) => v ?? ''),
      ]),
    }),
  });
}

/** Shops in CONFIG whose last crawl was refused by Threads (page private, renamed or deleted). */
export async function readBlockedShops(): Promise<string[]> {
  const res = await call<{ values?: Row[] }>(`/values/${enc('CONFIG!A2:F')}`);
  return (res.values ?? [])
    .filter((r) => cell(r, 2).trim().toUpperCase() !== 'INACTIVE' && cell(r, 5).startsWith('LOGIN_REQUIRED'))
    .map((r) => cell(r, 1));
}

/** When PUBLISH_LOG is first created, record posts that were already published from the admin. */
async function backfillPublishLog(): Promise<void> {
  const res = await call<{ valueRanges: { values?: Row[] }[] }>(
    `/values:batchGet?ranges=${enc(`CONTENT!A2:${CONTENT_LAST_COL}`)}&ranges=${enc('POSTS!A2:B')}`,
  );
  const pages = new Map((res.valueRanges[1]?.values ?? []).map((r) => [cell(r, 0), cell(r, 1)]));
  const entries: PublishLogEntry[] = (res.valueRanges[0]?.values ?? [])
    .map(rowToContent)
    .filter((c) => c.publishStatus === 'PUBLISHED' && c.publishedAt)
    .map((c) => ({
      timestamp: c.publishedAt,
      postId: c.postId,
      pageUsername: pages.get(c.postId) ?? '',
      source: 'MANUAL',
      slot: '',
      status: 'PUBLISHED',
      permalink: c.threadsPermalink,
      category: c.category,
      message: '',
    }));
  if (entries.length > 0) {
    await call(`/values/${enc('PUBLISH_LOG!A1')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, {
      method: 'POST',
      body: JSON.stringify({ values: entries.map(logToRow) }),
    });
  }
}

async function formatInstagramColumns(sheetId: number): Promise<void> {
  const column = { sheetId, startRowIndex: 1, startColumnIndex: 16, endColumnIndex: 17 };
  const rule = (text: string, bg: { red: number; green: number; blue: number }, fg: { red: number; green: number; blue: number }) => ({
    addConditionalFormatRule: {
      index: 0,
      rule: {
        ranges: [column],
        booleanRule: {
          condition: { type: 'TEXT_CONTAINS', values: [{ userEnteredValue: text }] },
          format: { backgroundColor: bg, textFormat: { foregroundColor: fg, bold: true } },
        },
      },
    },
  });
  await call(':batchUpdate', {
    method: 'POST',
    body: JSON.stringify({
      requests: [
        rule('✅', { red: 0.85, green: 0.95, blue: 0.87 }, { red: 0.05, green: 0.45, blue: 0.2 }),
        rule('Đang đăng', { red: 1, green: 0.95, blue: 0.8 }, { red: 0.6, green: 0.4, blue: 0 }),
        rule('Lỗi', { red: 0.99, green: 0.88, blue: 0.88 }, { red: 0.7, green: 0.1, blue: 0.1 }),
        {
          repeatCell: {
            range: { sheetId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 16, endColumnIndex: 18 },
            cell: { userEnteredFormat: { textFormat: { bold: true }, backgroundColor: { red: 0.95, green: 0.9, blue: 0.98 } } },
            fields: 'userEnteredFormat(textFormat,backgroundColor)',
          },
        },
        {
          updateDimensionProperties: {
            range: { sheetId, dimension: 'COLUMNS', startIndex: 16, endIndex: 18 },
            properties: { pixelSize: 160 },
            fields: 'pixelSize',
          },
        },
      ],
    }),
  });
}
