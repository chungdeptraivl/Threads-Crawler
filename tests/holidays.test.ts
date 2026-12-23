import { describe, expect, it } from 'vitest';
import { activeHolidays, comingHolidays, forHoliday, HOLIDAYS, holidayPriority } from '../admin/src/lib/holidays.js';
import { HIGHLIGHTS } from '../admin/src/lib/highlights.js';
import { lunarToSolar } from '../admin/src/lib/lunar.js';
import { pickForSlot, planUpcoming } from '../admin/src/lib/schedule.js';
import { emptyContent, type Post } from '../admin/src/lib/types.js';

const SLOTS = ['08:30', '12:00', '20:30'];

function post(postId: string, highlights: string[], score = 5, bestTime = ''): Post {
  return {
    postId,
    pageUsername: 'shop',
    authorUsername: 'shop',
    postUrl: '',
    caption: postId,
    mediaType: 'TEXT',
    mediaCount: 0,
    media: [],
    postedAt: '2026-12-01',
    crawledAt: '',
    crawlStatus: '',
    content: { ...emptyContent(postId), highlights, score, bestTime },
  };
}

const themeOn = (date: string) => activeHolidays(date)[0]?.holiday.id;

describe('lunarToSolar', () => {
  it('matches known Tết dates, including years where Vietnam differs from China', () => {
    const tet: Record<number, string> = {
      1985: '1985-01-21', 2007: '2007-02-17', 2020: '2020-01-25', 2023: '2023-01-22', 2024: '2024-02-10', 2025: '2025-01-29',
      2026: '2026-02-17', 2027: '2027-02-06', 2028: '2028-01-26', 2029: '2029-02-13', 2030: '2030-02-02',
    };
    for (const [year, date] of Object.entries(tet)) expect(lunarToSolar(Number(year), 1, 1)).toBe(date);
  });

  it('matches known Mid-Autumn dates, including leap-month years', () => {
    expect(lunarToSolar(2020, 8, 15)).toBe('2020-10-01');
    expect(lunarToSolar(2023, 8, 15)).toBe('2023-09-29');
    expect(lunarToSolar(2024, 8, 15)).toBe('2024-09-17');
    expect(lunarToSolar(2025, 8, 15)).toBe('2025-10-06');
    expect(lunarToSolar(2026, 8, 15)).toBe('2026-09-25');
  });
});

describe('activeHolidays', () => {
  it('opens 10 days before and closes 10 days after', () => {
    expect(themeOn('2026-02-25')).toBe('tet');
    expect(themeOn('2026-10-09')).toBeUndefined();
    expect(themeOn('2026-10-10')).toBe('20-10');
    expect(themeOn('2026-11-30')).toBe('20-11');
    expect(themeOn('2026-12-01')).toBeUndefined();
  });

  it('switches to the closest holiday when windows overlap, across the year end', () => {
    expect(themeOn('2026-12-23')).toBe('noel');
    expect(themeOn('2026-12-28')).toBe('noel');
    expect(themeOn('2026-12-29')).toBe('nam-moi');
    expect(themeOn('2027-01-03')).toBe('nam-moi');
  });

  it('only uses ids that exist as highlight groups', () => {
    const ids = new Set(HIGHLIGHTS.map((h) => h.id));
    for (const h of HOLIDAYS) for (const id of [h.id, ...h.related]) expect(ids.has(id), id).toBe(true);
  });
});

describe('forHoliday', () => {
  it('puts tagged products first and tops up from related groups only when they are few', () => {
    const noel = HOLIDAYS.find((h) => h.id === 'noel')!;
    const a = { highlights: ['noel'] };
    const b = { highlights: ['dong'] };
    expect(forHoliday([b, a], noel)).toEqual([a, b]);
    const many = Array.from({ length: 4 }, () => ({ highlights: ['noel'] }));
    expect(forHoliday([b, ...many], noel)).toEqual(many);
    expect(forHoliday([{ highlights: ['he'] }], noel)).toEqual([]);
  });
});

describe('holiday-aware scheduling', () => {
  it('ranks the nearest coming holiday first and ignores holidays that are over', () => {
    const on = (date: string, ids: string[]) => holidayPriority(ids, comingHolidays(date));
    expect(on('2026-12-23', ['noel'])).toBeGreaterThan(on('2026-12-23', ['nam-moi']));
    expect(on('2026-12-23', ['nam-moi'])).toBeGreaterThan(on('2026-12-23', ['dong']));
    expect(on('2026-12-23', ['dong'])).toBeGreaterThan(0);
    expect(on('2026-12-26', ['noel'])).toBe(0);
    expect(on('2026-12-23', ['8-3'])).toBe(0);
    expect(on('2026-12-23', ['tet'])).toBe(-1);
  });

  it('beats score and AI time, but AI time still decides among holiday products', () => {
    const queue = [post('top', [], 10, '20:30'), post('noel-am', ['noel'], 6, '08:30'), post('noel-pm', ['noel'], 5, '20:30')];
    expect(pickForSlot(queue, 2, SLOTS, '2026-12-23')?.postId).toBe('noel-pm');
    expect(pickForSlot(queue, 2, SLOTS, '2026-11-01')?.postId).toBe('top');
    expect(pickForSlot([], 0, SLOTS, '2026-12-23')).toBeUndefined();
  });

  it('keeps products of a later holiday for last, without leaving slots empty', () => {
    const posts = [post('tet', ['tet'], 10), post('plain', [], 1), post('noel', ['noel'], 1)];
    const plan = planUpcoming(posts, { enabled: true, slots: SLOTS, order: 'score' }, new Set(), { date: '2026-12-24', minutes: 0 }, 3);
    expect(plan.map((s) => s.post?.postId)).toEqual(['noel', 'plain', 'tet']);
  });
});
