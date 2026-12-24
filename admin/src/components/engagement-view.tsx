'use client';

import { AlertCircle, ChevronDown, ExternalLink, Eye, Heart, Lightbulb, MousePointerClick, TrendingUp, Users } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { formatDateTime, mediaUrl, timeAgo } from '@/lib/format';
import { dayPart, fmt, fmtRate, groupViews, type Advice, type Engagement, type PageStats, type PostStats } from '@/lib/metrics';
import type { ProfileViews } from '@/lib/server/metrics';
import { BarList, ColumnChart, ProgressChart, SERIES_COLORS } from './charts';
import { Card, CardHeader, Chip } from './ui';

export interface EngagementData extends Engagement {
  profile: ProfileViews;
  blocked: { username: string; queued: number }[];
}

type Sort = 'new' | 'views' | 'gain' | 'rate';
const SORTS: [Sort, string][] = [
  ['new', 'Mới nhất'],
  ['views', 'Nhiều lượt xem'],
  ['gain', 'Tăng nhanh 24h'],
  ['rate', 'Tương tác cao'],
];
const PAGE_SIZE = 15;
const short = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const signed = (n: number) => (n > 0 ? `+${fmt(n)}` : fmt(n));

export function EngagementView({ data }: { data: EngagementData }) {
  const ownPage = data.pages.find((p) => p.own);
  const [selected, setSelected] = useState(ownPage?.username ?? data.pages[0]?.username ?? '');
  const [sort, setSort] = useState<Sort>('new');
  const [shown, setShown] = useState(PAGE_SIZE);

  const posts = useMemo(() => {
    const value: Record<Sort, (p: PostStats) => number> = {
      new: (p) => Date.parse(p.postedAt) || 0,
      views: (p) => p.views ?? -1,
      gain: (p) => p.gain24h ?? -1,
      rate: (p) => p.rate ?? -1,
    };
    return data.posts.filter((p) => p.pageUsername === selected).sort((a, b) => value[sort](b) - value[sort](a));
  }, [data.posts, selected, sort]);
  const byTime = groupViews(posts, (p) => dayPart(p.postedAt));
  const byCategory = groupViews(posts, (p) => p.category);

  if (!data.firstMeasured) {
    return (
      <Card>
        <p className="px-5 py-8 text-center text-sm text-ink-soft">Chưa có số liệu. Lượt cào kế tiếp (2 tiếng một lần) sẽ bắt đầu đo.</p>
      </Card>
    );
  }
  const visits = data.profile.ok ? data.profile.days.slice(-7).reduce((n, d) => n + d.views, 0) : null;

  return (
    <div className="space-y-4 md:space-y-6">
      {data.blocked.map((b) => (
        <div key={b.username} className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <span>
            <b>Không cào được @{b.username}.</b> Trang này không còn mở công khai (khóa, đổi tên hoặc đã xóa).
            {b.queued > 0 && ` Còn ${b.queued} bài của shop này đang chờ đăng, nên hỏi lại shop xem còn hàng không.`}
          </span>
        </div>
      ))}

      <div className="grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-4">
        <Tile icon={<Eye className="size-4" />} label="Lượt xem bài của tôi" value={fmt(ownPage?.totalViews ?? 0)} hint={`${ownPage?.posts ?? 0} bài trên Threads`} />
        <Tile icon={<Heart className="size-4" />} label="Lượt tương tác" value={fmt(ownPage?.interactions ?? 0)} hint={`${fmtRate(ownPage?.rate ?? null)} trên lượt xem`} />
        <Tile
          icon={<Users className="size-4" />}
          label="Người theo dõi"
          value={ownPage?.followers != null ? fmt(ownPage.followers) : '–'}
          hint={ownPage?.followersGain != null ? `${signed(ownPage.followersGain)} trong 7 ngày` : 'Mới bắt đầu đo'}
        />
        {visits !== null ? (
          <Tile icon={<MousePointerClick className="size-4" />} label="Lượt vào trang cá nhân" value={fmt(visits)} hint="7 ngày qua trên Threads" />
        ) : (
          <Tile
            icon={<MousePointerClick className="size-4" />}
            label="Lượt vào trang cá nhân"
            value="–"
            hint={
              !data.profile.ok && data.profile.reason === 'permission' ? (
                <a href="/api/threads/connect?insights=1" className="font-medium text-brand-700 underline underline-offset-2">
                  Cấp quyền thống kê
                </a>
              ) : (
                'Threads chưa trả số liệu'
              )
            }
          />
        )}
      </div>

      {data.suggestions.length > 0 && (
        <Card>
          <CardHeader title="Nên làm gì tiếp theo" icon={<Lightbulb className="size-4 text-brand-600" />} />
          <ul className="divide-y divide-line">
            {data.suggestions.map((s) => (
              <li key={s.title} className="flex gap-3 px-4 py-3.5 text-sm sm:px-5">
                <ToneDot tone={s.tone} />
                <div className="min-w-0 flex-1">
                  <div className="font-medium">{s.title}</div>
                  <p className="mt-0.5 text-ink-soft">{s.text}</p>
                  {s.links.length > 0 && (
                    <div className="mt-1.5 flex flex-col items-start gap-x-4 gap-y-1 sm:flex-row sm:flex-wrap">
                      {s.links.map((l) => (
                        <Link key={l.href} href={l.href} className="max-w-full truncate py-0.5 font-medium text-brand-700 hover:underline">
                          {l.label}
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card>
        <CardHeader title="Lượt xem tăng thêm mỗi ngày (bài của tôi)" icon={<TrendingUp className="size-4 text-brand-600" />} />
        <div className="px-4 py-4 sm:px-5">
          <ColumnChart
            labels={data.daily.map((d) => short(d.date))}
            fullLabels={data.daily.map((d) => short(d.date))}
            labelEvery={2}
            height={200}
            unit="lượt xem"
            series={[{ name: 'Lượt xem tăng thêm', color: SERIES_COLORS[0] as string, values: data.daily.map((d) => d.views) }]}
          />
          <p className="mt-1 text-xs text-ink-faint">Bắt đầu đo từ {formatDateTime(data.firstMeasured)}, nên các ngày trước đó và lượt xem có sẵn của bài cũ không tính vào đây.</p>
        </div>
      </Card>

      <Card>
        <CardHeader title="So sánh các trang" icon={<Users className="size-4 text-brand-600" />} />
        <ul className="divide-y divide-line">
          {data.pages.map((p) => (
            <PageRow key={p.username} page={p} />
          ))}
        </ul>
        <p className="border-t border-line px-4 py-3 text-xs text-ink-faint sm:px-5">
          Threads chỉ cho chủ trang biết số lượt vào trang, nên với shop nguồn chỉ có lượt xem từng bài và số người theo dõi.
        </p>
      </Card>

      <div className="scrollbar-thin -mx-4 flex gap-2 overflow-x-auto px-4 md:mx-0 md:px-0" role="group" aria-label="Chọn trang">
        {data.pages.map((p) => (
          <button
            key={p.username}
            type="button"
            aria-pressed={p.username === selected}
            onClick={() => {
              setSelected(p.username);
              setShown(PAGE_SIZE);
            }}
            className={`h-10 shrink-0 rounded-full border px-4 text-sm font-medium ${
              p.username === selected ? 'border-ink bg-ink text-white' : 'border-line bg-surface text-ink-soft hover:text-ink'
            }`}
          >
            {p.own ? 'Trang của tôi' : `@${p.username}`}
          </button>
        ))}
      </div>

      <Card>
        <CardHeader
          title={`Từng bài (${posts.length})`}
          icon={<Eye className="size-4 text-brand-600" />}
          actions={
            <select
              aria-label="Sắp xếp"
              value={sort}
              onChange={(e) => setSort(e.target.value as Sort)}
              className="h-9 max-w-40 rounded-lg border border-line bg-surface px-2 text-sm"
            >
              {SORTS.map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          }
        />
        {posts.length === 0 ? (
          <p className="px-5 py-6 text-sm text-ink-soft">Chưa đo được bài nào của trang này.</p>
        ) : (
          <ul className="divide-y divide-line">
            {posts.slice(0, shown).map((p) => (
              <PostRow key={`${p.kind}:${p.postId}`} post={p} />
            ))}
          </ul>
        )}
        {posts.length > shown && (
          <button type="button" onClick={() => setShown(shown + PAGE_SIZE)} className="h-12 w-full border-t border-line text-sm font-medium text-brand-700 hover:bg-canvas">
            Xem thêm {Math.min(PAGE_SIZE, posts.length - shown)} bài
          </button>
        )}
      </Card>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:gap-5">
        <GroupCard title="Đăng giờ nào được xem nhiều" groups={byTime} />
        <GroupCard title="Nhóm hàng nào được xem nhiều" groups={byCategory} />
      </div>
    </div>
  );
}

function GroupCard({ title, groups }: { title: string; groups: { label: string; median: number; count: number }[] }) {
  return (
    <Card>
      <CardHeader title={title} icon={<TrendingUp className="size-4 text-brand-600" />} />
      <div className="px-4 py-4 sm:px-5">
        {groups.length === 0 ? (
          <p className="text-sm text-ink-soft">Cần có bài đã đăng quá 24 giờ để so sánh.</p>
        ) : (
          <>
            <BarList wideLabels series={[{ name: 'Lượt xem', color: SERIES_COLORS[0] as string }]} rows={groups.map((g) => ({ label: `${g.label} · ${g.count} bài`, values: [g.median] }))} />
            <p className="mt-2 text-xs text-ink-faint">Lượt xem điển hình (trung vị) mỗi bài. Nhóm dưới 3 bài chỉ để tham khảo.</p>
          </>
        )}
      </div>
    </Card>
  );
}

function PageRow({ page: p }: { page: PageStats }) {
  return (
    <li className="px-4 py-3.5 text-sm sm:px-5 lg:flex lg:items-center lg:gap-6">
      <div className="flex min-w-0 items-center gap-2 lg:w-56 lg:shrink-0">
        <a href={`https://www.threads.com/@${p.username}`} target="_blank" rel="noreferrer" className="truncate font-semibold hover:underline">
          @{p.username}
        </a>
        {p.own && <Chip tone="brand">Của tôi</Chip>}
      </div>
      <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4 lg:mt-0 lg:flex-1">
        <Stat label="Theo dõi" value={p.followers === null ? '–' : fmt(p.followers)} note={p.followersGain ? signed(p.followersGain) : ''} />
        <Stat label="Xem mỗi bài" value={p.medianViews === null ? '–' : fmt(p.medianViews)} note="điển hình" />
        <Stat label="Tổng lượt xem" value={fmt(p.totalViews)} note={`${p.posts} bài`} />
        <Stat label="Tương tác" value={fmtRate(p.rate)} note={`${fmt(p.interactions)} lượt`} />
      </dl>
    </li>
  );
}

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div>
      <dt className="text-xs text-ink-faint">{label}</dt>
      <dd className="font-semibold tabular-nums">
        {value} {note && <span className="text-xs font-normal text-ink-faint">{note}</span>}
      </dd>
    </div>
  );
}

function PostRow({ post: p }: { post: PostStats }) {
  const [open, setOpen] = useState(false);
  const top = p.advice[0];
  return (
    <li>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm hover:bg-canvas/60 sm:px-5">
        {p.thumbId ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={mediaUrl(p.thumbId, { thumb: 200 })} alt="" loading="lazy" className="size-12 shrink-0 rounded-lg bg-canvas object-cover" />
        ) : (
          <span className="size-12 shrink-0 rounded-lg bg-canvas" />
        )}
        <span className="min-w-0 flex-1">
          <span className="line-clamp-1 font-medium">{p.title}</span>
          <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-ink-faint">
            {timeAgo(p.postedAt)}
            {p.removed && <Chip tone="red">Đã gỡ</Chip>}
            {!p.removed && top && top.tone !== 'info' && <Chip tone={top.tone === 'good' ? 'green' : 'amber'}>{top.tone === 'good' ? 'Đang tốt' : 'Cần xem'}</Chip>}
            {p.kind === 'SHOP_POST' && p.published && <Chip tone="green">Đã đăng lại</Chip>}
          </span>
        </span>
        <span className="shrink-0 text-right tabular-nums">
          <span className="block font-semibold">{p.views === null ? '–' : fmt(p.views)}</span>
          <span className="block text-xs text-ink-faint">{p.gain24h !== null ? `${signed(p.gain24h)} / 24h` : 'lượt xem'}</span>
        </span>
        <span className="hidden w-20 shrink-0 text-right tabular-nums sm:block">
          <span className="block font-semibold">{fmtRate(p.rate)}</span>
          <span className="block text-xs text-ink-faint">tương tác</span>
        </span>
        <ChevronDown className={`size-4 shrink-0 text-ink-faint transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && <PostDetail post={p} />}
    </li>
  );
}

function PostDetail({ post: p }: { post: PostStats }) {
  return (
    <div className="space-y-4 bg-canvas/50 px-4 pb-4 pt-2 text-sm sm:px-5">
      <dl className="grid grid-cols-3 gap-x-4 gap-y-3 sm:grid-cols-6">
        <Stat label="Thích" value={fmt(p.likes)} />
        <Stat label="Bình luận" value={fmt(p.replies)} />
        <Stat label="Đăng lại" value={fmt(p.reposts)} />
        <Stat label="Trích dẫn" value={fmt(p.quotes)} />
        <Stat label="Chia sẻ" value={fmt(p.shares)} />
        <Stat label="Tỉ lệ tương tác" value={fmtRate(p.rate)} />
        {p.sourceViews !== null && <Stat label="Bài gốc của shop" value={fmt(p.sourceViews)} note="lượt xem" />}
        {p.instagram && <Stat label="Instagram" value={`${fmt(p.instagram.likes)} thích`} note={`${fmt(p.instagram.comments)} bình luận${p.instagram.views !== null ? ` · ${fmt(p.instagram.views)} xem` : ''}`} />}
      </dl>
      <div className="rounded-xl border border-line bg-surface p-3">
        <div className="mb-1 text-xs font-medium text-ink-soft">Tiến độ lượt xem từ lúc đăng</div>
        {p.points.length >= 2 ? (
          <ProgressChart name="Lượt xem" points={p.points.map((x) => ({ t: x.t, value: x.views }))} />
        ) : (
          <p className="py-3 text-ink-soft">Mới đo được một lần. Biểu đồ sẽ hiện sau lần đo tiếp theo.</p>
        )}
      </div>
      {p.advice.length > 0 && (
        <ul className="space-y-2">
          {p.advice.map((a) => (
            <li key={a.text} className="flex gap-2.5">
              <ToneDot tone={a.tone} />
              <span>{a.text}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <a href={p.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 py-1 font-medium text-brand-700 hover:underline">
          Xem trên Threads <ExternalLink className="size-3.5" />
        </a>
        <Link href={`/posts/${p.postId}`} className="py-1 font-medium text-brand-700 hover:underline">
          Mở trong kho bài
        </Link>
        <span className="text-xs text-ink-faint">Đăng {formatDateTime(p.postedAt)} · đo {timeAgo(p.measuredAt)}</span>
      </div>
    </div>
  );
}

function ToneDot({ tone }: { tone: Advice['tone'] }) {
  if (tone === 'good') return <TrendingUp aria-label="Tốt" className="mt-0.5 size-4 shrink-0 text-emerald-600" />;
  if (tone === 'warn') return <AlertCircle aria-label="Cần xử lý" className="mt-0.5 size-4 shrink-0 text-amber-600" />;
  return <Lightbulb aria-label="Gợi ý" className="mt-0.5 size-4 shrink-0 text-ink-faint" />;
}

function Tile({ icon, label, value, hint }: { icon: React.ReactNode; label: string; value: string; hint: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-line bg-surface p-3 shadow-card sm:p-4">
      <div className="flex items-center gap-2 text-xs font-medium text-ink-soft">
        <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-600 max-sm:hidden">{icon}</span>
        {label}
      </div>
      <div className="mt-2 text-2xl font-semibold tabular-nums">{value}</div>
      <div className="text-xs text-ink-faint">{hint}</div>
    </div>
  );
}
