'use client';

import { CheckSquare, FileSpreadsheet, Plus, RotateCcw, Search, Send, SlidersHorizontal, Sparkles, Square, Star, Tags, Images, Trash2, X } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useRef, useState } from 'react';
import { api, MEDIA_TYPE_LABEL } from '@/lib/format';
import { emptyContent, pageLabel, type Post, type PostContent } from '@/lib/types';
import { PostCard } from './post-card';
import { useToast } from './toast';
import { Button } from './ui';

type StatusFilter = 'all' | 'todo' | 'analyzed' | 'published';
type Sort = 'newest' | 'oldest' | 'score';
const UNCATEGORIZED = '__none__';

const TRASH_HINT = 'Sản phẩm đã xóa: không hiện trên shop, không tự đăng và không bị cào lại';

export function PostBrowser({ posts: initialAll, sheetUrl }: { posts: Post[]; sheetUrl: string }) {
  const toast = useToast();
  const [all, setPosts] = useState(initialAll);
  const [trash, setTrash] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [working, setWorking] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const live = useMemo(() => all.filter((p) => !p.content?.deletedAt), [all]);
  const deletedCount = all.length - live.length;
  /** Everything below works on the current view: the live products, or the trash. */
  const posts = useMemo(() => (trash ? all.filter((p) => p.content?.deletedAt) : live), [trash, all, live]);
  const [query, setQuery] = useState('');
  const [shop, setShop] = useState('all');
  const [type, setType] = useState('all');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [category, setCategory] = useState('all');
  const [sort, setSort] = useState<Sort>('newest');
  const activeFilters = [shop, type, status].filter((v) => v !== 'all').length + (sort === 'newest' ? 0 : 1);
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
      total: live.length,
      analyzed: live.filter((p) => p.content?.analyzedAt).length,
      published: live.filter((p) => p.content?.publishStatus === 'PUBLISHED').length,
      hot: live.filter((p) => (p.content?.score ?? 0) >= 8).length,
      media: live.reduce((n, p) => n + p.media.length, 0),
    }),
    [live],
  );

  const updateContent = (postId: string, content: PostContent) =>
    setPosts((list) => list.map((p) => (p.postId === postId ? { ...p, content } : p)));

  const todo = visible.filter((p) => !p.content?.analyzedAt);

  // Only what is on screen counts, so changing a filter can never delete something out of sight.
  const chosen = visible.filter((p) => selected.has(p.postId)).map((p) => p.postId);

  function stopSelecting() {
    setSelecting(false);
    setSelected(new Set());
  }

  function switchView(toTrash: boolean) {
    setTrash(toTrash);
    setCategory('all');
    stopSelecting();
  }

  const toggle = (id: string) =>
    setSelected((s) => {
      const next = new Set(s);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const markDeleted = (ids: string[], deletedAt: string) =>
    setPosts((list) =>
      list.map((p) => (ids.includes(p.postId) ? { ...p, content: { ...(p.content ?? emptyContent(p.postId)), deletedAt } } : p)),
    );

  async function remove(ids: string[]) {
    if (ids.length === 0 || working) return;
    const what = ids.length === 1 ? 'sản phẩm này' : `${ids.length} sản phẩm`;
    if (!window.confirm(`Xóa ${what}? Sản phẩm sẽ biến mất khỏi kho, trang shop và lịch tự đăng. Bạn có thể khôi phục trong Thùng rác.`)) return;
    setWorking(true);
    try {
      const { deleted, busy, deletedAt } = await api<{ deleted: string[]; busy: string[]; deletedAt: string }>('/api/posts', {
        method: 'DELETE',
        body: JSON.stringify({ ids }),
      });
      markDeleted(deleted, deletedAt);
      if (busy.length > 0) toast(`Đã xóa ${deleted.length}. ${busy.length} bài đang được đăng, hãy xóa lại sau vài phút.`, 'error');
      else toast(`Đã chuyển ${deleted.length} sản phẩm vào Thùng rác`);
      stopSelecting();
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setWorking(false);
    }
  }

  async function restore(ids: string[]) {
    if (ids.length === 0 || working) return;
    setWorking(true);
    try {
      await api('/api/posts', { method: 'PATCH', body: JSON.stringify({ ids }) });
      markDeleted(ids, '');
      toast(`Đã khôi phục ${ids.length} sản phẩm`);
      stopSelecting();
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setWorking(false);
    }
  }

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
    <div className="space-y-4 md:space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2 md:items-end md:gap-4">
        <div className="max-md:flex-1">
          <h1 className="whitespace-nowrap text-xl font-semibold tracking-tight max-[359px]:text-base md:text-2xl">{trash ? 'Thùng rác' : 'Kho bài đăng'}</h1>
          <p className="mt-1 text-sm text-ink-soft max-md:hidden">
            {trash
              ? TRASH_HINT
              : 'Bài thu thập tự động từ Threads mỗi 2 tiếng · ảnh/video lưu trên Google Drive'}
          </p>
        </div>
        {/* On phones the buttons sit beside the title, and the AI action takes its own full-width row. */}
        <div className="flex flex-wrap gap-2 max-md:contents">
          <Button className="max-md:px-3" onClick={() => switchView(!trash)} aria-label={trash ? 'Đóng thùng rác' : `Thùng rác (${deletedCount})`}>
            {trash ? <X className="size-4" /> : <Trash2 className="size-4" />}
            {trash ? (
              'Đóng'
            ) : (
              <span className={deletedCount === 0 ? 'max-md:hidden' : ''}>
                <span className="max-md:hidden">Thùng rác </span>({deletedCount})
              </span>
            )}
          </Button>
          <Link
            href="/posts/new"
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-line bg-surface px-3 text-sm md:px-4 font-medium hover:bg-canvas"
          >
            <Plus className="size-4 text-brand-600" /> <span>
              Thêm<span className="max-md:hidden"> sản phẩm</span>
            </span>
          </Link>
          <a
            href={sheetUrl}
            target="_blank"
            rel="noreferrer"
            className="hidden h-10 items-center gap-2 rounded-lg border border-line bg-surface px-4 text-sm font-medium hover:bg-canvas md:inline-flex"
          >
            <FileSpreadsheet className="size-4 text-emerald-600" /> Google Sheet
          </a>
          {bulk ? (
            <Button variant="secondary" onClick={() => (stopRef.current = true)} className="max-md:w-full">
              <Square className="size-3.5 fill-current" /> Dừng ({bulk.done}/{bulk.total})
            </Button>
          ) : trash ? null : (
            <Button variant="primary" onClick={analyzeAll} disabled={todo.length === 0} className={todo.length === 0 ? 'max-md:hidden' : 'max-md:w-full'}>
              <Sparkles className="size-4" />
              {todo.length > 0 ? `AI phân tích ${todo.length} bài` : 'Đã phân tích hết'}
            </Button>
          )}
        </div>
        {trash && <p className="w-full text-sm text-ink-soft md:hidden">{TRASH_HINT}</p>}
      </div>

      {bulk && (
        <div className="overflow-hidden rounded-full bg-black/5">
          <div
            className="h-1.5 rounded-full bg-brand-500 transition-all"
            style={{ width: `${Math.round((bulk.done / Math.max(1, bulk.total)) * 100)}%` }}
          />
        </div>
      )}

      <div className="hidden grid-cols-2 gap-4 md:grid lg:grid-cols-4">
        <Stat icon={<Images className="size-4" />} label="Tổng bài" value={stats.total} hint={`${stats.media} ảnh/video`} />
        <Stat icon={<Tags className="size-4" />} label="Đã phân tích AI" value={stats.analyzed} hint={`${stats.total - stats.analyzed} bài chưa phân tích`} />
        <Stat icon={<Star className="size-4" />} label="Tiềm năng cao" value={stats.hot} hint="Điểm AI từ 8/10" />
        <Stat icon={<Send className="size-4" />} label="Đã đăng Threads" value={stats.published} hint="Qua nút Đăng bài" />
      </div>

      <div className="space-y-3 md:rounded-2xl md:border md:border-line md:bg-surface md:p-3 md:shadow-card">
        <div className="flex flex-wrap gap-2">
          <label className="relative min-w-0 flex-1 md:min-w-56">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Tìm sản phẩm…"
              className="h-11 w-full rounded-lg border border-line bg-surface md:h-10 md:bg-canvas/60 pl-9 pr-3 text-sm outline-none focus:border-brand-500 focus:bg-white"
            />
          </label>
          <button
            type="button"
            aria-expanded={showFilters}
            onClick={() => setShowFilters(!showFilters)}
            className={`flex h-11 items-center gap-1.5 rounded-lg border bg-surface px-3.5 text-sm font-medium md:hidden ${
              showFilters || activeFilters > 0 ? 'border-brand-500 text-brand-700' : 'border-line'
            }`}
          >
            <SlidersHorizontal className="size-4" /> Lọc{activeFilters > 0 && ` (${activeFilters})`}
          </button>
          <div className={`w-full grid-cols-2 gap-2 md:contents ${showFilters ? 'grid' : 'hidden'}`}>
          <Select value={shop} onChange={setShop} options={[['all', 'Tất cả shop'], ...shops.map((s) => [s, pageLabel(s)] as [string, string])]} />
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
        </div>
        <div className="scrollbar-none -mx-4 flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:px-0">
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

      <div
        className={`flex min-h-10 flex-wrap items-center gap-2 text-sm ${
          selecting
            ? 'z-50 border-line bg-surface p-2.5 shadow-lift max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:mb-0! max-md:border-t max-md:px-4 max-md:pb-[calc(0.75rem+env(safe-area-inset-bottom))] md:sticky md:top-20 md:z-30 md:rounded-xl md:border'
            : 'justify-between'
        }`}
      >
        {selecting ? (
          <>
            <span className="px-1 font-medium">Đã chọn {chosen.length}</span>
            <Button size="sm" variant="ghost" onClick={() => setSelected(new Set(visible.map((p) => p.postId)))}>
              Chọn tất cả ({visible.length})
            </Button>
            <span className="ml-auto flex gap-2 max-md:w-full max-md:*:h-11 max-md:*:flex-1">
              <Button size="sm" onClick={stopSelecting}>
                Hủy
              </Button>
              {trash ? (
                <Button size="sm" variant="primary" loading={working} disabled={chosen.length === 0} onClick={() => restore(chosen)}>
                  <RotateCcw className="size-3.5" /> Khôi phục {chosen.length}
                </Button>
              ) : (
                <Button size="sm" variant="danger" loading={working} disabled={chosen.length === 0} onClick={() => remove(chosen)}>
                  <Trash2 className="size-3.5" /> Xóa {chosen.length}
                </Button>
              )}
            </span>
          </>
        ) : (
          visible.length > 0 && (
            <>
              <span className="text-ink-soft">{visible.length} sản phẩm</span>
              <Button size="sm" onClick={() => setSelecting(true)}>
                <CheckSquare className="size-3.5" /> Chọn nhiều
              </Button>
            </>
          )
        )}
      </div>

      {visible.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-line py-20 text-center text-sm text-ink-soft">
          {trash && posts.length === 0 ? 'Thùng rác trống.' : 'Không có bài nào khớp bộ lọc.'}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-3 xl:grid-cols-4">
          {visible.map((p) => (
            <PostCard
              key={p.postId}
              post={p}
              selecting={selecting}
              selected={selecting && selected.has(p.postId)}
              onToggle={() => toggle(p.postId)}
              {...(trash ? { onRestore: () => restore([p.postId]) } : { onDelete: () => remove([p.postId]) })}
            />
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
      className="h-11 min-w-0 rounded-lg border border-line bg-surface px-3 text-sm outline-none focus:border-brand-500 md:h-10 md:bg-canvas/60"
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
      className={`flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-sm transition-colors ${
        active ? 'border-ink bg-ink text-white' : `border-line bg-surface hover:border-ink-faint ${muted ? 'text-ink-faint' : 'text-ink'}`
      }`}
    >
      {label}
      <span className={`text-xs tabular-nums ${active ? 'text-white/70' : 'text-ink-faint'}`}>{count}</span>
    </button>
  );
}
