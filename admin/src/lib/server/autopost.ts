import 'server-only';
import {
  DEFAULT_SLOTS,
  dueSlot,
  parseSlots,
  pickForSlot,
  slotKey,
  sortQueue,
  SLOT_GRACE_MINUTES,
  toMinutes,
  vnNow,
  type QueueOrder,
  type ScheduleConfig,
} from '../schedule';
import { THREADS_CAROUSEL_MAX, THREADS_TEXT_LIMIT, threadsTextLength, type Post } from '../types';
import { analyzeAndSave } from './analyze';
import { pollInstagram, startInstagram } from './igpublish';
import { getConnection as getInstagram } from './instagram';
import { pollPublish, startPublish } from './publish';
import { getPosts, getSettings, saveContent, setSettings } from './sheets';
import { getConnection } from './threads';

const KEY = { enabled: 'AUTOPOST_ENABLED', slots: 'AUTOPOST_SLOTS', order: 'AUTOPOST_ORDER', done: 'AUTOPOST_DONE' } as const;
const DONE_KEEP = 120;
/** Leave room under the 300s function limit for the final writes. */
const RUN_BUDGET_MS = 240_000;

export type SlotResult = 'STARTED' | 'PUBLISHED' | 'ERROR' | 'EMPTY' | 'MISSED' | 'SKIPPED';

export async function getScheduleConfig(): Promise<{ config: ScheduleConfig; done: Record<string, SlotResult> }> {
  const s = await getSettings();
  const slots = parseSlots(s[KEY.slots] ?? '');
  const order = (['score', 'newest', 'oldest'] as const).find((o) => o === s[KEY.order]) ?? 'score';
  let done: Record<string, SlotResult> = {};
  try {
    done = JSON.parse(s[KEY.done] || '{}') as Record<string, SlotResult>;
  } catch {
    done = {};
  }
  return { config: { enabled: s[KEY.enabled] === 'true', slots: slots.length > 0 ? slots : DEFAULT_SLOTS, order }, done };
}

export async function saveScheduleConfig(c: { enabled?: boolean; slots?: string[]; order?: QueueOrder }): Promise<void> {
  const values: Record<string, string> = {};
  if (c.enabled !== undefined) values[KEY.enabled] = String(c.enabled);
  if (c.slots !== undefined) values[KEY.slots] = parseSlots(c.slots).join(',');
  if (c.order !== undefined) values[KEY.order] = c.order;
  await setSettings(values);
}

