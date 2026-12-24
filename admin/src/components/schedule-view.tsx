'use client';

import { AlertCircle, CalendarClock, CheckCircle2, Clock, EyeOff, ImageOff, PartyPopper, Plus, RotateCcw, Sparkles, Trash2, Undo2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { api, mediaUrl } from '@/lib/format';
import { activeHolidays, comingHolidays, forHoliday, HOLIDAY_WINDOW_DAYS, holidayPriority, holidaysAround } from '@/lib/holidays';
import {
  MAX_SLOTS,
  parseSlots,
  planUpcoming,
  preferredSlotIndex,
  sortQueue,
  vnNow,
  type QueueOrder,
  type ScheduleConfig,
} from '@/lib/schedule';
import type { Post } from '@/lib/types';
import { useToast } from './toast';
import { Button, Card, CardHeader, Chip, CollapsibleCard, scoreTone } from './ui';

const RESULT_LABEL: Record<string, { text: string; tone: 'green' | 'amber' | 'red' | 'neutral' }> = {
  PUBLISHED: { text: 'Đã đăng', tone: 'green' },
  STARTED: { text: 'Đang xử lý', tone: 'amber' },
  ERROR: { text: 'Lỗi', tone: 'red' },
  EMPTY: { text: 'Hết bài', tone: 'neutral' },
  MISSED: { text: 'Bỏ lỡ', tone: 'neutral' },
  SKIPPED: { text: 'Bỏ qua', tone: 'neutral' },
};

const WEEKDAYS = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];

function dayLabel(date: string, today: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  const diff = Math.round((d.getTime() - new Date(`${today}T00:00:00Z`).getTime()) / 86_400_000);
  const base = `${WEEKDAYS[d.getUTCDay()]}, ${date.slice(8, 10)}/${date.slice(5, 7)}`;
  return diff === 0 ? `Hôm nay · ${base}` : diff === 1 ? `Ngày mai · ${base}` : base;
}

/** The coming holiday this product was moved up for, if any. */
function holidayFor(post: Post, date: string): string {
  const tags = post.content?.highlights ?? [];
  const hit = comingHolidays(date)
    .map((o) => ({ ...o, priority: holidayPriority(tags, [o]) }))
    .sort((a, b) => b.priority - a.priority)
    .find((o) => o.priority > 0);
  return hit ? `${hit.holiday.emoji} ${hit.holiday.label}` : '';
}

interface Props {
  posts: Post[];
  config: ScheduleConfig;
  done: Record<string, string>;
  threadsUser: string;
}

