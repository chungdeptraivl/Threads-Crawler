// Post statistics (pure, client-safe): turns METRICS snapshots into per-post progress and advice.
import { vnNow } from './schedule';

export type MetricKind = 'OWN_POST' | 'SHOP_POST' | 'OWN_PAGE' | 'SHOP_PAGE';
export type Platform = 'THREADS' | 'INSTAGRAM';

/** One METRICS row (written by the crawler, and by this admin for Instagram). null = not shown by the platform. */
export interface Snapshot {
  capturedAt: string;
  platform: Platform;
  kind: MetricKind;
  postId: string;
  pageUsername: string;
  views: number | null;
  likes: number | null;
  replies: number | null;
  reposts: number | null;
  quotes: number | null;
  shares: number | null;
  followers: number | null;
}

/** What is known about a post besides its numbers. */
export interface PostInfo {
  kind: 'OWN_POST' | 'SHOP_POST';
  postId: string;
  pageUsername: string;
  title: string;
  category: string;
  postedAt: string;
  url: string;
  thumbId: string | null;
  /** SHOP_POST only: already published on the own account / still waiting in the queue. */
  published: boolean;
  queued: boolean;
}

export interface Point {
  t: string;
  views: number;
  interactions: number;
}

export interface Advice {
  tone: 'good' | 'warn' | 'info';
  text: string;
}

export interface PostStats extends PostInfo {
  views: number | null;
  likes: number;
  replies: number;
  reposts: number;
  quotes: number;
  shares: number;
  interactions: number;
  /** Interactions per view, in percent. */
  rate: number | null;
  /** Views gained in the last 24 hours (null until there is an older measurement to compare with). */
  gain24h: number | null;
  ageHours: number;
  measuredAt: string;
  /** The post can no longer be opened by the public (deleted, or the page went private). */
  removed: boolean;
  points: Point[];
  /** OWN_POST only: views of the shop's original post. */
  sourceViews: number | null;
  instagram: { likes: number; comments: number; views: number | null } | null;
  advice: Advice[];
}

export interface PageStats {
  username: string;
  own: boolean;
  followers: number | null;
  /** Compared with the oldest measurement of the last 7 days. */
  followersGain: number | null;
  posts: number;
  totalViews: number;
  medianViews: number | null;
  interactions: number;
  rate: number | null;
}

export interface Suggestion extends Advice {
  title: string;
  links: { href: string; label: string }[];
}

const HOUR = 3_600_000;
/** Below this many finished posts, comparisons say more about luck than about the posts. */
export const MIN_PEERS = 5;

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? (s[m] as number) : ((s[m - 1] as number) + (s[m] as number)) / 2;
}

const interactionsOf = (s: Snapshot): number => (s.likes ?? 0) + (s.replies ?? 0) + (s.reposts ?? 0) + (s.quotes ?? 0) + (s.shares ?? 0);
const rateOf = (interactions: number, views: number | null): number | null => (views ? (interactions / views) * 100 : null);
const isEmpty = (s: Snapshot): boolean => s.views === null && s.likes === null && s.replies === null;
export const fmt = (n: number): string => Math.round(n).toLocaleString('vi-VN');
export const fmtRate = (r: number | null): string => (r === null ? '–' : `${r.toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%`);

export const DAY_PARTS = [
  { label: 'Sáng 5–11h', from: 5, to: 11 },
  { label: 'Trưa 11–14h', from: 11, to: 14 },
  { label: 'Chiều 14–18h', from: 14, to: 18 },
  { label: 'Tối 18–23h', from: 18, to: 23 },
  { label: 'Khuya 23–5h', from: 23, to: 29 },
] as const;

export function dayPart(iso: string): string {
  const h = Math.floor(vnNow(new Date(iso)).minutes / 60);
  return DAY_PARTS.find((p) => (h >= p.from && h < p.to) || (h + 24 >= p.from && h + 24 < p.to))?.label ?? '';
}

/** Median views per group, best first; only posts that had a full day to collect views. */
export function groupViews(posts: PostStats[], keyOf: (p: PostStats) => string): { label: string; median: number; count: number }[] {
  const groups = new Map<string, number[]>();
  for (const p of posts) {
    const key = keyOf(p);
    if (p.views === null || p.ageHours < 24 || !key) continue;
    groups.set(key, [...(groups.get(key) ?? []), p.views]);
  }
  return [...groups].map(([label, v]) => ({ label, median: Math.round(median(v) as number), count: v.length })).sort((a, b) => b.median - a.median);
}