async function markSlot(done: Record<string, SlotResult>, key: string, result: SlotResult): Promise<void> {
  done[key] = result;
  const keys = Object.keys(done).sort();
  for (const k of keys.slice(0, Math.max(0, keys.length - DONE_KEEP))) delete done[k];
  await setSettings({ [KEY.done]: JSON.stringify(done) });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface AutopostReport {
  enabled: boolean;
  now: string;
  advanced: string[];
  slot: string | null;
  result: SlotResult | null;
  postId: string | null;
  message: string;
}

/**
 * One tick of the auto-poster (called every 5 min by scheduler.yml, hourly by Vercel Cron):
 *  1. advances posts that Threads is still processing,
 *  2. if a daily slot is due and not yet served, publishes the best queued post for it
 *     (analysing it with AI first if needed) and follows it until Threads finishes.
 */
export async function runAutopost(origin: string): Promise<AutopostReport> {
  const started = Date.now();
  const now = vnNow();
  const { config, done } = await getScheduleConfig();
  const report: AutopostReport = {
    enabled: config.enabled,
    now: `${now.date} ${String(Math.floor(now.minutes / 60)).padStart(2, '0')}:${String(now.minutes % 60).padStart(2, '0')}`,
    advanced: [],
    slot: null,
    result: null,
    postId: null,
    message: '',
  };

  // 1. Advance anything still processing (manual or automatic).
  let posts = await getPosts();
  for (const p of posts.filter((x) => x.content?.publishStatus === 'PROCESSING')) {
    const c = await pollPublish(p.postId);
    report.advanced.push(`${p.postId}:${c.publishStatus}`);
  }
  for (const p of posts.filter((x) => x.content?.igStatus === 'PROCESSING')) {
    try {
      const c = await pollInstagram(p.postId);
      report.advanced.push(`${p.postId}:IG_${c.igStatus}`);
    } catch {
      // Instagram problems never block Threads posting.
    }
  }

  if (!config.enabled) {
    report.message = 'Tự động đăng đang tắt';
    return report;
  }

  // Record slots that were missed entirely (e.g. GitHub did not run), so they are not posted late.
  const doneSet = new Set(Object.keys(done));
  for (const time of config.slots) {
    const key = slotKey(now.date, time);
    if (!doneSet.has(key) && now.minutes - toMinutes(time) > SLOT_GRACE_MINUTES) {
      await markSlot(done, key, 'MISSED');
      doneSet.add(key);
    }
  }

  const slot = dueSlot(config, doneSet, now);
  if (!slot) {
    report.message = 'Chưa tới khung giờ đăng';
    return report;
  }
  report.slot = slot.key;

  const connection = await getConnection();
  if (!connection.connected) {
    report.message = 'Chưa kết nối tài khoản Threads';
    return report;
  }
  if (report.advanced.some((a) => a.endsWith(':PROCESSING'))) {
    report.message = 'Đang chờ Threads xử lý bài trước, sẽ thử lại ở lượt sau';
    return report;
  }

  // Claim the slot first so overlapping runs can never post twice for it.
  await markSlot(done, slot.key, 'STARTED');
  posts = await getPosts();
  const queue = sortQueue(posts, config.order);

  for (let attempt = 0; attempt < 3; attempt++) {
    const post = pickForSlot(queue, slot.index, config.slots, now.date);
    if (!post) {
      await markSlot(done, slot.key, 'EMPTY');
      report.result = 'EMPTY';
      report.message = 'Hàng đợi trống – không còn bài để đăng';
      return report;
    }
    queue.splice(queue.indexOf(post), 1);
    const outcome = await publishOne(post, posts, origin, slot.key, started);
    report.postId = post.postId;
    if (outcome.status === 'retry-next') {
      report.message = outcome.message;
      continue;
    }
    await markSlot(done, slot.key, outcome.status);
    report.result = outcome.status;
    report.message = outcome.message;
    return report;
  }
  await markSlot(done, slot.key, 'ERROR');
  report.result = 'ERROR';
  return report;
}

async function publishOne(
  post: Post,
  posts: Post[],
  origin: string,
  slot: string,
  started: number,
): Promise<{ status: SlotResult | 'retry-next'; message: string }> {
  let content = post.content;
  if (!content?.analyzedAt) {
    try {
      content = await analyzeAndSave(post, posts);
    } catch {
      // Analysis is optional: fall back to the original caption.
    }
  }

  const aiCaption = content?.caption?.trim() ?? '';
  const caption = aiCaption && threadsTextLength(aiCaption) <= THREADS_TEXT_LIMIT ? aiCaption : post.caption.trim();
  if (threadsTextLength(caption) > THREADS_TEXT_LIMIT) {
    await saveContent(post.postId, { queue: 'FAILED', publishError: 'Caption quá 500 ký tự – hãy rút gọn rồi đưa lại vào hàng đợi.' });
    return { status: 'retry-next', message: 'Caption quá dài, chuyển sang bài khác' };
  }
  const driveIds = post.media.filter((m) => m.driveId).map((m) => m.driveId as string).slice(0, THREADS_CAROUSEL_MAX);

  let result = await startPublish({
    post,
    caption,
    topicTag: content?.topicTag ?? '',
    driveIds,
    origin,
    force: false,
    source: 'AUTO',
    slot,
  }).catch(async (err: unknown) => {
    await saveContent(post.postId, { queue: 'FAILED', publishStatus: 'ERROR', publishError: (err as Error).message });
    return null;
  });
  if (!result || result.publishStatus === 'ERROR') {
    if (result) await saveContent(post.postId, { queue: 'FAILED' });
    return { status: 'retry-next', message: 'Đăng thất bại, chuyển sang bài khác' };
  }

  // Cross-post to Instagram (feed post and/or story) when connected; failures there never block Threads.
  let igBusy = false;
  try {
    const ig = await getInstagram();
    if (ig.connected && (ig.autoFeed || ig.autoStory)) {
      const c = await startInstagram({ post, caption, driveIds, origin, feed: ig.autoFeed, story: ig.autoStory });
      igBusy = c.igStatus === 'PROCESSING';
    }
  } catch {
    igBusy = false;
  }

  // Follow Threads' (and Instagram's) processing while there is time; the next tick continues otherwise.
  while ((result.publishStatus === 'PROCESSING' || igBusy) && Date.now() - started < RUN_BUDGET_MS) {
    await sleep(10_000);
    if (result.publishStatus === 'PROCESSING') result = await pollPublish(post.postId);
    if (igBusy) {
      try {
        igBusy = (await pollInstagram(post.postId)).igStatus === 'PROCESSING';
      } catch {
        igBusy = false;
      }
    }
  }
  if (result.publishStatus === 'PUBLISHED') return { status: 'PUBLISHED', message: `Đã đăng ${result.threadsPermalink}` };
  if (result.publishStatus === 'ERROR') {
    await saveContent(post.postId, { queue: 'FAILED' });
    return { status: 'ERROR', message: result.publishError };
  }
  return { status: 'STARTED', message: 'Threads vẫn đang xử lý, lượt sau sẽ hoàn tất' };
}
