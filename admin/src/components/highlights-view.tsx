'use client';

import { BookOpen, Check, ChevronDown, Download, Loader2, Sparkles, Upload, Wand2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { api, formatDateTime, mediaUrl } from '@/lib/format';
import { HIGHLIGHT_GROUPS, HIGHLIGHTS, type Highlight } from '@/lib/highlights';
import type { PostContent } from '@/lib/types';
import { useToast } from './toast';
import { Button, Card, Chip } from './ui';

export interface HighlightProduct {
  id: string;
  name: string;
  category: string;
  coverId: string;
  highlights: string[];
  igStory: string;
  igStoryAt: string;
  igStatus: string;
}

interface Props {
  products: HighlightProduct[];
  done: Record<string, string>;
  instagram: string;
}

/** Draws a 1080×1920 highlight cover (gradient + emoji) in the browser and downloads it as PNG. */
function downloadCover(h: Highlight) {
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1920;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const g = ctx.createLinearGradient(0, 0, 1080, 1920);
  g.addColorStop(0, h.colors[0]);
  g.addColorStop(1, h.colors[1]);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 1080, 1920);
  ctx.fillStyle = 'rgba(255,255,255,0.28)';
  ctx.beginPath();
  ctx.arc(540, 960, 330, 0, Math.PI * 2);
  ctx.fill();
  ctx.font = '360px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(h.emoji, 540, 990);
  canvas.toBlob((blob) => {
    if (!blob) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `bia-noi-bat-${h.id}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }, 'image/png');
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function HighlightsView({ products: initial, done: initialDone, instagram }: Props) {
  const toast = useToast();
  const router = useRouter();
  const [products, setProducts] = useState(initial);
  const [done, setDone] = useState(initialDone);
  const [open, setOpen] = useState<string>('');
  const [busy, setBusy] = useState<string>('');

  const byHighlight = useMemo(() => {
    const m = new Map<string, HighlightProduct[]>();
    for (const h of HIGHLIGHTS) m.set(h.id, []);
    for (const p of products) for (const id of p.highlights) m.get(id)?.push(p);
    return m;
  }, [products]);
  const unclassified = products.filter((p) => p.highlights.length === 0).length;

  async function classify(mode: 'missing' | 'all') {
    if (mode === 'all' && !window.confirm('AI sẽ phân loại lại TẤT CẢ sản phẩm (ghi đè lựa chọn cũ). Tiếp tục?')) return;
    setBusy(`classify-${mode}`);
    try {
      const r = await api<{ total: number; saved: number; errors: string[] }>('/api/highlights/classify', {
        method: 'POST',
        body: JSON.stringify({ mode }),
      });
      if (r.errors.length > 0) toast(`AI lỗi một phần: ${r.errors[0]}`, 'error');
      toast(`Đã phân loại ${r.saved}/${r.total} sản phẩm`);
      router.refresh();
      setTimeout(() => window.location.reload(), 400);
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy('');
    }
  }

  async function postStory(p: HighlightProduct) {
    if (!window.confirm(`Đăng ảnh đại diện của "${p.name}" lên story Instagram @${instagram}?`)) return;
    setBusy(`story-${p.id}`);
    const update = (c: PostContent) =>
      setProducts((list) => list.map((x) => (x.id === p.id ? { ...x, igStory: c.igStory, igStoryAt: c.igStoryAt, igStatus: c.igStatus } : x)));
    try {
      let { content } = await api<{ content: PostContent }>(`/api/posts/${p.id}/instagram`, {
        method: 'POST',
        body: JSON.stringify({ caption: '', driveIds: [p.coverId], feed: false, story: true, force: true }),
      });
      for (let i = 0; i < 30 && content.igStatus === 'PROCESSING'; i++) {
        await sleep(6000);
        ({ content } = await api<{ content: PostContent }>(`/api/posts/${p.id}/instagram`));
      }
      update(content);
      if (content.igStory === 'PUBLISHED' || content.igStory === 'PARTIAL') toast('Đã đăng story!');
      else toast(content.igError || 'Đăng story thất bại', 'error');
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy('');
    }
  }

  async function tick(postId: string, highlightId: string, value: boolean) {
    const key = `${postId}:${highlightId}`;
    setDone((d) => {
      const next = { ...d };
      if (value) next[key] = new Date().toISOString();
      else delete next[key];
      return next;
    });
    try {
      const r = await api<{ done: Record<string, string> }>('/api/highlights/done', {
        method: 'PATCH',
        body: JSON.stringify({ postId, highlightId, done: value }),
      });
      setDone(r.done);
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  }

  return (
    <div className="space-y-4 md:space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight md:text-2xl">Tin nổi bật Instagram</h1>
          <p className="mt-1 text-sm text-ink-soft max-md:hidden">
            AI xếp mỗi mẫu đồ vào các nhóm theo mùa, ngày lễ và phong cách (một mẫu có thể thuộc nhiều nhóm)
            {instagram ? ` · @${instagram}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap gap-2 max-md:w-full max-md:*:w-full">
          <Button variant="secondary" onClick={() => classify('all')} loading={busy === 'classify-all'} disabled={Boolean(busy)}>
            <Wand2 className="size-4" /> Phân loại lại tất cả
          </Button>
          <Button onClick={() => classify('missing')} loading={busy === 'classify-missing'} disabled={Boolean(busy) || unclassified === 0} className={unclassified === 0 ? 'max-md:hidden' : ''}>
            <Sparkles className="size-4" /> AI phân loại {unclassified > 0 ? `${unclassified} mẫu chưa có nhóm` : '(đã đủ)'}
          </Button>
        </div>
      </div>

      <details className="group rounded-2xl bg-surface p-4 shadow-card ring-1 ring-line sm:p-5">
        <summary className="flex cursor-pointer list-none items-center gap-2 font-medium">
          <BookOpen className="size-4 shrink-0 text-brand-600" />
          <span>
            Cách thêm vào Tin nổi bật<span className="max-md:hidden"> trên Instagram (Meta không cho làm tự động)</span>
          </span>
          <ChevronDown className="ml-auto size-4 shrink-0 transition group-open:rotate-180" />
        </summary>
        <ol className="mt-4 list-decimal space-y-2 pl-5 text-sm leading-relaxed text-ink-soft">
          <li>
            Đăng story cho mẫu đồ: tự động khi đăng bài (nếu bật Story), hoặc bấm <b>Đăng story</b> ở danh sách bên dưới – chỉ đăng ảnh đầu
            tiên làm đại diện.
          </li>
          <li>
            Lần đầu tạo nhóm: mở Instagram → <b>Trang cá nhân</b> → nút <b>+ Mới</b> dưới phần tiểu sử → chọn các story của nhóm (story
            cũ hơn 24 giờ vẫn nằm trong kho lưu trữ) → <b>Tiếp</b> → đặt tên đúng như tên nhóm → <b>Chỉnh sửa ảnh bìa</b> → chọn ảnh bìa đã
            tải ở đây.
          </li>
          <li>
            Thêm vào nhóm đã có: mở story vừa đăng → <b>Nổi bật</b> (biểu tượng trái tim ở góc dưới) → chọn nhóm. Một story có thể thêm
            vào nhiều nhóm.
          </li>
          <li>
            Tick <b>Đã thêm</b> ở mẫu tương ứng để theo dõi mẫu nào còn thiếu.
          </li>
        </ol>
      </details>

      {HIGHLIGHT_GROUPS.map((group) => (
        <section key={group.id} className="space-y-3">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-ink-faint">{group.label}</h2>
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2 md:gap-3 xl:grid-cols-3">
            {HIGHLIGHTS.filter((h) => h.group === group.id).map((h) => {
              const list = byHighlight.get(h.id) ?? [];
              const added = list.filter((p) => done[`${p.id}:${h.id}`]).length;
              const isOpen = open === h.id;
              return (
                <Card key={h.id} className={isOpen ? 'md:col-span-2 xl:col-span-3' : ''}>
                  <div className="flex items-center gap-3 p-3 sm:p-4">
                    <span
                      className="grid size-11 shrink-0 place-items-center rounded-full text-xl md:size-14 md:text-2xl ring-2 ring-white shadow-card"
                      style={{ background: `linear-gradient(135deg, ${h.colors[0]}, ${h.colors[1]})` }}
                    >
                      {h.emoji}
                    </span>
                    <button type="button" onClick={() => setOpen(isOpen ? '' : h.id)} className="min-w-0 flex-1 text-left">
                      <span className="block font-semibold">{h.label}</span>
                      <span className="block text-sm text-ink-soft">
                        {list.length} mẫu{list.length > 0 ? ` · đã thêm ${added}/${list.length}` : ''}
                      </span>
                    </button>
                    <Button size="sm" variant="ghost" onClick={() => downloadCover(h)} title="Tải ảnh bìa cho tin nổi bật" className="max-sm:px-2">
                      <Download className="size-4" /> Bìa
                    </Button>
                    <button
                      type="button"
                      onClick={() => setOpen(isOpen ? '' : h.id)}
                      aria-label={isOpen ? 'Thu gọn' : 'Xem mẫu'}
                      className="grid size-9 shrink-0 place-items-center rounded-lg hover:bg-canvas md:size-8"
                    >
                      <ChevronDown className={`size-4 transition ${isOpen ? 'rotate-180' : ''}`} />
                    </button>
                  </div>
                  {!isOpen && list.length > 0 && (
                    <div className="hidden gap-1.5 px-4 pb-4 md:flex">
                      {list.slice(0, 6).map((p) =>
                        p.coverId ? (
                          <img key={p.id} src={mediaUrl(p.coverId, { thumb: 160 })} alt="" className="size-11 rounded-lg object-cover" />
                        ) : null,
                      )}
                      {list.length > 6 && <span className="grid size-11 place-items-center rounded-lg bg-canvas text-xs text-ink-soft">+{list.length - 6}</span>}
                    </div>
                  )}
                  {isOpen && (
                    <ul className="divide-y divide-line border-t border-line">
                      {list.length === 0 && <li className="px-4 py-6 text-center text-sm text-ink-soft">Chưa có mẫu nào trong nhóm này.</li>}
                      {list.map((p) => {
                        const key = `${p.id}:${h.id}`;
                        const hasStory = p.igStory === 'PUBLISHED' || p.igStory === 'PARTIAL';
                        return (
                          <li key={p.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                            {p.coverId && <img src={mediaUrl(p.coverId, { thumb: 160 })} alt="" className="size-12 rounded-lg object-cover" />}
                            <div className="min-w-0 flex-1">
                              <Link href={`/posts/${p.id}`} className="block truncate text-sm font-medium hover:text-brand-700">
                                {p.name}
                              </Link>
                              <span className="text-xs text-ink-faint">
                                {p.category}
                                {hasStory ? ` · story đăng ${formatDateTime(p.igStoryAt)}` : ''}
                              </span>
                            </div>
                            {hasStory ? (
                              <Chip tone="green">Có story</Chip>
                            ) : instagram ? (
                              <Button size="sm" variant="secondary" onClick={() => postStory(p)} loading={busy === `story-${p.id}`} disabled={Boolean(busy) || !p.coverId}>
                                <Upload className="size-4" /> Đăng story
                              </Button>
                            ) : (
                              <Chip>Chưa kết nối Instagram</Chip>
                            )}
                            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-line px-2.5 py-1.5 text-sm hover:border-ink/20">
                              <input type="checkbox" checked={Boolean(done[key])} onChange={(e) => tick(p.id, h.id, e.target.checked)} className="size-4 accent-[#c05a33]" />
                              {done[key] ? (
                                <span className="inline-flex items-center gap-1 text-emerald-700">
                                  <Check className="size-3.5" /> Đã thêm
                                </span>
                              ) : (
                                'Đã thêm'
                              )}
                            </label>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </Card>
              );
            })}
          </div>
        </section>
      ))}
      {busy.startsWith('classify') && (
        <p className="flex items-center gap-2 text-sm text-ink-soft">
          <Loader2 className="size-4 animate-spin" /> AI đang phân loại, có thể mất 1 phút…
        </p>
      )}
    </div>
  );
}