export function ScheduleView({ posts: initialPosts, config, done, threadsUser }: Props) {
  const toast = useToast();
  const router = useRouter();
  const [posts, setPosts] = useState(initialPosts);
  const [enabled, setEnabled] = useState(config.enabled);
  const [slots, setSlots] = useState(config.slots);
  const [order, setOrder] = useState<QueueOrder>(config.order);
  const [busy, setBusy] = useState('');
  const [wholeWeek, setWholeWeek] = useState(false);
  const now = useMemo(() => vnNow(), []);

  const validSlots = parseSlots(slots);
  const dirty = validSlots.join(',') !== config.slots.join(',') || order !== config.order;
  const cfg: ScheduleConfig = { enabled, slots: validSlots, order };
  const doneSet = useMemo(() => new Set(Object.keys(done)), [done]);
  const queue = useMemo(() => sortQueue(posts, order), [posts, order]);
  const plan = useMemo(() => planUpcoming(posts, cfg, doneSet, now, validSlots.length * 7), [posts, cfg.slots.join(), order, doneSet, now]); // eslint-disable-line react-hooks/exhaustive-deps
  const excluded = posts.filter((p) => p.content?.queue === 'SKIP' || p.content?.queue === 'FAILED');
  const aiFit = validSlots.map((_, i) => queue.filter((p) => preferredSlotIndex(p, validSlots) === i).length);
  const themed = activeHolidays(now.date)[0]?.holiday;
  const comingUp = holidaysAround(now.date, 0, 366).slice(0, 4);
  const queueTags = queue.map((p) => ({ highlights: p.content?.highlights ?? [] }));
  const history = Object.entries(done)
    .sort((a, b) => b[0].localeCompare(a[0]))
    .slice(0, 9);

  async function saveConfig(patch: Partial<{ enabled: boolean; slots: string[]; order: QueueOrder }>) {
    setBusy('config');
    try {
      await api('/api/schedule', { method: 'PATCH', body: JSON.stringify(patch) });
      toast('Đã lưu lịch đăng');
      router.refresh();
    } catch (err) {
      toast((err as Error).message, 'error');
      throw err;
    } finally {
      setBusy('');
    }
  }

  async function setQueue(post: Post, queueFlag: '' | 'SKIP') {
    setBusy(post.postId);
    try {
      const { content } = await api<{ content: Post['content'] }>(`/api/posts/${post.postId}/queue`, {
        method: 'POST',
        body: JSON.stringify({ queue: queueFlag }),
      });
      setPosts((list) => list.map((p) => (p.postId === post.postId ? { ...p, content } : p)));
      toast(queueFlag === 'SKIP' ? 'Đã bỏ bài khỏi hàng đợi' : 'Đã đưa bài lại hàng đợi');
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy('');
    }
  }

  const grouped = plan.reduce<Record<string, typeof plan>>((acc, s) => {
    (acc[s.date] ??= []).push(s);
    return acc;
  }, {});

  return (
    <div className="space-y-4 md:space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight md:text-2xl">Lịch đăng tự động</h1>
          <p className="mt-1 text-sm text-ink-soft max-md:hidden">
            Mỗi ngày đăng {validSlots.length} bài theo khung giờ, ưu tiên đồ hợp ngày lễ sắp tới, rồi tới bài có giờ AI gợi ý khớp khung · giờ Việt Nam
          </p>
        </div>
        <Link href="/stats?tab=tan-suat" className="text-sm font-medium text-brand-700 hover:underline max-md:hidden">
          Xem thống kê tần suất →
        </Link>
      </div>

      {/* On phones both columns dissolve into one list: switch, queue, plan, then settings. */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:gap-5">
        <div className="contents lg:col-span-4 lg:block lg:space-y-5">
          <Card className="order-1">
            <div className="flex items-center justify-between gap-4 px-4 py-4 sm:px-5">
              <div>
                <div className="font-semibold">{enabled ? 'Đang bật tự động đăng' : 'Tự động đăng đang tắt'}</div>
                <div className="mt-0.5 text-xs text-ink-soft">
                  {threadsUser ? `Đăng bằng @${threadsUser} · kiểm tra mỗi 5 phút` : 'Chưa kết nối Threads – vào mục Kết nối'}
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={enabled}
                aria-label="Tự động đăng"
                disabled={busy === 'config'}
                onClick={async () => {
                  const next = !enabled;
                  setEnabled(next);
                  try {
                    await saveConfig({ enabled: next });
                  } catch {
                    setEnabled(!next);
                  }
                }}
                className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${enabled ? 'bg-emerald-500' : 'bg-black/15'}`}
              >
                <span className={`absolute top-0.5 size-6 rounded-full bg-white shadow transition-all ${enabled ? 'left-[22px]' : 'left-0.5'}`} />
              </button>
            </div>
          </Card>

          <Card className="order-4">
            <CardHeader title="Ngày lễ sắp tới" icon={<PartyPopper className="size-4 text-brand-600" />} />
            <ul className="divide-y divide-line text-sm">
              {comingUp.map(({ holiday, date, days }) => (
                <li key={holiday.id} className="flex items-center gap-3 px-4 py-2.5 sm:px-5">
                  <span aria-hidden className="text-xl">{holiday.emoji}</span>
                  <div className="min-w-0 flex-1">
                    <div className="font-medium">{holiday.label}</div>
                    <div className="text-xs text-ink-faint">
                      {date.slice(8, 10)}/{date.slice(5, 7)} · {days === 0 ? 'hôm nay' : `còn ${days} ngày`} · {forHoliday(queueTags, holiday).length} mẫu chờ đăng
                    </div>
                  </div>
                  {holiday === themed ? <Chip tone="green">Theme đang chạy</Chip> : days <= HOLIDAY_WINDOW_DAYS && <Chip tone="amber">Kế tiếp</Chip>}
                </li>
              ))}
            </ul>
            <p className="border-t border-line px-4 py-3 text-xs text-ink-faint sm:px-5">
              Shop tự đổi theme trong {HOLIDAY_WINDOW_DAYS} ngày trước và sau mỗi lễ. Đồ hợp lễ tự được đăng trước trong {HOLIDAY_WINDOW_DAYS} ngày cuối tới ngày lễ.
            </p>
          </Card>

          <CollapsibleCard className="order-4" title="Khung giờ mỗi ngày" icon={<Clock className="size-4 text-brand-600" />}>
            <div className="space-y-3 px-4 py-4 sm:px-5">
              {slots.map((s, i) => (
                <div key={i} className="flex items-center gap-2">
                  <span className="w-14 text-xs text-ink-faint max-sm:hidden">Khung {i + 1}</span>
                  <input
                    type="time"
                    value={s}
                    onChange={(e) => setSlots((list) => list.map((x, k) => (k === i ? e.target.value : x)))}
                    className="h-11 rounded-lg border border-line px-2 text-sm md:h-9 outline-none focus:border-brand-500"
                  />
                  <span className="flex-1 text-xs text-ink-faint">{aiFit[validSlots.indexOf(s)] ?? 0} bài AI gợi ý</span>
                  {slots.length > 1 && (
                    <button
                      type="button"
                      title="Xoá khung"
                      aria-label="Xoá khung"
                      onClick={() => setSlots((list) => list.filter((_, k) => k !== i))}
                      className="grid size-10 place-items-center rounded-lg text-ink-faint hover:bg-black/5 md:size-8 hover:text-red-600"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  )}
                </div>
              ))}
              {slots.length < MAX_SLOTS && (
                <button
                  type="button"
                  onClick={() => setSlots((list) => [...list, '17:30'])}
                  className="inline-flex h-10 items-center gap-1 text-sm text-brand-700 hover:underline"
                >
                  <Plus className="size-4" /> Thêm khung giờ
                </button>
              )}
              <label className="block pt-1">
                <span className="text-xs font-medium uppercase tracking-wide text-ink-faint">Thứ tự ưu tiên</span>
                <select
                  value={order}
                  onChange={(e) => setOrder(e.target.value as QueueOrder)}
                  className="mt-1 h-11 w-full rounded-lg md:h-9 border border-line px-2 text-sm outline-none focus:border-brand-500"
                >
                  <option value="score">Điểm AI cao đăng trước</option>
                  <option value="newest">Bài mới thu thập đăng trước</option>
                  <option value="oldest">Bài cũ đăng trước</option>
                </select>
              </label>
              <Button
                variant="primary"
                className="w-full"
                disabled={!dirty || validSlots.length === 0}
                loading={busy === 'config'}
                onClick={() => saveConfig({ slots: validSlots, order }).catch(() => undefined)}
              >
                Lưu khung giờ
              </Button>
              <p className="text-xs text-ink-faint">
                Mặc định 08:30 (sáng), 12:00 (nghỉ trưa), 20:30 (tối) – 3 lúc khách lướt Threads nhiều nhất. Bài được xếp vào khung gần
                với giờ AI gợi ý nhất.
              </p>
            </div>
          </CollapsibleCard>

          <CollapsibleCard className="order-5" title="Kết quả gần đây" icon={<CalendarClock className="size-4 text-brand-600" />}>
            {history.length === 0 ? (
              <p className="px-5 py-4 text-sm text-ink-soft">Chưa chạy khung nào.</p>
            ) : (
              <ul className="divide-y divide-line text-sm">
                {history.map(([key, result]) => {
                  const r = RESULT_LABEL[result] ?? { text: result, tone: 'neutral' as const };
                  return (
                    <li key={key} className="flex items-center justify-between px-5 py-2">
                      <span className="tabular-nums text-ink-soft">
                        {key.slice(8, 10)}/{key.slice(5, 7)} · {key.split('@')[1]}
                      </span>
                      <Chip tone={r.tone}>{r.text}</Chip>
                    </li>
                  );
                })}
              </ul>
            )}
          </CollapsibleCard>
        </div>

        <div className="contents lg:col-span-8 lg:block lg:space-y-5">
          <div className="order-2 grid grid-cols-3 gap-2 sm:gap-4">
            <Mini label="Hàng đợi" value={queue.length} />
            <Mini label="Đủ đăng" value={validSlots.length ? `${Math.floor(queue.length / validSlots.length)} ngày` : '–'} />
            <Mini label="Đã loại / lỗi" value={excluded.length} />
          </div>

          <Card className="order-3">
            <CardHeader title="Lịch 7 ngày tới (dự kiến)" icon={<Sparkles className="size-4 text-brand-600" />} />
            {plan.length === 0 ? (
              <p className="px-5 py-6 text-sm text-ink-soft">Không có khung giờ nào.</p>
            ) : (
              <div className="divide-y divide-line">
                {Object.entries(grouped).map(([date, items], day) => (
                  <div key={date} className={`px-4 py-3 sm:px-5 ${day >= 2 && !wholeWeek ? 'max-lg:hidden' : ''}`}>
                    <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-faint">{dayLabel(date, now.date)}</div>
                    <div className="space-y-2">
                      {items.map((s) => (
                        <div key={s.key} className="flex items-center gap-3">
                          <span className="w-12 shrink-0 font-semibold tabular-nums">{s.time}</span>
                          {s.post ? (
                            <>
                              <Link href={`/posts/${s.post.postId}`} className="size-12 shrink-0 overflow-hidden rounded-lg bg-canvas">
                                {s.post.media.find((m) => m.driveId)?.driveId ? (
                                  <img
                                    src={mediaUrl(s.post.media.find((m) => m.driveId)!.driveId as string, { thumb: 160 })}
                                    alt=""
                                    loading="lazy"
                                    className="size-full object-cover"
                                  />
                                ) : (
                                  <span className="grid size-full place-items-center text-ink-faint">
                                    <ImageOff className="size-4" />
                                  </span>
                                )}
                              </Link>
                              <div className="min-w-0 flex-1">
                                <Link href={`/posts/${s.post.postId}`} className="line-clamp-1 text-sm font-medium hover:underline">
                                  {s.post.content?.productName || s.post.caption.split('\n')[0] || 'Bài không có chữ'}
                                </Link>
                                <div className="mt-0.5 flex items-center gap-1.5 overflow-hidden whitespace-nowrap text-xs text-ink-faint sm:flex-wrap">
                                  {holidayFor(s.post, s.date) && <Chip tone="green">{holidayFor(s.post, s.date)}</Chip>}
                                  {s.post.content?.category && <Chip tone="brand" className={holidayFor(s.post, s.date) ? 'max-sm:hidden' : ''}>{s.post.content.category}</Chip>}
                                  {s.post.content?.score != null && <Chip tone={scoreTone(s.post.content.score)} className={holidayFor(s.post, s.date) ? 'max-sm:hidden' : 'max-[374px]:hidden'}>{s.post.content.score}/10</Chip>}
                                  {s.matchesAi ? (
                                    <span className="hidden items-center gap-1 text-emerald-700 sm:inline-flex">
                                      <CheckCircle2 className="size-3.5" /> đúng giờ AI gợi ý
                                    </span>
                                  ) : s.post.content?.analyzedAt ? (
                                    <span className="max-sm:hidden">AI gợi ý: {s.post.content.bestTime.slice(0, 40)}</span>
                                  ) : (
                                    <span className="max-sm:hidden">AI sẽ phân tích trước khi đăng</span>
                                  )}
                                </div>
                              </div>
                              <Button
                                size="sm"
                                variant="ghost"
                                loading={busy === s.post.postId}
                                onClick={() => setQueue(s.post as Post, 'SKIP')}
                                title="Không tự đăng bài này"
                                className="max-sm:px-2"
                              >
                                <EyeOff className="size-3.5 max-sm:hidden" /> Bỏ qua
                              </Button>
                            </>
                          ) : (
                            <span className="text-sm text-ink-faint">Hết bài trong hàng đợi – crawler sẽ bổ sung khi shop đăng bài mới</span>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
                {!wholeWeek && Object.keys(grouped).length > 2 && (
                  <button type="button" onClick={() => setWholeWeek(true)} className="h-12 w-full text-sm font-medium text-brand-700 lg:hidden">
                    Xem cả tuần
                  </button>
                )}
              </div>
            )}
          </Card>

          {excluded.length > 0 && (
            <Card className="order-3">
              <CardHeader title="Đã loại khỏi hàng đợi" icon={<EyeOff className="size-4 text-ink-faint" />} />
              <ul className="divide-y divide-line">
                {excluded.map((p) => (
                  <li key={p.postId} className="flex items-center gap-3 px-5 py-2.5 text-sm">
                    {p.content?.queue === 'FAILED' ? (
                      <AlertCircle className="size-4 shrink-0 text-red-600" />
                    ) : (
                      <EyeOff className="size-4 shrink-0 text-ink-faint" />
                    )}
                    <div className="min-w-0 flex-1">
                      <Link href={`/posts/${p.postId}`} className="line-clamp-1 hover:underline">
                        {p.content?.productName || p.caption.split('\n')[0]}
                      </Link>
                      {p.content?.queue === 'FAILED' && <div className="line-clamp-1 text-xs text-red-700">{p.content.publishError}</div>}
                    </div>
                    <Button size="sm" variant="ghost" loading={busy === p.postId} onClick={() => setQueue(p, '')}>
                      {p.content?.queue === 'FAILED' ? <RotateCcw className="size-3.5" /> : <Undo2 className="size-3.5" />}
                      {p.content?.queue === 'FAILED' ? 'Thử lại' : 'Đưa lại'}
                    </Button>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

function Mini({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="rounded-2xl border border-line bg-surface px-3 py-2.5 shadow-card sm:px-4 sm:py-3">
      <div className="text-xs text-ink-soft">{label}</div>
      <div className="mt-1 whitespace-nowrap text-lg font-semibold tabular-nums sm:text-xl">{value}</div>
    </div>
  );
}