function statsOf(info: PostInfo, snaps: Snapshot[], now: number): PostStats | null {
  const threads = snaps.filter((s) => s.platform === 'THREADS').sort((a, b) => a.capturedAt.localeCompare(b.capturedAt));
  const newest = threads.at(-1);
  if (!newest) return null;
  const seen = threads.filter((s) => !isEmpty(s));
  const last = seen.at(-1);
  const posted = Date.parse(info.postedAt);
  const ageHours = Number.isFinite(posted) ? Math.max(0, (now - posted) / HOUR) : Infinity;
  const points: Point[] = seen.filter((s) => s.views !== null).map((s) => ({ t: s.capturedAt, views: s.views as number, interactions: interactionsOf(s) }));
  const views = points.at(-1)?.views ?? null;

  let gain24h: number | null = null;
  if (views !== null && ageHours <= 24) gain24h = views;
  else if (views !== null) {
    // Runs are 2 hours apart and older posts are measured about daily.
    const before = points.filter((p) => now - Date.parse(p.t) >= 22 * HOUR && now - Date.parse(p.t) <= 50 * HOUR).at(-1);
    if (before) {
      const days = Math.max(1, (Date.parse(points.at(-1)?.t ?? '') - Date.parse(before.t)) / (24 * HOUR));
      gain24h = Math.max(0, Math.round((views - before.views) / days));
    }
  }
  // Every post starts at zero views, so a post measured from its first days gets its real starting point.
  const first = points[0];
  if (first && Number.isFinite(posted) && Date.parse(first.t) - posted <= 72 * HOUR && Date.parse(first.t) > posted) {
    points.unshift({ t: new Date(posted).toISOString(), views: 0, interactions: 0 });
  }
  const ig = snaps.filter((s) => s.platform === 'INSTAGRAM').sort((a, b) => a.capturedAt.localeCompare(b.capturedAt)).at(-1);
  const interactions = last ? interactionsOf(last) : 0;
  return {
    ...info,
    views,
    likes: last?.likes ?? 0,
    replies: last?.replies ?? 0,
    reposts: last?.reposts ?? 0,
    quotes: last?.quotes ?? 0,
    shares: last?.shares ?? 0,
    interactions,
    rate: rateOf(interactions, views),
    gain24h,
    ageHours,
    measuredAt: newest.capturedAt,
    removed: isEmpty(newest),
    points,
    sourceViews: null,
    instagram: ig ? { likes: ig.likes ?? 0, comments: ig.replies ?? 0, views: ig.views } : null,
    advice: [],
  };
}

/** Advice for one own post, comparing it with the account's other posts that are at least a day old. */
export function adviseOwn(p: PostStats, own: PostStats[]): Advice[] {
  if (p.removed) return [{ tone: 'warn', text: 'Bài không còn mở được công khai trên Threads. Kiểm tra xem bài có bị gỡ không.' }];
  const out: Advice[] = [];
  if (p.replies > 0) out.push({ tone: 'warn', text: `Có ${p.replies} bình luận. Trả lời sớm và mời khách nhắn tin: đây là người dễ mua nhất, và bài có trao đổi thường được hiện thêm.` });
  if (p.views === null) return out;
  if (p.ageHours < 24) {
    out.push({ tone: 'info', text: `Bài mới đăng ${Math.max(1, Math.floor(p.ageHours))} giờ. Đợi đủ 24 giờ rồi hãy đánh giá.` });
    return out;
  }
  const peers = own.filter((o) => o.postId !== p.postId && !o.removed && o.views !== null && o.ageHours >= 24);
  if (peers.length < MIN_PEERS) {
    out.push({ tone: 'info', text: `Cần ít nhất ${MIN_PEERS} bài khác đã đăng quá 24 giờ để so sánh (hiện có ${peers.length}).` });
  } else {
    const typical = median(peers.map((o) => o.views as number)) as number;
    const typicalRate = median(peers.map((o) => o.rate ?? 0)) as number;
    if (p.views >= typical * 1.5) {
      out.push({ tone: 'good', text: `Được xem nhiều hơn mức thường (${fmt(p.views)} so với ${fmt(typical)}). Nên đăng thêm mẫu cùng nhóm ${p.category || 'này'}, và đăng lại mẫu này với ảnh khác sau 1–2 tuần.` });
    } else if (p.views <= typical * 0.6) {
      out.push({ tone: 'warn', text: `Ít người thấy (${fmt(p.views)} so với mức thường ${fmt(typical)}). Thử đăng lại ở khung giờ khác, đổi ảnh đầu và viết lại câu mở đầu.` });
    }
    const rate = p.rate ?? 0;
    // Judging the rate needs enough views: one like more or less must not flip the verdict.
    if (p.views >= 100 && rate < typicalRate * 0.6) {
      out.push({ tone: 'warn', text: `Có người xem nhưng ít tương tác (${fmtRate(rate)}, thường ${fmtRate(typicalRate)}). Ghi rõ giá và size, kết bài bằng một câu hỏi như “Bạn thích màu nào?”.` });
    } else if (p.views >= 100 && rate >= typicalRate * 1.5 && rate > 0) {
      out.push({ tone: 'good', text: `Tỉ lệ tương tác cao (${fmtRate(rate)}, thường ${fmtRate(typicalRate)}). Đưa mẫu này lên story hoặc ghim đầu trang để thêm người thấy.` });
    }
  }
  if (p.gain24h !== null && p.ageHours >= 72 && p.gain24h <= Math.max(1, p.views * 0.01)) {
    out.push({ tone: 'info', text: 'Bài gần như đã dừng tăng. Muốn bán tiếp mẫu này thì đăng bài mới, không cần sửa bài cũ.' });
  }
  if (out.length === 0) out.push({ tone: 'info', text: 'Bài đang ở mức bình thường so với các bài khác của bạn.' });
  return out;
}

