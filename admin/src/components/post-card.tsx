'use client';

import { Check, CheckCircle2, Clock, Film, ImageOff, Layers, RotateCcw, Sparkles, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { mediaUrl, timeAgo } from '@/lib/format';
import { pageLabel, type Post } from '@/lib/types';
import { Chip, CopyButton, scoreTone } from './ui';

export function PostCard({
  post,
  selecting = false,
  selected = false,
  onToggle,
  onDelete,
  onRestore,
}: {
  post: Post;
  /** While selecting, clicking the card ticks it instead of opening it. */
  selecting?: boolean;
  selected?: boolean;
  onToggle?: () => void;
  onDelete?: () => void;
  /** Set for cards in the trash, which cannot be opened. */
  onRestore?: () => void;
}) {
  const c = post.content;
  const cover = post.media.find((m) => m.driveId);
  const hasVideo = post.media.some((m) => m.kind === 'video');
  const title = c?.productName || firstLine(post.caption) || 'Bài không có chữ';
  const copyTarget = c?.caption || post.caption;

  return (
    <Link
      href={`/posts/${post.postId}`}
      {...(selecting ? { role: 'checkbox', 'aria-checked': selected, 'aria-label': title } : {})}
      onClick={(e) => {
        if (!selecting && !onRestore) return;
        e.preventDefault();
        if (selecting) onToggle?.();
      }}
      className={`group flex flex-col overflow-hidden rounded-2xl border bg-surface shadow-card transition-all hover:-translate-y-0.5 hover:shadow-lift ${
        selected ? 'border-brand-600 ring-2 ring-brand-500' : 'border-line'
      }`}
    >
      <div className="relative aspect-[4/5] overflow-hidden bg-canvas">
        {cover?.driveId ? (
          <img
            src={mediaUrl(cover.driveId, { thumb: 640 })}
            alt={title}
            loading="lazy"
            className="size-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
          />
        ) : (
          <div className="grid size-full place-items-center text-ink-faint">
            <ImageOff className="size-8" />
          </div>
        )}
        <div className="absolute inset-x-0 top-0 flex items-start justify-between p-2.5">
          <div className="flex gap-1.5">
            {selecting && (
              <span
                className={`grid size-6 place-items-center rounded-md border-2 shadow ${
                  selected ? 'border-brand-600 bg-brand-600 text-white' : 'border-white bg-white/80 text-transparent'
                }`}
              >
                <Check className="size-4" />
              </span>
            )}
            {post.media.length > 1 && (
              <Chip tone="dark">
                <Layers className="size-3" /> {post.media.length}
              </Chip>
            )}
            {hasVideo && (
              <Chip tone="dark">
                <Film className="size-3" /> <span className="max-sm:sr-only">Video</span>
              </Chip>
            )}
          </div>
          {c?.score != null && (
            <Chip tone={scoreTone(c.score)} className="shadow-sm">
              <Sparkles className="size-3 max-sm:hidden" /> {c.score}/10
            </Chip>
          )}
        </div>
        {c?.publishStatus === 'PUBLISHED' && (
          <div className="absolute inset-x-0 bottom-0 flex items-center gap-1.5 bg-emerald-600/90 px-3 py-1.5 text-xs font-medium text-white">
            <CheckCircle2 className="size-3.5" /> Đã đăng
          </div>
        )}
        {c?.publishStatus === 'PROCESSING' && (
          <div className="absolute inset-x-0 bottom-0 flex items-center gap-1.5 bg-amber-500/90 px-3 py-1.5 text-xs font-medium text-white">
            <Clock className="size-3.5" /> Đang đăng…
          </div>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-1.5 p-2.5 sm:gap-2.5 sm:p-4">
        <div className="hidden flex-wrap items-center gap-1.5 sm:flex">
          {c?.category ? <Chip tone="brand">{c.category}</Chip> : <Chip>Chưa phân loại</Chip>}
          <span className="text-xs text-ink-faint">
            {pageLabel(post.pageUsername)} · {timeAgo(post.postedAt)}
          </span>
        </div>
        <h3 className="line-clamp-2 text-sm font-semibold leading-snug sm:line-clamp-1 sm:text-[15px]">{title}</h3>
        <p className="line-clamp-3 hidden whitespace-pre-line sm:[display:-webkit-box] text-sm leading-relaxed text-ink-soft">{c?.caption || post.caption}</p>
        {c?.tags && c.tags.length > 0 && (
          <div className="hidden flex-wrap gap-1 sm:flex">
            {c.tags.slice(0, 4).map((t) => (
              <span key={t} className="text-xs text-ink-faint">
                #{t.replace(/\s+/g, '')}
              </span>
            ))}
          </div>
        )}
        <div className="mt-auto flex items-center justify-between gap-2 pt-1">
          {c?.price ? <span className="text-sm font-semibold text-brand-700">{c.price}</span> : <span />}
          {onRestore ? (
            <button
              type="button"
              disabled={selecting}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onRestore();
              }}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line px-3 text-[13px] font-medium hover:bg-canvas disabled:opacity-50"
            >
              <RotateCcw className="size-4" /> Khôi phục
            </button>
          ) : (
            <span className="flex items-center gap-1.5">
              <CopyButton text={copyTarget} label={c?.caption ? 'Copy caption AI' : 'Copy caption'} className="max-sm:hidden" />
              {onDelete && !selecting && (
                <button
                  type="button"
                  title="Xóa sản phẩm"
                  aria-label={`Xóa ${title}`}
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onDelete();
                  }}
                  className="grid size-9 shrink-0 place-items-center rounded-lg text-ink-faint sm:border sm:border-line md:size-8 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                >
                  <Trash2 className="size-4" />
                </button>
              )}
            </span>
          )}
        </div>
      </div>
    </Link>
  );
}

function firstLine(text: string): string {
  return text.split('\n').map((l) => l.trim()).find(Boolean)?.slice(0, 80) ?? '';
}
