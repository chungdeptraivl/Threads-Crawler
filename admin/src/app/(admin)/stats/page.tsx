import { StatsView, type StatsData } from '@/components/stats-view';
import { getScheduleConfig } from '@/lib/server/autopost';
import { getAllPosts, readPublishLog } from '@/lib/server/sheets';
import { addDays, sortQueue, TIME_ZONE, vnNow } from '@/lib/schedule';

const DAYS = 30;
const MAX_SHOPS = 7;

function vnDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return vnNow(d).date;
}

function vnHour(iso: string): number | null {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return Number(new Intl.DateTimeFormat('en-GB', { timeZone: TIME_ZONE, hour: '2-digit', hourCycle: 'h23' }).format(d));
}

export default async function StatsPage() {
  // Deleted products still appear by name in the publishing history.
  const [allPosts, log, { config }] = await Promise.all([getAllPosts(), readPublishLog(), getScheduleConfig()]);
  const posts = allPosts.filter((p) => !p.content?.deletedAt);
  const today = vnNow().date;
  const days = Array.from({ length: DAYS }, (_, i) => addDays(today, i - DAYS + 1));
  const dayIndex = new Map(days.map((d, i) => [d, i]));
  const published = log.filter((e) => e.status === 'PUBLISHED');

  const auto = new Array<number>(DAYS).fill(0);
  const manual = new Array<number>(DAYS).fill(0);
  for (const e of published) {
    const i = dayIndex.get(vnDate(e.timestamp));
    if (i === undefined) continue;
    if (e.source === 'AUTO') auto[i] = (auto[i] ?? 0) + 1;
    else manual[i] = (manual[i] ?? 0) + 1;
  }

  // Source shops: how often each shop posts (by the post's own date on Threads).
  const shopCounts = new Map<string, number>();
  for (const p of posts) shopCounts.set(p.pageUsername, (shopCounts.get(p.pageUsername) ?? 0) + 1);
  const shopsByVolume = [...shopCounts.entries()].sort((a, b) => b[1] - a[1]).map(([s]) => s);
  const shownShops = shopsByVolume.slice(0, MAX_SHOPS).sort();
  const hasOther = shopsByVolume.length > MAX_SHOPS;
  const shopSeries = [...shownShops, ...(hasOther ? ['Khác'] : [])].map((name) => ({ name, values: new Array<number>(DAYS).fill(0) }));
  for (const p of posts) {
    const i = dayIndex.get(vnDate(p.postedAt));
    if (i === undefined) continue;
    const k = shownShops.indexOf(p.pageUsername);
    const s = shopSeries[k >= 0 ? k : shopSeries.length - 1];
    if (s) s.values[i] = (s.values[i] ?? 0) + 1;
  }

  const hours = new Array<number>(24).fill(0);
  for (const e of published) {
    const h = vnHour(e.timestamp);
    if (h !== null) hours[h] = (hours[h] ?? 0) + 1;
  }

  const queue = sortQueue(posts, config.order);
  const categories = new Map<string, [number, number]>();
  const publishedIds = new Set(posts.filter((p) => p.content?.publishStatus === 'PUBLISHED').map((p) => p.postId));
  for (const p of posts) {
    const name = p.content?.category || 'Chưa phân loại';
    const entry = categories.get(name) ?? [0, 0];
    if (publishedIds.has(p.postId)) entry[0]++;
    else if (queue.includes(p)) entry[1]++;
    categories.set(name, entry);
  }

  const last7 = days.slice(-7).reduce((n, _, i) => n + (auto[DAYS - 7 + i] ?? 0) + (manual[DAYS - 7 + i] ?? 0), 0);
  const total30 = auto.reduce((a, b) => a + b, 0) + manual.reduce((a, b) => a + b, 0);
  const auto30 = auto.reduce((a, b) => a + b, 0);

  const data: StatsData = {
    days,
    published: { auto, manual },
    shops: shopSeries,
    hours,
    categories: [...categories.entries()]
      .map(([label, [done, waiting]]) => ({ label, values: [done, waiting] }))
      .sort((a, b) => b.values[0]! + b.values[1]! - (a.values[0]! + a.values[1]!)),
    slots: config.slots,
    perDay: config.slots.length,
    enabled: config.enabled,
    kpi: {
      last7,
      total30,
      avgPerDay: Math.round((total30 / DAYS) * 10) / 10,
      autoShare: total30 > 0 ? Math.round((auto30 / total30) * 100) : 0,
      queue: queue.length,
      daysLeft: config.slots.length > 0 ? Math.floor(queue.length / config.slots.length) : 0,
      totalPosts: posts.length,
      publishedPosts: publishedIds.size,
    },
    recent: [...log].sort((a, b) => b.timestamp.localeCompare(a.timestamp)).slice(0, 12),
    titles: Object.fromEntries(allPosts.map((p) => [p.postId, p.content?.productName || p.caption.split('\n')[0]?.slice(0, 60) || p.postId])),
  };
  return <StatsView data={data} />;
}
