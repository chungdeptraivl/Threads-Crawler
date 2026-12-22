'use client';

import { FileSpreadsheet, Search, Send, Sparkles, Square, Star, Tags, Images } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { api, MEDIA_TYPE_LABEL } from '@/lib/format';
import type { Post, PostContent } from '@/lib/types';
import { PostCard } from './post-card';
import { useToast } from './toast';
import { Button } from './ui';

type StatusFilter = 'all' | 'todo' | 'analyzed' | 'published';
type Sort = 'newest' | 'oldest' | 'score';
const UNCATEGORIZED = '__none__';

export function PostBrowser({ posts: initial, sheetUrl }: { posts: Post[]; sheetUrl: string }) {
  const toast = useToast();
  const [posts, setPosts] = useState(initial);
  const [query, setQuery] = useState('');
  const [shop, setShop] = useState('all');
  const [type, setType] = useState('all');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [category, setCategory] = useState('all');
  const [sort, setSort] = useState<Sort>('newest');
  const [bulk, setBulk] = useState<{ done: number; total: number; failed: number } | null>(null);
  const stopRef = useRef(false);

  const shops = useMemo(() => [...new Set(posts.map((p) => p.pageUsername))].sort(), [posts]);

  // Everything except the category filter, so chip counts reflect the other filters.
  const base = useMemo(() => {
    const q = query.trim().toLowerCase();
    return posts.filter((p) => {
      if (shop !== 'all' && p.pageUsername !== shop) return false;
      if (type !== 'all' && p.mediaType !== type) return false;
      if (status === 'todo' && p.content?.analyzedAt) return false;
      if (status === 'analyzed' && !p.content?.analyzedAt) return false;
      if (status === 'published' && p.content?.publishStatus !== 'PUBLISHED') return false;
      if (!q) return true;
      const c = p.content;
      return [p.caption, c?.caption, c?.productName, c?.category, ...(c?.tags ?? [])]
        .filter(Boolean)
        .some((t) => (t as string).toLowerCase().includes(q));
    });
  }, [posts, query, shop, type, status]);

  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of base) {
      const c = p.content?.category || UNCATEGORIZED;
      counts.set(c, (counts.get(c) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => (a[0] === UNCATEGORIZED ? 1 : b[0] === UNCATEGORIZED ? -1 : b[1] - a[1]));
  }, [base]);

  const visible = useMemo(() => {
    const list = base.filter((p) => category === 'all' || (p.content?.category || UNCATEGORIZED) === category);
    return [...list].sort((a, b) => {
      if (sort === 'score') return (b.content?.score ?? -1) - (a.content?.score ?? -1);
      const cmp = (a.postedAt || '').localeCompare(b.postedAt || '');
      return sort === 'oldest' ? cmp : -cmp;
    });
  }, [base, category, sort]);

  const stats = useMemo(
    () => ({
      total: posts.length,
      analyzed: posts.filter((p) => p.content?.analyzedAt).length,
      published: posts.filter((p) => p.content?.publishStatus === 'PUBLISHED').length,
      hot: posts.filter((p) => (p.content?.score ?? 0) >= 8).length,
      media: posts.reduce((n, p) => n + p.media.length, 0),
    }),
    [posts],
  );

  const updateContent = (postId: string, content: PostContent) =>
    setPosts((list) => list.map((p) => (p.postId === postId ? { ...p, content } : p)));

  const todo = visible.filter((p) => !p.content?.analyzedAt);

  async function analyzeAll() {
    const queue = [...todo];
    if (queue.length === 0) return;
    stopRef.current = false;
    let done = 0;
    let failed = 0;
    setBulk({ done, total: queue.length, failed });
    const worker = async () => {
      while (queue.length > 0 && !stopRef.current) {
        const post = queue.shift() as Post;
        try {
          const { content } = await api<{ content: PostContent }>(`/api/posts/${post.postId}/analyze`, { method: 'POST' });
          updateContent(post.postId, content);
        } catch {
          failed++;
        }
        done++;
        setBulk({ done, total: done + queue.length, failed });
      }
    };
    await Promise.all([worker(), worker()]);
    setBulk(null);
    toast(
      failed > 0 ? `Đã phân tích ${done - failed} bài, ${failed} bài lỗi (thử lại sau)` : `Đã phân tích xong ${done} bài`,
      failed > 0 ? 'error' : 'success',
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Kho bài đăng</h1>
          <p className="mt-1 text-sm text-ink-soft">
            Bài thu thập tự động từ Threads mỗi 2 tiếng · ảnh/video lưu trên Google Drive
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a
            href={sheetUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-line bg-surface px-4 text-sm font-medium hover:bg-canvas"
          >
            <FileSpreadsheet className="size-4 text-emerald-600" /> Google Sheet
          </a>
          {bulk ? (
            <Button variant="secondary" onClick={() => (stopRef.current = true)}>
              <Square className="size-3.5 fill-current" /> Dừng ({bulk.done}/{bulk.total})
            </Button>
          ) : (
            <Button variant="primary" onClick={analyzeAll} disabled={todo.length === 0}>
              <Sparkles className="size-4" />
              {todo.length > 0 ? `AI phân tích ${todo.length} bài` : 'Đã phân tích hết'}
            </Button>
          )}
        </div>
      </div>

      {bulk && (
        <div className="overflow-hidden rounded-full bg-black/5">
          <div
            className="h-1.5 rounded-full bg-brand-500 transition-all"
            style={{ width: `${Math.round((bulk.done / Math.max(1, bulk.total)) * 100)}%` }}
          />
        </div>
      )}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat icon={<Images className="size-4" />} label="Tổng bài" value={stats.total} hint={`${stats.media} ảnh/video`} />
        <Stat icon={<Tags className="size-4" />} label="Đã phân tích AI" value={stats.analyzed} hint={`${stats.total - stats.analyzed} bài chưa phân tích`} />
        <Stat icon={<Star className="size-4" />} label="Tiềm năng cao" value={stats.hot} hint="Điểm AI từ 8/10" />
        <Stat icon={<Send className="size-4" />} label="Đã đăng Threads" value={stats.published} hint="Qua nút Đăng bài" />
      </div>

      <div className="space-y-3 rounded-2xl border border-line bg-surface p-3 shadow-card">
        <div className="flex flex-wrap gap-2">
          <label className="relative min-w-56 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Tìm theo caption, sản phẩm, nhãn…"
              className="h-10 w-full rounded-lg border border-line bg-canvas/60 pl-9 pr-3 text-sm outline-none focus:border-brand-500 focus:bg-white"
            />
          </label>
          <Select value={shop} onChange={setShop} options={[['all', 'Tất cả shop'], ...shops.map((s) => [s, `@${s}`] as [string, string])]} />
          <Select
            value={type}
            onChange={setType}
            options={[['all', 'Mọi loại media'], ...Object.entries(MEDIA_TYPE_LABEL)]}
          />
          <Select
            value={status}
            onChange={(v) => setStatus(v as StatusFilter)}
            options={[
              ['all', 'Mọi trạng thái'],
              ['todo', 'Chưa phân tích'],
              ['analyzed', 'Đã phân tích'],
              ['published', 'Đã đăng'],
            ]}
          />
          <Select
            value={sort}
            onChange={(v) => setSort(v as Sort)}
            options={[
              ['newest', 'Mới nhất'],
              ['oldest', 'Cũ nhất'],
              ['score', 'Điểm AI cao'],
            ]}
          />
        </div>
        <div className="scrollbar-thin flex gap-2 overflow-x-auto pb-1">
          <CategoryChip active={category === 'all'} onClick={() => setCategory('all')} label="Tất cả" count={base.length} />
          {categories.map(([c, n]) => (
            <CategoryChip
              key={c}
              active={category === c}
              onClick={() => setCategory(c)}
              label={c === UNCATEGORIZED ? 'Chưa phân loại' : c}
              count={n}
              muted={c === UNCATEGORIZED}
            />
          ))}
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-line py-20 text-center text-sm text-ink-soft">
          Không có bài nào khớp bộ lọc.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {visible.map((p) => (
            <PostCard key={p.postId} post={p} />
          ))}
        </div>
      )}
    </div>
  );
}

