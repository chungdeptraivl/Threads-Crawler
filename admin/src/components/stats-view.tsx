'use client';

import { AlertCircle, CalendarClock, CheckCircle2, ExternalLink, Gauge, Hourglass, Layers, Send, Zap } from 'lucide-react';
import Link from 'next/link';
import { formatDateTime } from '@/lib/format';
import type { PublishLogEntry } from '@/lib/types';
import { BarList, ColumnChart, SERIES_COLORS } from './charts';
import { Card, CardHeader, Chip } from './ui';

export interface StatsData {
  days: string[];
  published: { auto: number[]; manual: number[] };
  shops: { name: string; values: number[] }[];
  hours: number[];
  categories: { label: string; values: number[] }[];
  slots: string[];
  perDay: number;
  enabled: boolean;
  kpi: {
    last7: number;
    total30: number;
    avgPerDay: number;
    autoShare: number;
    queue: number;
    daysLeft: number;
    totalPosts: number;
    publishedPosts: number;
  };
  recent: PublishLogEntry[];
  titles: Record<string, string>;
}

const short = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const long = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

export function StatsView({ data }: { data: StatsData }) {
  const { kpi } = data;
  const weekTarget = data.perDay * 7;
  return (
    <div className="space-y-4 md:space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight md:text-2xl">Thống kê tần suất</h1>
          <p className="mt-1 text-sm text-ink-soft">30 ngày gần nhất · giờ Việt Nam</p>
        </div>
        <Link
          href="/schedule"
          className="hidden h-10 items-center gap-2 rounded-lg border border-line bg-surface px-4 text-sm font-medium hover:bg-canvas md:inline-flex"
        >
          <CalendarClock className="size-4" /> Lịch đăng {data.enabled ? '· đang bật' : '· đang tắt'}
        </Link>
      </div>

      <div className="grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-4">
        <Tile icon={<Send className="size-4" />} label="Đã đăng 7 ngày qua" value={kpi.last7} hint={`Mục tiêu ${weekTarget} bài/tuần`} />
        <Tile icon={<Gauge className="size-4" />} label="Trung bình mỗi ngày" value={kpi.avgPerDay} hint={`${kpi.total30} bài trong 30 ngày`} />
        <Tile icon={<Zap className="size-4" />} label="Tỉ lệ đăng tự động" value={`${kpi.autoShare}%`} hint="Trên tổng số bài đã đăng" />
        <Tile
          icon={<Hourglass className="size-4" />}
          label="Hàng đợi"
          value={kpi.queue}
          hint={data.perDay > 0 ? `Đủ đăng khoảng ${kpi.daysLeft} ngày (${data.perDay} bài/ngày)` : 'Chưa có khung giờ'}
        />
      </div>

      <Card>
        <CardHeader title="Bài đã đăng lên Threads mỗi ngày" icon={<Send className="size-4 text-brand-600" />} />
        <div className="px-4 py-4 sm:px-5">
          <ColumnChart
            labels={data.days.map(short)}
            fullLabels={data.days.map(long)}
            labelEvery={5}
            series={[
              { name: 'Tự động', color: SERIES_COLORS[0] as string, values: data.published.auto },
              { name: 'Thủ công', color: SERIES_COLORS[1] as string, values: data.published.manual },
            ]}
            target={data.perDay > 0 ? { value: data.perDay, label: `Mục tiêu ${data.perDay}/ngày` } : undefined}
          />
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:gap-5">
        <Card>
          <CardHeader title="Giờ đăng trong ngày" icon={<CalendarClock className="size-4 text-brand-600" />} />
          <div className="px-4 py-4 sm:px-5">
            <ColumnChart
              labels={data.hours.map((_, h) => `${h}h`)}
              fullLabels={data.hours.map((_, h) => `${h}:00 – ${h}:59`)}
              labelEvery={3}
              height={200}
              series={[{ name: 'Bài đã đăng', color: SERIES_COLORS[0] as string, values: data.hours }]}
            />
            <p className="mt-1 text-xs text-ink-faint">Khung giờ tự đăng hiện tại: {data.slots.join(' · ')}</p>
          </div>
        </Card>
        <Card>
          <CardHeader title="Theo danh mục" icon={<Layers className="size-4 text-brand-600" />} />
          <div className="px-4 py-4 sm:px-5">
            <BarList
              series={[
                { name: 'Đã đăng', color: SERIES_COLORS[0] as string },
                { name: 'Đang chờ đăng', color: SERIES_COLORS[2] as string },
              ]}
              rows={data.categories}
            />
          </div>
        </Card>
      </div>

      <Card>
        <CardHeader title="Shop nguồn đăng bài mỗi ngày" icon={<Layers className="size-4 text-brand-600" />} />
        <div className="px-4 py-4 sm:px-5">
          <ColumnChart
            labels={data.days.map(short)}
            fullLabels={data.days.map(long)}
            labelEvery={5}
            height={200}
            series={data.shops.map((s, i) => ({ name: `@${s.name}`.replace('@Khác', 'Khác'), color: SERIES_COLORS[i] as string, values: s.values }))}
          />
          <p className="mt-1 text-xs text-ink-faint">
            Theo ngày shop đăng bài trên Threads · đã thu thập {kpi.totalPosts} bài, đã đăng lại {kpi.publishedPosts} bài
          </p>
        </div>
      </Card>

      <Card>
        <CardHeader title="Lịch sử đăng gần đây" icon={<CheckCircle2 className="size-4 text-brand-600" />} />
        {data.recent.length === 0 ? (
          <p className="px-5 py-6 text-sm text-ink-soft">Chưa có bài nào được đăng.</p>
        ) : (
          <>
          <ul className="divide-y divide-line md:hidden">
            {data.recent.map((e, i) => (
              <li key={i} className="flex items-center gap-3 px-4 py-3 text-sm">
                {e.status === 'PUBLISHED' ? (
                  <CheckCircle2 aria-label="Đã đăng" className="size-5 shrink-0 text-emerald-600" />
                ) : (
                  <AlertCircle aria-label="Lỗi" className="size-5 shrink-0 text-red-600" />
                )}
                <div className="min-w-0 flex-1">
                  <Link href={`/posts/${e.postId}`} className="line-clamp-1 font-medium">
                    {data.titles[e.postId] ?? e.postId}
                  </Link>
                  <div className="text-xs text-ink-faint">
                    {formatDateTime(e.timestamp)} · {e.source === 'AUTO' ? 'Tự động' : 'Thủ công'}
                  </div>
                  {e.status !== 'PUBLISHED' && e.message && <div className="line-clamp-2 text-xs text-red-700">{e.message}</div>}
                </div>
                {e.permalink && (
                  <a href={e.permalink} target="_blank" rel="noreferrer" className="shrink-0 py-2 pl-2 font-medium text-brand-700">
                    Xem
                  </a>
                )}
              </li>
            ))}
          </ul>
          <div className="overflow-x-auto max-md:hidden">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-ink-faint">
                <tr>
                  <th className="px-5 py-2 font-medium">Thời gian</th>
                  <th className="px-3 py-2 font-medium">Bài</th>
                  <th className="px-3 py-2 font-medium">Cách đăng</th>
                  <th className="px-3 py-2 font-medium">Kết quả</th>
                  <th className="px-5 py-2" />
                </tr>
              </thead>
              <tbody>
                {data.recent.map((e, i) => (
                  <tr key={i} className="border-t border-line">
                    <td className="whitespace-nowrap px-5 py-2.5 text-ink-soft">{formatDateTime(e.timestamp)}</td>
                    <td className="max-w-72 truncate px-3 py-2.5">
                      <Link href={`/posts/${e.postId}`} className="hover:underline">
                        {data.titles[e.postId] ?? e.postId}
                      </Link>
                      {e.category && <span className="ml-2 text-xs text-ink-faint">{e.category}</span>}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5">
                      {e.source === 'AUTO' ? <Chip tone="brand">Tự động {e.slot.split('@')[1] ?? ''}</Chip> : <Chip>Thủ công</Chip>}
                    </td>
                    <td className="px-3 py-2.5">
                      {e.status === 'PUBLISHED' ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700">
                          <CheckCircle2 className="size-4" /> Đã đăng
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-red-700" title={e.message}>
                          <AlertCircle className="size-4" /> Lỗi
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-2.5 text-right">
                      {e.permalink && (
                        <a href={e.permalink} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-brand-700 hover:underline">
                          Xem <ExternalLink className="size-3.5" />
                        </a>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
      </Card>
    </div>
  );
}

function Tile({ icon, label, value, hint }: { icon: React.ReactNode; label: string; value: number | string; hint: string }) {
  return (
    <div className="rounded-2xl border border-line bg-surface p-3 shadow-card sm:p-4">
      <div className="flex items-center gap-2 text-xs font-medium text-ink-soft">
        <span className="grid size-7 shrink-0 place-items-center max-sm:hidden rounded-lg bg-brand-50 text-brand-600">{icon}</span>
        {label}
      </div>
      <div className="mt-2 text-2xl font-semibold tabular-nums">{value}</div>
      <div className="text-xs text-ink-faint">{hint}</div>
    </div>
  );
}
