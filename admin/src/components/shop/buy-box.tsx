'use client';

import { Check, Copy, MessageCircle, MessagesSquare } from 'lucide-react';
import { useState } from 'react';
import { copyText } from '@/lib/format';

interface Props {
  name: string;
  price: string;
  contact: string;
  permalink: string;
}

export function BuyBox({ name, price, contact, permalink }: Props) {
  const [copied, setCopied] = useState(false);
  const profile = contact ? `https://www.threads.com/@${contact}` : '';

  function message(): string {
    const url = typeof window === 'undefined' ? '' : window.location.href.split('?')[0];
    return `Chào shop, mình muốn đặt mua: ${name}${price ? ` (${price})` : ''}.\nSize/màu: \nLink: ${url}`;
  }

  async function buy() {
    // Copy first (needs the click's user activation), then open Threads in a new tab.
    const ok = await copyText(message());
    setCopied(ok);
    window.open(permalink || profile, '_blank', 'noopener');
  }

  if (!profile && !permalink) return null;
  return (
    <div className="space-y-3">
      {/* On phones the buy button stays pinned to the bottom of the screen. */}
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-canvas/95 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur md:hidden">
        <button
          type="button"
          onClick={buy}
          className="flex w-full items-center justify-center gap-2 rounded-full bg-cta px-5 py-3.5 text-[15px] font-semibold text-white active:scale-[0.99]"
        >
          <MessageCircle className="size-5" /> Mua hàng{price ? ` · ${price}` : ''}
        </button>
      </div>
      <button
        type="button"
        onClick={buy}
        className="hidden w-full items-center justify-center gap-2 rounded-full bg-cta px-6 py-4 md:flex text-base font-semibold text-white shadow-lift transition hover:bg-cta/90 active:scale-[0.99]"
      >
        <MessageCircle className="size-5" /> Mua hàng – nhắn shop qua Threads
      </button>
      {permalink && profile && (
        <a
          href={profile}
          target="_blank"
          rel="noreferrer"
          className="flex w-full items-center justify-center gap-2 rounded-full border border-line bg-surface px-6 py-3 text-sm font-medium text-ink hover:border-ink/30"
        >
          <MessagesSquare className="size-4" /> Mở trang Threads @{contact}
        </a>
      )}
      <div className="rounded-xl bg-surface p-4 text-sm leading-relaxed text-ink-soft ring-1 ring-line">
        {copied ? (
          <p className="flex gap-2 text-ink">
            <Check className="mt-0.5 size-4 shrink-0 text-emerald-600" />
            <span>
              Đã copy tin nhắn đặt hàng. Trên Threads, {permalink ? 'trả lời bài đăng của shop' : 'bấm Nhắn tin'} rồi <b>dán</b> (giữ ngón tay → Dán) và
              ghi size/màu bạn muốn.
            </span>
          </p>
        ) : (
          <p className="flex gap-2">
            <Copy className="mt-0.5 size-4 shrink-0" />
            <span>
              Bấm Mua hàng: tin nhắn đặt hàng được copy sẵn và Threads của shop sẽ mở ra. Bạn chỉ cần{' '}
              {permalink ? 'trả lời bài đăng' : 'bấm Nhắn tin'} và dán vào.
            </span>
          </p>
        )}
      </div>
    </div>
  );
}
