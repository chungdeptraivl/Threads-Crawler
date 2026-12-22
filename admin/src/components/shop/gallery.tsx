'use client';

import { ChevronLeft, ChevronRight, Play } from 'lucide-react';
import { useState } from 'react';
import type { ShopMedia } from '@/lib/server/shop';

export function Gallery({ media, alt }: { media: ShopMedia[]; alt: string }) {
  const [index, setIndex] = useState(0);
  const current = media[index];
  const go = (d: number) => setIndex((i) => (i + d + media.length) % media.length);
  if (!current) return null;
  return (
    <div className="space-y-3">
      <div className="relative aspect-[3/4] overflow-hidden rounded-2xl bg-line/60">
        {current.kind === 'video' ? (
          <video key={current.src} src={current.src} poster={current.thumb} controls playsInline preload="metadata" className="size-full bg-black object-contain" />
        ) : (
          <img key={current.src} src={current.thumb.replace('w=900', 'w=1400')} alt={`${alt} – ảnh ${index + 1}`} className="size-full object-cover" />
        )}
        {media.length > 1 && (
          <>
            <button
              type="button"
              onClick={() => go(-1)}
              aria-label="Ảnh trước"
              className="absolute left-3 top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-full bg-white/85 text-ink shadow-card backdrop-blur hover:bg-white"
            >
              <ChevronLeft className="size-5" />
            </button>
            <button
              type="button"
              onClick={() => go(1)}
              aria-label="Ảnh sau"
              className="absolute right-3 top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-full bg-white/85 text-ink shadow-card backdrop-blur hover:bg-white"
            >
              <ChevronRight className="size-5" />
            </button>
            <span className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-black/55 px-2.5 py-1 text-xs font-medium text-white backdrop-blur">
              {index + 1} / {media.length}
            </span>
          </>
        )}
      </div>
      {media.length > 1 && (
        <div className="scrollbar-thin flex gap-2 overflow-x-auto pb-1">
          {media.map((m, i) => (
            <button
              key={m.src}
              type="button"
              onClick={() => setIndex(i)}
              aria-label={`Xem ${m.kind === 'video' ? 'video' : 'ảnh'} ${i + 1}`}
              className={`relative aspect-[3/4] w-16 shrink-0 overflow-hidden rounded-lg border-2 transition ${
                i === index ? 'border-ink' : 'border-transparent opacity-70 hover:opacity-100'
              }`}
            >
              <img src={m.thumb.replace('w=900', 'w=240')} alt="" loading="lazy" className="size-full object-cover" />
              {m.kind === 'video' && (
                <span className="absolute inset-0 grid place-items-center bg-black/25 text-white">
                  <Play className="size-4 fill-current" />
                </span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
