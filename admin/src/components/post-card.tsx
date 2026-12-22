'use client';

import { CheckCircle2, Clock, Film, ImageOff, Layers, Sparkles } from 'lucide-react';
import Link from 'next/link';
import { mediaUrl, timeAgo } from '@/lib/format';
import type { Post } from '@/lib/types';
import { Chip, CopyButton, scoreTone } from './ui';

export function PostCard({ post }: { post: Post }) {
  const c = post.content;
  const cover = post.media.find((m) => m.driveId);
  const hasVideo = post.media.some((m) => m.kind === 'video');
  const title = c?.productName || firstLine(post.caption) || 'Bài không có chữ';
  const copyTarget = c?.caption || post.caption;

  return (
    <Link
      href={`/posts/${post.postId}`}
      className="group flex flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-card transition-all hover:-translate-y-0.5 hover:shadow-lift"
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
            {post.media.length > 1 && (
              <Chip tone="dark">
                <Layers className="size-3" /> {post.media.length}
              </Chip>
            )}
            {hasVideo && (
              <Chip tone="dark">
                <Film className="size-3" /> Video
              </Chip>
            )}
          </div>
          {c?.score != null && (
            <Chip tone={scoreTone(c.score)} className="shadow-sm">
              <Sparkles className="size-3" /> {c.score}/10
            </Chip>
          )}
        </div>
        {c?.publishStatus === 'PUBLISHED' && (
          <div className="absolute inset-x-0 bottom-0 flex items-center gap-1.5 bg-emerald-600/90 px-3 py-1.5 text-xs font-medium text-white">
            <CheckCircle2 className="size-3.5" /> Đã đăng lên Threads
          </div>
        )}
        {c?.publishStatus === 'PROCESSING' && (
          <div className="absolute inset-x-0 bottom-0 flex items-center gap-1.5 bg-amber-500/90 px-3 py-1.5 text-xs font-medium text-white">
            <Clock className="size-3.5" /> Đang đăng…
          </div>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-2.5 p-4">
        <div className="flex flex-wrap items-center gap-1.5">
          {c?.category ? <Chip tone="brand">{c.category}</Chip> : <Chip>Chưa phân loại</Chip>}
          <span className="text-xs text-ink-faint">
            @{post.pageUsername} · {timeAgo(post.postedAt)}
          </span>
        </div>
        <h3 className="line-clamp-1 text-[15px] font-semibold">{title}</h3>
        <p className="line-clamp-3 whitespace-pre-line text-sm leading-relaxed text-ink-soft">{c?.caption || post.caption}</p>
        {c?.tags && c.tags.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {c.tags.slice(0, 4).map((t) => (
              <span key={t} className="text-xs text-ink-faint">
                #{t.replace(/\s+/g, '')}
              </span>
            ))}
          </div>
        )}
        <div className="mt-auto flex items-center justify-between gap-2 pt-1">
          {c?.price ? <span className="text-sm font-semibold text-brand-700">{c.price}</span> : <span />}
          <CopyButton text={copyTarget} label={c?.caption ? 'Copy caption AI' : 'Copy caption'} />
        </div>
      </div>
    </Link>
  );
}

function firstLine(text: string): string {
  return text.split('\n').map((l) => l.trim()).find(Boolean)?.slice(0, 80) ?? '';
}
