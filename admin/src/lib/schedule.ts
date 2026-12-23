// Auto-post scheduling logic (pure, client-safe): used by the cron job and the schedule page.
import { comingHolidays, holidayPriority } from './holidays';
import type { Post } from './types';

export type QueueOrder = 'score' | 'newest' | 'oldest';

export interface ScheduleConfig {
  enabled: boolean;
  /** Daily posting times, "HH:MM" Vietnam time, sorted. */
  slots: string[];
  order: QueueOrder;
}

/** Late morning, lunch break and evening – the three windows Vietnamese shoppers browse most. */
export const DEFAULT_SLOTS = ['08:30', '12:00', '20:30'];
export const MAX_SLOTS = 6;
/** A slot may still be served this long after its time (the backup cron can come up to 89 min after it). */
export const SLOT_GRACE_MINUTES = 120;
export const TIME_ZONE = 'Asia/Ho_Chi_Minh';

export function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

export function parseSlots(input: string | string[]): string[] {
  const parts = Array.isArray(input) ? input : input.split(/[,\s]+/);
  const valid = parts
    .map((p) => p.trim())
    .map((p) => /^(\d{1,2}):(\d{2})$/.exec(p))
    .filter((m): m is RegExpExecArray => m !== null && Number(m[1]) < 24 && Number(m[2]) < 60)
    .map((m) => `${m[1]?.padStart(2, '0')}:${m[2]}`);
  return [...new Set(valid)].sort((a, b) => toMinutes(a) - toMinutes(b)).slice(0, MAX_SLOTS);
}

/** First time mentioned in the AI's "best time" text, e.g. "20:00 - 21:30 …" → 1200, "19h tối" → 1140. */
export function preferredMinutes(bestTime: string): number | null {
  const re = /(\d{1,2})\s*(?::|h|giờ)\s*(\d{2})?/gi;
  for (const m of bestTime.matchAll(re)) {
    const h = Number(m[1]);
    const min = m[2] ? Number(m[2]) : 0;
    if (h < 24 && min < 60) return h * 60 + min;
  }
  return null;
}

/** Index of the slot closest to the AI-suggested time (null when the AI gave no time). */
export function preferredSlotIndex(post: Post, slots: string[]): number | null {
  const pref = preferredMinutes(post.content?.bestTime ?? '');
  if (pref === null || slots.length === 0) return null;
  let best = 0;
  let bestDist = Infinity;
  slots.forEach((s, i) => {
    const d = Math.abs(toMinutes(s) - pref);
    if (d < bestDist) {
      best = i;
      bestDist = d;
    }
  });
  return best;
}

/** Posts the auto-poster may publish: not yet posted, not excluded, with stored media (or text). */
export function isQueueable(post: Post): boolean {
  const c = post.content;
  if (c?.publishStatus === 'PUBLISHED' || c?.publishStatus === 'PROCESSING') return false;
  if (c?.queue === 'SKIP' || c?.queue === 'FAILED') return false;
  const stored = post.media.filter((m) => m.driveId).length;
  if (post.media.length > 0) return stored > 0;
  return Boolean(post.caption.trim() || c?.caption.trim());
}

export function sortQueue(posts: Post[], order: QueueOrder): Post[] {
  const list = posts.filter(isQueueable);
  return list.sort((a, b) => {
    if (order === 'score') {
      const d = (b.content?.score ?? 0) - (a.content?.score ?? 0);
      if (d !== 0) return d;
      return (b.postedAt || '').localeCompare(a.postedAt || '');
    }
    const cmp = (a.postedAt || '').localeCompare(b.postedAt || '');
    return order === 'oldest' ? cmp : -cmp;
  });
}

/**
 * Products for the nearest coming holiday go first (see holidayPriority). Among equals, prefers the first
 * queued post whose AI-suggested time falls in this slot; otherwise the next in line.
 */
export function pickForSlot(queue: Post[], slotIndex: number, slots: string[], date: string): Post | undefined {
  const coming = comingHolidays(date);
  const priorities = queue.map((p) => holidayPriority(p.content?.highlights ?? [], coming));
  const top = Math.max(...priorities);
  const best = queue.filter((_, i) => priorities[i] === top);
  return best.find((p) => preferredSlotIndex(p, slots) === slotIndex) ?? best[0];
}

export interface VnNow {
  date: string; // YYYY-MM-DD
  minutes: number;
}

export function vnNow(at: Date = new Date()): VnNow {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(at);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
  return { date: `${get('year')}-${get('month')}-${get('day')}`, minutes: Number(get('hour')) * 60 + Number(get('minute')) };
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export const slotKey = (date: string, time: string) => `${date}@${time}`;

export interface PlannedSlot {
  key: string;
  date: string;
  time: string;
  slotIndex: number;
  post: Post | null;
  /** True when the AI-suggested time of the post matches this slot. */
  matchesAi: boolean;
}

/** The upcoming schedule as the auto-poster will run it (skipping slots already served today). */
export function planUpcoming(posts: Post[], cfg: ScheduleConfig, done: ReadonlySet<string>, now: VnNow, count: number): PlannedSlot[] {
  const queue = sortQueue(posts, cfg.order);
  const out: PlannedSlot[] = [];
  if (cfg.slots.length === 0) return out;
  for (let day = 0; out.length < count && day < 400; day++) {
    const date = addDays(now.date, day);
    for (let i = 0; i < cfg.slots.length && out.length < count; i++) {
      const time = cfg.slots[i] as string;
      const key = slotKey(date, time);
      if (done.has(key)) continue;
      if (day === 0 && toMinutes(time) + SLOT_GRACE_MINUTES < now.minutes) continue;
      const post = pickForSlot(queue, i, cfg.slots, date) ?? null;
      if (post) queue.splice(queue.indexOf(post), 1);
      out.push({ key, date, time, slotIndex: i, post, matchesAi: post ? preferredSlotIndex(post, cfg.slots) === i : false });
      if (!post) return out;
    }
  }
  return out;
}

/** The slot that should be served right now, if any (its time has passed, within the grace window). */
export function dueSlot(cfg: ScheduleConfig, done: ReadonlySet<string>, now: VnNow): { key: string; time: string; index: number } | null {
  for (let i = cfg.slots.length - 1; i >= 0; i--) {
    const time = cfg.slots[i] as string;
    const start = toMinutes(time);
    const key = slotKey(now.date, time);
    if (start <= now.minutes && now.minutes - start <= SLOT_GRACE_MINUTES && !done.has(key)) return { key, time, index: i };
  }
  return null;
}
