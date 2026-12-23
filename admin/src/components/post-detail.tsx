'use client';

import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  FileText,
  Lightbulb,
  Package,
  Loader2,
  RotateCcw,
  Save,
  Send,
  Sparkles,
  Target,
  Trash2,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { api, formatDateTime, MEDIA_TYPE_LABEL, mediaUrl } from '@/lib/format';
import {
  emptyContent,
  pageLabel,
  THREADS_CAROUSEL_MAX,
  THREADS_TEXT_LIMIT,
  threadsTextLength,
  type InstagramConnection,
  type Post,
  type PostContent,
  type ThreadsConnection,
} from '@/lib/types';
import { HighlightPicker } from './highlight-picker';
import { InstagramPanel, type IgOptions } from './instagram-panel';
import { ShopToggle } from './shop-toggle';
import { useToast } from './toast';
import { Button, Card, CardHeader, Chip, CopyButton, scoreTone } from './ui';

export function PostDetail({
  post,
  categories,
  threads,
  instagram,
  shop,
}: {
  post: Post;
  categories: string[];
  threads: ThreadsConnection;
  instagram: InstagramConnection;
  shop: { hidden: boolean; listed: boolean };
}) {
  const toast = useToast();
  const router = useRouter();
  const [content, setContent] = useState<PostContent>(post.content ?? emptyContent(post.postId));
  const stored = useMemo(() => post.media.filter((m) => m.driveId), [post.media]);
  const [active, setActive] = useState(0);
  const [selected, setSelected] = useState<string[]>(() => {
    const prev = post.content?.publishMedia ?? [];
    const ids = stored.map((m) => m.driveId as string);
    return prev.length > 0 ? prev.filter((id) => ids.includes(id)) : ids.slice(0, THREADS_CAROUSEL_MAX);
  });
  const [caption, setCaption] = useState(content.caption || post.caption);
  const [topicTag, setTopicTag] = useState(content.topicTag);
  const [busy, setBusy] = useState<'' | 'analyze' | 'save' | 'publish' | 'delete'>('');
  const [igOptions, setIgOptions] = useState<IgOptions>({
    feed: instagram.connected && instagram.autoFeed,
    story: instagram.connected && instagram.autoStory,
  });
  const withIg = instagram.connected && (igOptions.feed || igOptions.story);

  const analyzed = Boolean(content.analyzedAt);
  const length = threadsTextLength(caption);
  const tooLong = length > THREADS_TEXT_LIMIT;
  const dirty = caption !== (content.caption || post.caption) || topicTag !== content.topicTag;
  const current = post.media[active];

  // Poll while Threads is processing the post.
  useEffect(() => {
    if (content.publishStatus !== 'PROCESSING') return;
    const timer = setInterval(async () => {
      try {
        const { content: next } = await api<{ content: PostContent }>(`/api/posts/${post.postId}/publish`);
        setContent(next);
        if (next.publishStatus === 'PUBLISHED') toast('Đã đăng lên Threads!');
        if (next.publishStatus === 'ERROR') toast(next.publishError || 'Đăng bài thất bại', 'error');
      } catch {
        // transient – keep polling
      }
    }, 5000);
    return () => clearInterval(timer);
  }, [content.publishStatus, post.postId, toast]);

  async function analyze() {
    setBusy('analyze');
    try {
      const { content: next } = await api<{ content: PostContent }>(`/api/posts/${post.postId}/analyze`, { method: 'POST' });
      setContent(next);
      setCaption(next.caption);
      setTopicTag(next.topicTag);
      toast('AI đã phân tích xong');
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy('');
    }
  }

  async function save() {
    setBusy('save');
    try {
      const { content: next } = await api<{ content: PostContent }>(`/api/posts/${post.postId}/content`, {
        method: 'PATCH',
        body: JSON.stringify({ caption, topicTag }),
      });
      setContent(next);
      toast('Đã lưu');
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy('');
    }
  }

  async function remove() {
    if (!window.confirm('Xóa sản phẩm này? Sản phẩm sẽ biến mất khỏi kho, trang shop và lịch tự đăng. Bạn có thể khôi phục trong Thùng rác.')) return;
    setBusy('delete');
    try {
      const { busy: publishing } = await api<{ busy: string[] }>('/api/posts', { method: 'DELETE', body: JSON.stringify({ ids: [post.postId] }) });
      if (publishing.length > 0) throw new Error('Bài đang được đăng, hãy xóa lại sau vài phút.');
      toast('Đã chuyển vào Thùng rác');
      router.push('/');
      router.refresh();
    } catch (err) {
      toast((err as Error).message, 'error');
      setBusy('');
    }
  }

  async function publish() {
    const already = content.publishStatus === 'PUBLISHED';
    const msg = already
      ? 'Bài này ĐÃ được đăng trước đó. Bạn có chắc muốn đăng thêm một lần nữa?'
      : `Đăng bài này lên Threads @${threads.username}${withIg ? ` và Instagram @${instagram.username}` : ''} với ${selected.length} ảnh/video?`;
    if (!window.confirm(msg)) return;
    setBusy('publish');
    try {
      const { content: next, instagramError } = await api<{ content: PostContent; instagramError?: string }>(
        `/api/posts/${post.postId}/publish`,
        {
          method: 'POST',
          body: JSON.stringify({ caption, topicTag, driveIds: selected, force: already, ...(withIg ? { instagram: igOptions } : {}) }),
        },
      );
      setContent(next);
      if (instagramError) toast(`Instagram: ${instagramError}`, 'error');
      if (next.publishStatus === 'ERROR') toast(next.publishError, 'error');
      else toast('Threads đang xử lý bài đăng…');
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy('');
    }
  }

  function toggle(id: string) {
    setSelected((s) => {
      if (s.includes(id)) return s.filter((x) => x !== id);
      if (s.length >= THREADS_CAROUSEL_MAX) {
        toast(`Threads cho tối đa ${THREADS_CAROUSEL_MAX} ảnh/video mỗi bài`, 'error');
        return s;
      }
      // keep the original display order
      const order = stored.map((m) => m.driveId as string);
      return [...s, id].sort((a, b) => order.indexOf(a) - order.indexOf(b));
    });
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link href="/" className="inline-flex items-center gap-1.5 text-sm text-ink-soft hover:text-ink">
          <ArrowLeft className="size-4" /> Kho bài đăng
        </Link>
        <div className="flex flex-wrap items-center gap-2 text-sm text-ink-soft">
          <ShopToggle postId={post.postId} hidden={shop.hidden} listed={shop.listed} />
          <span>{pageLabel(post.pageUsername)}</span>·<span>{formatDateTime(post.postedAt)}</span>
          {post.postUrl && (
            <a href={post.postUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-brand-700 hover:underline">
              Bài gốc <ExternalLink className="size-3.5" />
            </a>
          )}
          <Button size="sm" variant="danger" loading={busy === 'delete'} disabled={busy !== ''} onClick={remove}>
            <Trash2 className="size-3.5" /> Xóa
          </Button>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-12">
        {/* Gallery */}
        <div className="space-y-3 lg:col-span-7">
          <Card className="overflow-hidden">
            <div className="relative grid aspect-[4/5] max-h-[78vh] w-full place-items-center bg-[#16130f]">
              {current?.driveId ? (
                current.kind === 'video' ? (
                  <video key={current.driveId} src={mediaUrl(current.driveId)} controls playsInline className="max-h-full max-w-full" />
                ) : (
                  <img key={current.driveId} src={mediaUrl(current.driveId)} alt="" className="max-h-full max-w-full object-contain" />
                )
              ) : (
                <p className="text-sm text-white/60">Ảnh/video này chưa được lưu lên Drive</p>
              )}
              {current?.driveId && (
                <a
                  href={mediaUrl(current.driveId, { download: `${post.pageUsername}_${post.postId}_${current.index + 1}.${current.kind === 'video' ? 'mp4' : 'jpg'}` })}
                  className="absolute right-3 top-3 inline-flex items-center gap-1.5 rounded-lg bg-white/90 px-3 py-1.5 text-xs font-medium text-ink shadow hover:bg-white"
                >
                  <Download className="size-3.5" /> Tải về
                </a>
              )}
              <span className="absolute left-3 top-3 rounded-full bg-black/60 px-2.5 py-1 text-xs text-white">
                {active + 1}/{post.media.length}
              </span>
            </div>
          </Card>

          {post.media.length > 0 && (
            <div>
              <div className="mb-2 flex items-center justify-between text-xs text-ink-soft">
                <span>Bấm ảnh để xem · tick ô để chọn đăng lên Threads</span>
                <span className="flex gap-3">
                  <button className="hover:text-ink" onClick={() => setSelected(stored.map((m) => m.driveId as string).slice(0, THREADS_CAROUSEL_MAX))}>
                    Chọn tất cả
                  </button>
                  <button className="hover:text-ink" onClick={() => setSelected([])}>
                    Bỏ chọn
                  </button>
                </span>
              </div>
              <div className="grid grid-cols-5 gap-2 sm:grid-cols-6 md:grid-cols-8">
                {post.media.map((m, i) => {
                  const isSelected = m.driveId ? selected.includes(m.driveId) : false;
                  return (
                    <div
                      key={i}
                      className={`relative aspect-square overflow-hidden rounded-lg border-2 transition ${
                        i === active ? 'border-ink' : 'border-transparent'
                      }`}
                    >
                      <button type="button" onClick={() => setActive(i)} className="size-full bg-canvas">
                        {m.driveId ? (
                          <img src={mediaUrl(m.driveId, { thumb: 240 })} alt="" loading="lazy" className="size-full object-cover" />
                        ) : (
                          <span className="text-[10px] text-ink-faint">chưa có</span>
                        )}
                      </button>
                      {m.kind === 'video' && (
                        <span className="pointer-events-none absolute bottom-1 left-1 rounded bg-black/70 px-1 text-[10px] text-white">video</span>
                      )}
                      {m.driveId && (
                        <label className="absolute right-1 top-1 grid size-5 cursor-pointer place-items-center rounded bg-white/90 shadow">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggle(m.driveId as string)}
                            className="size-3.5 accent-[var(--color-brand-600)]"
                          />
                        </label>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <Card>
            <CardHeader
              title="Caption gốc"
              icon={<FileText className="size-4 text-ink-faint" />}
              actions={<CopyButton text={post.caption} />}
            />
            <p className="whitespace-pre-wrap px-5 py-4 text-sm leading-relaxed">{post.caption || '(không có caption)'}</p>
            <div className="flex flex-wrap gap-2 border-t border-line px-5 py-3 text-xs text-ink-faint">
              <span>{MEDIA_TYPE_LABEL[post.mediaType] ?? post.mediaType}</span>·<span>{post.mediaCount} ảnh/video</span>·
              <span>Thu thập {formatDateTime(post.crawledAt)}</span>
            </div>
          </Card>
        </div>

        {/* Right column */}
        <div className="space-y-5 lg:col-span-5">
          <ProductInfoCard key={content.analyzedAt} content={content} categories={categories} onSaved={setContent} />

          <Card>
            <CardHeader
              title="Phân tích AI"
              icon={<Sparkles className="size-4 text-brand-600" />}
              actions={
                <Button size="sm" variant={analyzed ? 'ghost' : 'primary'} loading={busy === 'analyze'} onClick={analyze}>
                  {analyzed ? <RotateCcw className="size-3.5" /> : <Sparkles className="size-3.5" />}
                  {analyzed ? 'Phân tích lại' : 'Phân tích bằng AI'}
                </Button>
              }
            />
            {analyzed ? (
              <div className="space-y-4 px-5 py-4 text-sm">
                <div className="flex items-start justify-between gap-3">
                  <p className="text-ink-soft">{content.scoreReason}</p>
                  {content.score != null && (
                    <Chip tone={scoreTone(content.score)} className="shrink-0 text-sm">
                      {content.score}/10
                    </Chip>
                  )}
                </div>
                <Info icon={<Users className="size-4" />} label="Khách hàng mục tiêu">
                  {content.targetAudience}
                </Info>
                {content.sellingPoints.length > 0 && (
                  <Info icon={<Target className="size-4" />} label="Điểm bán hàng">
                    <ul className="list-disc space-y-0.5 pl-4">
                      {content.sellingPoints.map((s) => (
                        <li key={s}>{s}</li>
                      ))}
                    </ul>
                  </Info>
                )}
                <Info icon={<Clock className="size-4" />} label="Giờ đăng đề xuất">
                  {content.bestTime}
                </Info>
                {content.tips.length > 0 && (
                  <Info icon={<Lightbulb className="size-4" />} label="Mẹo tiếp cận người mua">
                    <ul className="list-disc space-y-0.5 pl-4">
                      {content.tips.map((s) => (
                        <li key={s}>{s}</li>
                      ))}
                    </ul>
                  </Info>
                )}
                <p className="text-xs text-ink-faint">
                  {content.aiModel} · {formatDateTime(content.analyzedAt)}
                </p>
              </div>
            ) : (
              <p className="px-5 py-6 text-sm text-ink-soft">
                AI sẽ xem ảnh và caption để phân loại sản phẩm, chấm điểm tiềm năng, gợi ý khách hàng mục tiêu, giờ đăng và viết lại
                caption chuẩn Threads giúp tiếp cận người mua tốt hơn.
              </p>
            )}
          </Card>

          <Card>
            <CardHeader title="Đăng lên Threads" icon={<Send className="size-4 text-brand-600" />} />
            <div className="space-y-3 px-5 py-4">
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="ghost" onClick={() => setCaption(post.caption)}>
                  Dùng caption gốc
                </Button>
                {content.caption && (
                  <Button size="sm" variant="ghost" onClick={() => setCaption(content.caption)}>
                    Dùng caption AI
                  </Button>
                )}
                <CopyButton text={caption} className="ml-auto" />
              </div>
              <textarea
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                rows={10}
                className={`w-full resize-y rounded-xl border px-3.5 py-3 text-sm leading-relaxed outline-none focus:border-brand-500 ${
                  tooLong ? 'border-red-300 bg-red-50/40' : 'border-line'
                }`}
              />
              <div className="flex items-center justify-between text-xs">
                <span className={tooLong ? 'font-medium text-red-600' : 'text-ink-faint'}>
                  {length}/{THREADS_TEXT_LIMIT} ký tự{tooLong ? ' – quá giới hạn của Threads' : ''}
                </span>
                <span className="text-ink-faint">
                  {selected.length}/{stored.length} ảnh/video được chọn
                </span>
              </div>
              <div>
                <Label>Chủ đề (topic) trên Threads</Label>
                <input
                  value={topicTag}
                  onChange={(e) => setTopicTag(e.target.value)}
                  maxLength={50}
                  placeholder="Ví dụ: Thời trang nữ"
                  className="mt-1 h-9 w-full rounded-lg border border-line px-3 text-sm outline-none focus:border-brand-500"
                />
              </div>

              <PublishStatus content={content} />

              <InstagramPanel
                postId={post.postId}
                connection={instagram}
                content={content}
                setContent={setContent}
                options={igOptions}
                setOptions={setIgOptions}
                caption={caption}
                selected={selected}
              />

              <HighlightPicker key={content.analyzedAt} postId={post.postId} initial={content.highlights} />

              <div className="flex flex-wrap gap-2 pt-1">
                <Button variant="secondary" onClick={save} loading={busy === 'save'} disabled={!dirty}>
                  <Save className="size-4" /> Lưu nháp
                </Button>
                {threads.connected ? (
                  <Button
                    variant="primary"
                    className="flex-1"
                    onClick={publish}
                    loading={busy === 'publish'}
                    disabled={tooLong || content.publishStatus === 'PROCESSING' || (!caption.trim() && selected.length === 0)}
                  >
                    <Send className="size-4" />
                    {content.publishStatus === 'PUBLISHED' ? 'Đăng lại' : 'Đăng lên Threads'}
                  </Button>
                ) : (
                  <Link
                    href="/settings"
                    className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-lg bg-ink px-4 text-sm font-medium text-white"
                  >
                    Kết nối tài khoản Threads để đăng
                  </Link>
                )}
              </div>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

/** The product's own details, editable whether or not the AI has analysed the post. */
function ProductInfoCard({ content, categories, onSaved }: { content: PostContent; categories: string[]; onSaved: (c: PostContent) => void }) {
  const toast = useToast();
  const [form, setForm] = useState({
    productName: content.productName,
    price: content.price,
    category: content.category,
    tags: content.tags.join(', '),
  });
  const [saving, setSaving] = useState(false);
  const dirty =
    form.productName !== content.productName ||
    form.price !== content.price ||
    form.category !== content.category ||
    form.tags !== content.tags.join(', ');

  async function save() {
    setSaving(true);
    try {
      const tags = [...new Set(form.tags.split(',').map((t) => t.trim()).filter(Boolean))];
      const { content: next } = await api<{ content: PostContent }>(`/api/posts/${content.postId}/content`, {
        method: 'PATCH',
        body: JSON.stringify({ productName: form.productName, price: form.price, category: form.category, tags }),
      });
      setForm({ productName: next.productName, price: next.price, category: next.category, tags: next.tags.join(', ') });
      onSaved(next);
      toast('Đã lưu thông tin sản phẩm');
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  }

  const field = (key: keyof typeof form, label: string, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className="block">
      <Label>{label}</Label>
      <input
        value={form[key]}
        onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
        className="mt-1 h-9 w-full rounded-lg border border-line px-3 text-sm outline-none focus:border-brand-500"
        {...extra}
      />
    </label>
  );

  return (
    <Card>
      <CardHeader
        title="Thông tin sản phẩm"
        icon={<Package className="size-4 text-brand-600" />}
        actions={
          <Button size="sm" variant="primary" onClick={save} loading={saving} disabled={!dirty}>
            <Save className="size-3.5" /> Lưu
          </Button>
        }
      />
      <div className="space-y-3 px-5 py-4">
        {field('productName', 'Tên sản phẩm', { maxLength: 200 })}
        <div className="grid grid-cols-2 gap-3">
          {field('price', 'Giá', { maxLength: 80, placeholder: 'Ví dụ: 280k' })}
          {field('category', 'Danh mục', { maxLength: 80, list: 'categories' })}
        </div>
        <datalist id="categories">
          {categories.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
        {field('tags', 'Nhãn (cách nhau bằng dấu phẩy)')}
      </div>
    </Card>
  );
}

function PublishStatus({ content }: { content: PostContent }) {
  if (content.publishStatus === 'PROCESSING') {
    return (
      <div className="flex items-center gap-2 rounded-xl bg-amber-50 px-3.5 py-3 text-sm text-amber-900">
        <Loader2 className="size-4 animate-spin" /> Threads đang xử lý ảnh/video… (có thể mất vài phút với video)
      </div>
    );
  }
  if (content.publishStatus === 'PUBLISHED') {
    return (
      <div className="flex items-center gap-2 rounded-xl bg-emerald-50 px-3.5 py-3 text-sm text-emerald-800">
        <CheckCircle2 className="size-4 shrink-0" />
        <span>Đã đăng {formatDateTime(content.publishedAt)}</span>
        {content.threadsPermalink && (
          <a href={content.threadsPermalink} target="_blank" rel="noreferrer" className="ml-auto inline-flex items-center gap-1 font-medium hover:underline">
            Xem bài <ExternalLink className="size-3.5" />
          </a>
        )}
      </div>
    );
  }
  if (content.publishStatus === 'ERROR') {
    return (
      <div className="flex items-start gap-2 rounded-xl bg-red-50 px-3.5 py-3 text-sm text-red-800">
        <AlertCircle className="mt-0.5 size-4 shrink-0" /> <span className="break-words">{content.publishError}</span>
      </div>
    );
  }
  return null;
}

function Label({ children }: { children: React.ReactNode }) {
  return <div className="text-xs font-medium uppercase tracking-wide text-ink-faint">{children}</div>;
}

function Info({ icon, label, children }: { icon: React.ReactNode; label: string; children: React.ReactNode }) {
  if (!children) return null;
  return (
    <div className="flex gap-3">
      <span className="mt-0.5 text-ink-faint">{icon}</span>
      <div className="min-w-0 flex-1">
        <Label>{label}</Label>
        <div className="mt-0.5 leading-relaxed">{children}</div>
      </div>
    </div>
  );
}