function Stat({ icon, label, value, hint }: { icon: React.ReactNode; label: string; value: number; hint: string }) {
  return (
    <div className="rounded-2xl border border-line bg-surface p-4 shadow-card">
      <div className="flex items-center gap-2 text-xs font-medium text-ink-soft">
        <span className="grid size-7 place-items-center rounded-lg bg-brand-50 text-brand-600">{icon}</span>
        {label}
      </div>
      <div className="mt-2 text-2xl font-semibold tabular-nums">{value}</div>
      <div className="text-xs text-ink-faint">{hint}</div>
    </div>
  );
}

function Select({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: [string, string][] }) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="h-10 rounded-lg border border-line bg-canvas/60 px-3 text-sm outline-none focus:border-brand-500"
    >
      {options.map(([v, l]) => (
        <option key={v} value={v}>
          {l}
        </option>
      ))}
    </select>
  );
}

function CategoryChip({ active, onClick, label, count, muted }: { active: boolean; onClick: () => void; label: string; count: number; muted?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition-colors ${
        active ? 'border-ink bg-ink text-white' : `border-line bg-canvas/60 hover:border-ink-faint ${muted ? 'text-ink-faint' : 'text-ink'}`
      }`}
    >
      {label}
      <span className={`text-xs tabular-nums ${active ? 'text-white/70' : 'text-ink-faint'}`}>{count}</span>
    </button>
  );
}
