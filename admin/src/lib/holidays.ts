// Holiday calendar (pure, client-safe): drives the shop's automatic theme, which products come first,
// and which products the auto-poster picks as a holiday approaches. Nothing here needs switching on or off.
import { lunarToSolar } from './lunar';

/** The shop wears a holiday's theme from this many days before it to this many days after. */
export const HOLIDAY_WINDOW_DAYS = 10;
/** Products made for a holiday this close (but not in its window yet) are kept for it while others can go first. */
export const HOLIDAY_RESERVE_DAYS = 45;

export interface HolidayTheme {
  /** Main colour for prices, buttons and links; must stay readable on white. */
  accent: string;
  canvas: string;
  /** Hero gradient; must stay dark enough for white text. */
  hero: [string, string];
  /** Fairy-light colours. */
  lights: [string, string, string];
  /** What drifts down the hero. */
  falling: string[];
}

export interface Holiday {
  /** Also the id of the matching highlight group (lib/highlights.ts), which is how products are tagged. */
  id: string;
  label: string;
  emoji: string;
  headline: string;
  /** Groups to fall back on when no product is tagged with the holiday itself. */
  related: string[];
  dateIn: (year: number) => string;
  theme: HolidayTheme;
}

const fixed = (mmdd: string) => (year: number) => `${year}-${mmdd}`;

export const HOLIDAYS: Holiday[] = [
  {
    id: 'nam-moi', label: 'Năm mới', emoji: '🎆', headline: 'Năm mới, diện mạo mới', related: ['du-tiec'], dateIn: fixed('01-01'),
    theme: { accent: '#5b3bb0', canvas: '#f6f4fb', hero: ['#17153f', '#4a2c8f'], lights: ['#ffd54f', '#b388ff', '#80d8ff'], falling: ['✨', '🎉', '⭐'] },
  },
  {
    id: 'tet', label: 'Tết', emoji: '🧧', headline: 'Diện đồ xinh, đón Tết rực rỡ', related: ['xuan'], dateIn: (y) => lunarToSolar(y, 1, 1),
    theme: { accent: '#c21f1f', canvas: '#fff6ea', hero: ['#8e1212', '#c92a1a'], lights: ['#ffca28', '#ff7043', '#ffe082'], falling: ['🌸', '🧧', '🌼'] },
  },
  {
    id: 'valentine', label: 'Valentine', emoji: '💝', headline: 'Xinh hết nấc cho buổi hẹn 14/2', related: ['tieu-thu'], dateIn: fixed('02-14'),
    theme: { accent: '#c2255c', canvas: '#fff3f6', hero: ['#8f1144', '#c92d66'], lights: ['#ff8fab', '#ffffff', '#ff4d6d'], falling: ['💗', '💕', '🌹'] },
  },
  {
    id: '8-3', label: 'Mùng 8/3', emoji: '💐', headline: '8/3 – tự thưởng cho mình thật đẹp', related: ['20-10', 'tieu-thu'], dateIn: fixed('03-08'),
    theme: { accent: '#a8327f', canvas: '#fcf4fb', hero: ['#6d2377', '#b0357a'], lights: ['#f8bbd0', '#ce93d8', '#fff59d'], falling: ['🌸', '🌷', '💐'] },
  },
  {
    id: '30-4', label: 'Lễ 30/4 – 1/5', emoji: '🏖️', headline: 'Đồ xinh lên đường nghỉ lễ', related: ['he', 'dao-pho'], dateIn: fixed('04-30'),
    theme: { accent: '#c22a1b', canvas: '#fff7ee', hero: ['#96180f', '#c23a14'], lights: ['#ffd600', '#ff7043', '#ffffff'], falling: ['⭐', '🌟', '🎈'] },
  },
  {
    id: '2-9', label: 'Quốc khánh 2/9', emoji: '⭐', headline: 'Rực rỡ xuống phố mừng 2/9', related: ['dao-pho', 'he'], dateIn: fixed('09-02'),
    theme: { accent: '#bf2018', canvas: '#fff6ec', hero: ['#8f1010', '#c02a16'], lights: ['#ffd600', '#ffffff', '#ff5252'], falling: ['⭐', '🎈', '🌟'] },
  },
  {
    id: 'tuu-truong', label: 'Tựu trường', emoji: '🎒', headline: 'Tủ đồ mới cho năm học mới', related: ['basic', 'han-quoc'], dateIn: fixed('09-05'),
    theme: { accent: '#17659f', canvas: '#f1f8fc', hero: ['#0b3f70', '#1a6ca8'], lights: ['#4fc3f7', '#ffee58', '#ffffff'], falling: ['📚', '✏️', '🍀'] },
  },
  {
    id: 'trung-thu', label: 'Trung thu', emoji: '🏮', headline: 'Lên đồ dạo phố đêm trăng', related: ['thu'], dateIn: (y) => lunarToSolar(y, 8, 15),
    theme: { accent: '#b0480c', canvas: '#fff7e8', hero: ['#4a1a10', '#a84510'], lights: ['#ffb300', '#ff7043', '#fff176'], falling: ['🏮', '🌟', '🍂'] },
  },
  {
    id: '20-10', label: 'Ngày 20/10', emoji: '🌷', headline: '20/10 – ngày của những cô gái xinh', related: ['8-3', 'tieu-thu'], dateIn: fixed('10-20'),
    theme: { accent: '#b8255f', canvas: '#fff4f7', hero: ['#7c1140', '#b93268'], lights: ['#f48fb1', '#fff59d', '#ffffff'], falling: ['🌷', '🌸', '💗'] },
  },
  {
    id: 'halloween', label: 'Halloween', emoji: '🎃', headline: 'Lên đồ cực chất đêm Halloween', related: ['ca-tinh'], dateIn: fixed('10-31'),
    theme: { accent: '#b54708', canvas: '#f8f4f9', hero: ['#1b1030', '#55277d'], lights: ['#ff9100', '#b388ff', '#76ff03'], falling: ['🎃', '🦇', '👻'] },
  },
  {
    id: '20-11', label: 'Ngày 20/11', emoji: '📖', headline: 'Thanh lịch mừng ngày Nhà giáo', related: ['cong-so'], dateIn: fixed('11-20'),
    theme: { accent: '#23705f', canvas: '#f3faf6', hero: ['#123f37', '#25705f'], lights: ['#ffd54f', '#a5d6a7', '#ffffff'], falling: ['💐', '🍃', '🌼'] },
  },
  {
    id: 'noel', label: 'Giáng sinh', emoji: '🎄', headline: 'Lên đồ lung linh đón Giáng sinh', related: ['dong'], dateIn: fixed('12-25'),
    theme: { accent: '#b3261e', canvas: '#f3f7f2', hero: ['#0b3527', '#17604a'], lights: ['#ff5252', '#ffd54f', '#69f0ae'], falling: ['❄\uFE0E', '❄\uFE0E', '⭐'] },
  },
];

