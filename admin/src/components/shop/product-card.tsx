import Link from 'next/link';
import { Images, Play } from 'lucide-react';
import type { ShopProduct } from '@/lib/server/shop';

export function ProductCard({ product, priority = false, badge }: { product: ShopProduct; priority?: boolean; badge?: string }) {
  const cover = product.media[0];
  const videos = product.media.filter((m) => m.kind === 'video').length;
  return (
    <Link href={`/shop/p/${product.id}`} className="group block">
      <div className="relative aspect-[3/4] overflow-hidden rounded-2xl bg-line/60">
        {cover && (
          <img
            src={cover.thumb}
            alt={product.name}
            loading={priority ? 'eager' : 'lazy'}
            className="size-full object-cover transition duration-500 group-hover:scale-[1.03]"
          />
        )}
        <div className="absolute right-2.5 top-2.5 flex gap-1.5">
          {videos > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-black/55 px-2 py-1 text-[11px] font-medium text-white backdrop-blur">
              <Play className="size-3 fill-current" /> Video
            </span>
          )}
          {product.media.length > 1 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-black/55 px-2 py-1 text-[11px] font-medium text-white backdrop-blur">
              <Images className="size-3" /> {product.media.length}
            </span>
          )}
        </div>
        {badge && (
          <span className="absolute bottom-2.5 left-2.5 rounded-full bg-brand-600 px-2.5 py-1 text-[11px] font-semibold text-white shadow-card">{badge}</span>
        )}
      </div>
      <div className="mt-3 space-y-1 px-0.5">
        <p className="text-xs font-medium uppercase tracking-wide text-ink-faint">{product.category}</p>
        <h3 className="line-clamp-2 text-[15px] font-medium leading-snug text-ink group-hover:text-brand-700">{product.name}</h3>
        <p className="text-[15px] font-semibold text-brand-700">{product.price || 'Liên hệ'}</p>
      </div>
    </Link>
  );
}