export interface Engagement {
  posts: PostStats[];
  pages: PageStats[];
  suggestions: Suggestion[];
  /** Views gained per Vietnam day by the own account's posts. */
  daily: { date: string; views: number }[];
  firstMeasured: string;
  lastMeasured: string;
}

export function buildEngagement(infos: PostInfo[], snapshots: Snapshot[], days: string[], now: number): Engagement {
  const byPost = new Map<string, Snapshot[]>();
  for (const s of snapshots) {
    if (!s.postId) continue;
    const key = `${s.kind}:${s.postId}`;
    const list = byPost.get(key);
    if (list) list.push(s);
    else byPost.set(key, [s]);
  }
  const posts = infos.map((i) => statsOf(i, byPost.get(`${i.kind}:${i.postId}`) ?? [], now)).filter((p): p is PostStats => p !== null);
  const own = posts.filter((p) => p.kind === 'OWN_POST');
  const shop = posts.filter((p) => p.kind === 'SHOP_POST');
  const source = new Map(shop.map((p) => [p.postId, p.views]));
  for (const p of own) {
    p.sourceViews = source.get(p.postId) ?? null;
    p.advice = adviseOwn(p, own);
  }

  const daily = new Map(days.map((d) => [d, 0]));
  for (const p of own) {
    for (let i = 1; i < p.points.length; i++) {
      const [a, b] = [p.points[i - 1] as Point, p.points[i] as Point];
      // A post first measured late: its earlier views cannot be told apart by day.
      if (i === 1 && a.views === 0 && Date.parse(b.t) - Date.parse(a.t) > 12 * HOUR) continue;
      const day = vnNow(new Date(b.t)).date;
      if (daily.has(day)) daily.set(day, (daily.get(day) ?? 0) + Math.max(0, b.views - a.views));
    }
  }

  const pageRows = snapshots.filter((s) => s.platform === 'THREADS' && s.followers !== null).sort((a, b) => a.capturedAt.localeCompare(b.capturedAt));
  const names = new Map<string, boolean>();
  for (const s of pageRows) names.set(s.pageUsername, s.kind === 'OWN_PAGE');
  for (const p of posts) names.set(p.pageUsername, p.kind === 'OWN_POST');
  const pages: PageStats[] = [...names].map(([username, isOwn]) => {
    const list = (isOwn ? own : shop).filter((p) => p.pageUsername === username);
    const live = list.filter((p) => p.views !== null);
    const rows = pageRows.filter((s) => s.pageUsername === username);
    const week = rows.filter((s) => now - Date.parse(s.capturedAt) <= 7 * 24 * HOUR);
    const followers = rows.at(-1)?.followers ?? null;
    const totalViews = live.reduce((n, p) => n + (p.views as number), 0);
    const interactions = live.reduce((n, p) => n + p.interactions, 0);
    return {
      username,
      own: isOwn,
      followers,
      followersGain: week.length > 1 && followers !== null ? followers - (week[0]?.followers as number) : null,
      posts: live.length,
      totalViews,
      medianViews: median(live.map((p) => p.views as number)),
      interactions,
      rate: rateOf(interactions, totalViews),
    };
  });
  pages.sort((a, b) => Number(b.own) - Number(a.own) || b.totalViews - a.totalViews);

  const times = snapshots.map((s) => s.capturedAt).sort();
  return {
    posts,
    pages,
    suggestions: suggest(own, shop),
    daily: [...daily].map(([date, views]) => ({ date, views })),
    firstMeasured: times[0] ?? '',
    lastMeasured: times.at(-1) ?? '',
  };
}

