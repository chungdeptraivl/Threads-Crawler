'use client';

import { AlertCircle, Camera, CheckCircle2, ExternalLink, Loader2 } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api, formatDateTime } from '@/lib/format';
import type { InstagramConnection, PostContent } from '@/lib/types';
import { useToast } from './toast';
import { Button } from './ui';

export interface IgOptions {
  feed: boolean;
  story: boolean;
}

interface Props {
  postId: string;
  connection: InstagramConnection;
  content: PostContent;
  setContent: (c: PostContent) => void;
  options: IgOptions;
  setOptions: (o: IgOptions) => void;
  caption: string;
  selected: string[];
  /** A video is among the selected media: the feed post becomes a Reel. */
  hasVideo: boolean;
}

const STORY_LABEL: Record<string, string> = {
  PUBLISHED: 'story đã lên',
  PARTIAL: 'story lên được một phần',
  ERROR: 'story lỗi',
  PROCESSING: 'story đang xử lý',
};

/** Instagram cross-post options and status, shown inside the publish card. */
export function InstagramPanel({ postId, connection, content, setContent, options, setOptions, caption, selected, hasVideo }: Props) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (content.igStatus !== 'PROCESSING') return;
    const timer = setInterval(async () => {
      try {
        const { content: next } = await api<{ content: PostContent }>(`/api/posts/${postId}/instagram`);
        setContent(next);
        if (next.igStatus === 'PUBLISHED') toast('Đã đăng lên Instagram!');
        if (next.igStatus === 'ERROR') toast(next.igError || 'Đăng Instagram thất bại', 'error');
      } catch {
        // transient – keep polling
      }
    }, 8000);
    return () => clearInterval(timer);
  }, [content.igStatus, postId, setContent, toast]);

  if (!connection.connected) {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-dashed border-line px-3.5 py-2.5 text-sm text-ink-soft">
        <Camera className="size-4" /> Muốn đăng kèm Instagram (bài + story)?
        <Link href="/settings" className="ml-auto font-medium text-brand-700 hover:underline">
          Kết nối Instagram
        </Link>
      </div>
    );
  }

  async function postNow() {
    const again = content.igStatus === 'PUBLISHED';
    const parts = [options.feed && (hasVideo ? 'Reel' : 'bài đăng'), options.story && 'story'].filter(Boolean).join(' + ');
    if (!window.confirm(`${again ? 'Bài này ĐÃ lên Instagram. Đăng thêm lần nữa' : 'Đăng'} ${parts} lên Instagram @${connection.username}?`)) return;
    setBusy(true);
    try {
      const { content: next } = await api<{ content: PostContent }>(`/api/posts/${postId}/instagram`, {
        method: 'POST',
        body: JSON.stringify({ caption, driveIds: selected, ...options, force: again }),
      });
      setContent(next);
      toast('Instagram đang xử lý…');
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  }

  const box = 'size-4 rounded border-line accent-[#c05a33]';
  return (
    <div className="space-y-2.5 rounded-xl bg-gradient-to-br from-[#fdf2f8] to-[#fff7ed] px-3.5 py-3 ring-1 ring-[#f5d0e4]">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <span className="inline-flex items-center gap-1.5 font-medium">
          <Camera className="size-4 text-[#d6249f]" /> Đăng kèm Instagram @{connection.username}
        </span>
        <label className="inline-flex cursor-pointer items-center gap-1.5">
          <input type="checkbox" className={box} checked={options.feed} onChange={(e) => setOptions({ ...options, feed: e.target.checked })} />
          {hasVideo ? 'Reel (video)' : 'Bài đăng'}
        </label>
        <label className="inline-flex cursor-pointer items-center gap-1.5">
          <input type="checkbox" className={box} checked={options.story} onChange={(e) => setOptions({ ...options, story: e.target.checked })} />
          Story
        </label>
        <Button
          size="sm"
          variant="secondary"
          className="ml-auto"
          onClick={postNow}
          loading={busy}
          disabled={content.igStatus === 'PROCESSING' || selected.length === 0 || (!options.feed && !options.story)}
        >
          Chỉ đăng Instagram
        </Button>
      </div>

      {content.igStatus === 'PROCESSING' && (
        <p className="flex items-center gap-2 text-sm text-amber-900">
          <Loader2 className="size-4 animate-spin" /> Instagram đang xử lý ảnh/video…
        </p>
      )}
      {content.igStatus === 'PUBLISHED' && (
        <p className="flex flex-wrap items-center gap-2 text-sm text-emerald-800">
          <CheckCircle2 className="size-4 shrink-0" />
          {content.igPermalink ? 'Đã đăng Instagram' : 'Đã đăng story Instagram'} {formatDateTime(content.igPublishedAt)}
          {content.igPermalink && content.igStory && ` · ${STORY_LABEL[content.igStory] ?? ''}`}
          {content.igPermalink && (
            <a href={content.igPermalink} target="_blank" rel="noreferrer" className="ml-auto inline-flex items-center gap-1 font-medium hover:underline">
              Xem bài <ExternalLink className="size-3.5" />
            </a>
          )}
        </p>
      )}
      {content.igError && content.igStatus !== 'PROCESSING' && (
        <p className="flex gap-2 text-sm text-red-700">
          <AlertCircle className="mt-0.5 size-4 shrink-0" /> <span className="break-words">{content.igError}</span>
        </p>
      )}
      <p className="text-xs text-ink-faint">
        {hasVideo
          ? 'Có video nên Instagram sẽ đăng video đầu tiên thành Reel, không kèm ảnh; story lấy 3 ảnh đầu.'
          : 'Ảnh được tự chỉnh sang khung 4:5 (bài) và 9:16 (story); tối đa 10 ảnh/bài, story lấy 3 ảnh đầu.'}{' '}
        Caption thêm hashtag từ tag sản phẩm.
      </p>
    </div>
  );
}