export interface HolidayOccurrence {
  holiday: Holiday;
  /** YYYY-MM-DD */
  date: string;
  /** Days from the reference date: positive = still to come, 0 = today, negative = passed. */
  days: number;
}

const dayNumber = (date: string) => Date.parse(`${date}T00:00:00Z`) / 86_400_000;
const occurrenceCache = new Map<string, string>();

function dateIn(h: Holiday, year: number): string {
  const key = `${h.id}:${year}`;
  let date = occurrenceCache.get(key);
  if (!date) occurrenceCache.set(key, (date = h.dateIn(year)));
  return date;
}

/** Occurrences from `before` days ago to `after` days ahead of a date, in calendar order. */
export function holidaysAround(today: string, before: number, after: number): HolidayOccurrence[] {
  const year = Number(today.slice(0, 4));
  const base = dayNumber(today);
  return [year - 1, year, year + 1]
    .flatMap((y) => HOLIDAYS.map((holiday) => ({ holiday, date: dateIn(holiday, y) })))
    .map((o) => ({ ...o, days: dayNumber(o.date) - base }))
    .filter((o) => o.days >= -before && o.days <= after)
    .sort((a, b) => a.days - b.days);
}

/** Holidays whose ±10-day window covers this date; the closest first (the coming one wins a tie). */
export function activeHolidays(today: string): HolidayOccurrence[] {
  return holidaysAround(today, HOLIDAY_WINDOW_DAYS, HOLIDAY_WINDOW_DAYS).sort(
    (a, b) => Math.abs(a.days) - Math.abs(b.days) || b.days - a.days,
  );
}

/** Below this many tagged products, a holiday collection is topped up from its related groups. */
const COLLECTION_MIN = 4;

/** A holiday's collection: the items tagged for it, then (when those are few) items of its related groups. */
export function forHoliday<T extends { highlights: readonly string[] }>(items: T[], holiday: Holiday): T[] {
  const own = items.filter((p) => p.highlights.includes(holiday.id));
  if (own.length >= COLLECTION_MIN) return own;
  return [...own, ...items.filter((p) => !own.includes(p) && p.highlights.some((h) => holiday.related.includes(h)))];
}

/**
 * How strongly a product should be posted on a date:
 *  > 0  made for a holiday at most 10 days ahead (closer holiday = higher; own tag beats related groups),
 *    0  no holiday reason,
 *   -1  made for a holiday coming up later: keep it for then if anything else can be posted.
 * Holidays already over give no priority: nobody shops for them any more.
 */
export function holidayPriority(highlights: readonly string[], coming: HolidayOccurrence[]): number {
  let best = 0;
  let reserved = false;
  for (const { holiday, days } of coming) {
    const own = highlights.includes(holiday.id);
    if (days <= HOLIDAY_WINDOW_DAYS) {
      if (own) best = Math.max(best, 100 - days);
      else if (highlights.some((h) => holiday.related.includes(h))) best = Math.max(best, 50 - days);
    } else if (own) reserved = true;
  }
  return best > 0 ? best : reserved ? -1 : 0;
}

export const comingHolidays = (date: string) => holidaysAround(date, 0, HOLIDAY_RESERVE_DAYS);