const link = (p: PostStats, extra = '') => ({ href: `/posts/${p.postId}`, label: `${p.title}${extra}` });

function suggest(own: PostStats[], shop: PostStats[]): Suggestion[] {
  const out: Suggestion[] = [];
  const gone = shop.filter((p) => p.removed && p.queued);
  if (gone.length > 0) {
    out.push({
      tone: 'warn',
      title: `${gone.length} bài đang chờ đăng nhưng shop đã gỡ bài gốc`,
      text: 'Có thể shop đã hết hàng. Hỏi lại shop, hoặc bấm “Bỏ qua” trong Lịch đăng để khỏi bán mẫu không còn.',
      links: gone.slice(0, 5).map((p) => link(p)),
    });
  }
  const talked = own.filter((p) => p.replies > 0 && !p.removed);
  if (talked.length > 0) {
    out.push({
      tone: 'warn',
      title: 'Trả lời bình luận',
      text: `${talked.length} bài của bạn có người bình luận.`,
      links: talked.sort((a, b) => b.replies - a.replies).slice(0, 5).map((p) => link(p, ` (${p.replies})`)),
    });
  }
  const typicalShop = median(shop.filter((p) => p.views !== null && p.ageHours >= 24).map((p) => p.views as number));
  const hits = shop
    .filter((p) => p.queued && !p.removed && p.views !== null && typicalShop !== null && p.views >= typicalShop * 1.5)
    .sort((a, b) => (b.views as number) - (a.views as number));
  if (hits.length > 0) {
    out.push({
      tone: 'good',
      title: 'Nên đăng sớm: mẫu đang được xem nhiều bên shop nguồn',
      text: `Các bài này được xem gấp rưỡi trở lên so với mức thường của shop nguồn (${fmt(typicalShop as number)} lượt) mà bạn chưa đăng.`,
      links: hits.slice(0, 5).map((p) => link(p, ` (${fmt(p.views as number)} lượt xem)`)),
    });
  }
  const best = (posts: PostStats[], keyOf: (p: PostStats) => string) => {
    const groups = groupViews(posts, keyOf).filter((g) => g.count >= 3);
    return groups.length >= 2 && (groups[0]?.median ?? 0) >= (groups[1]?.median ?? 0) * 1.2 ? groups[0] : undefined;
  };
  const ownTime = best(own, (p) => dayPart(p.postedAt));
  const shopTime = best(shop, (p) => dayPart(p.postedAt));
  const time = ownTime ?? shopTime;
  if (time) {
    out.push({
      tone: 'info',
      title: `Khung giờ tốt nhất: ${time.label}`,
      text: `${ownTime ? 'Bài của bạn' : 'Bài của shop nguồn'} đăng giờ này thường được ${fmt(time.median)} lượt xem (${time.count} bài).${ownTime ? '' : ' Trang của bạn chưa đủ bài để kết luận riêng.'}`,
      links: [{ href: '/schedule', label: 'Chỉnh khung giờ' }],
    });
  }
  const ownCat = best(own, (p) => p.category);
  const cat = ownCat ?? best(shop, (p) => p.category);
  if (cat) {
    out.push({
      tone: 'info',
      title: `Nhóm hàng được xem nhiều nhất: ${cat.label}`,
      text: `${ownCat ? 'Bài của bạn' : 'Bài của shop nguồn'} thuộc nhóm này thường được ${fmt(cat.median)} lượt xem (${cat.count} bài). Nên ưu tiên đăng thêm.`,
      links: [],
    });
  }
  return out;
}
