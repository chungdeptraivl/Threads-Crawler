'use client';

import { Eye, EyeOff, Store } from 'lucide-react';
import { useState } from 'react';
import { api } from '@/lib/format';
import { useToast } from './toast';

/** Shows / hides one post on the public shop page. */
export function ShopToggle({ postId, hidden: initial, listed }: { postId: string; hidden: boolean; listed: boolean }) {
  const toast = useToast();
  const [hidden, setHidden] = useState(initial);
  const [busy, setBusy] = useState(false);

  async function toggle() {
    setBusy(true);
    try {
      await api('/api/shop', { method: 'PATCH', body: JSON.stringify(hidden ? { show: postId } : { hide: postId }) });
      setHidden(!hidden);
      toast(hidden ? 'Đã hiện lại trên trang shop' : 'Đã ẩn khỏi trang shop');
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-line bg-surface py-0.5 pl-2.5 pr-0.5 text-xs">
      <Store className="size-3.5" />
      {hidden ? (
        <span className="text-ink-faint">Đang ẩn khỏi shop</span>
      ) : listed ? (
        <a href={`/shop/p/${postId}`} target="_blank" rel="noreferrer" className="text-brand-700 hover:underline">
          Đang hiện trên shop
        </a>
      ) : (
        <span className="text-ink-faint" title="Bài cần được AI phân tích và có ảnh trên Drive mới hiện trên shop">
          Chưa lên shop (cần AI phân tích)
        </span>
      )}
      <button
        type="button"
        onClick={toggle}
        disabled={busy}
        className="ml-1 inline-flex items-center gap-1 rounded-full bg-canvas px-3 py-2 font-medium md:px-2 md:py-1 text-ink hover:bg-line disabled:opacity-50"
      >
        {hidden ? <Eye className="size-3.5" /> : <EyeOff className="size-3.5" />} {hidden ? 'Hiện' : 'Ẩn'}
      </button>
    </span>
  );
}
