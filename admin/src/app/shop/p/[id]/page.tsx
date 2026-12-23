import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, Check } from 'lucide-react';
import { BuyBox } from '@/components/shop/buy-box';
import { Gallery } from '@/components/shop/gallery';
import { ProductCard } from '@/components/shop/product-card';
import { activeHolidays, forHoliday } from '@/lib/holidays';
import { getShop, shopNow } from '@/lib/server/shop';

async function find(id: string) {
  const shop = await getShop();
  return { ...shop, product: shop.products.find((p) => p.id === id) ?? null };
}

export async function generateMetadata({ params }: PageProps<'/shop/p/[id]'>): Promise<Metadata> {
  const { product } = await find((await params).id);
  if (!product) return { title: 'Không tìm thấy sản phẩm' };
  const image = product.media.find((m) => m.kind === 'image');
  const description = [product.price, product.description.split('\n')[0]].filter(Boolean).join(' · ').slice(0, 160);
  return {
    title: product.name,
    description,
    openGraph: { title: product.name, description, images: image ? [{ url: image.thumb.replace('w=900', 'w=1200') }] : [] },
  };
}

export default async function ProductPage({ params }: PageProps<'/shop/p/[id]'>) {
  const { product, products, settings } = await find((await params).id);
  if (!product) notFound();
  const holiday = activeHolidays(shopNow().today)[0]?.holiday;
  const festive = new Set(holiday ? forHoliday(products, holiday).map((p) => p.id) : []);
  const related = products
    .filter((p) => p.id !== product.id && p.category === product.category)
    .sort((a, b) => Number(festive.has(b.id)) - Number(festive.has(a.id)))
    .slice(0, 4);

  return (
    <div className="pb-24 pt-6 md:pb-0">
      <Link href={`/shop?c=${encodeURIComponent(product.category)}`} className="inline-flex items-center gap-1.5 text-sm text-ink-soft hover:text-ink">
        <ArrowLeft className="size-4" /> {product.category}
      </Link>

      <div className="mt-4 grid gap-8 md:grid-cols-2 lg:gap-12">
        <div className="min-w-0">
          <Gallery media={product.media} alt={product.name} />
        </div>

        <div className="min-w-0 space-y-6 md:sticky md:top-24 md:self-start">
          <div>
            {holiday && festive.has(product.id) && (
              <Link href={`/shop?le=${holiday.id}`} className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-brand-100 px-3 py-1.5 text-sm font-semibold text-brand-700">
                <span aria-hidden>{holiday.emoji}</span> Gợi ý cho {holiday.label}
              </Link>
            )}
            <p className="text-sm font-medium uppercase tracking-wide text-ink-faint">{product.category}</p>
            <h1 className="mt-1.5 text-2xl font-semibold leading-tight tracking-tight sm:text-3xl">{product.name}</h1>
            <p className="mt-3 text-2xl font-semibold text-brand-700">{product.price || 'Liên hệ để biết giá'}</p>
          </div>

          <BuyBox name={product.name} price={product.price} contact={settings.contact} permalink={product.permalink} />

          {product.sellingPoints.length > 0 && (
            <ul className="space-y-2.5">
              {product.sellingPoints.map((s) => (
                <li key={s} className="flex gap-2.5 text-[15px] leading-relaxed">
                  <Check className="mt-1 size-4 shrink-0 text-brand-600" /> {s}
                </li>
              ))}
            </ul>
          )}

          {product.description && (
            <div className="border-t border-line pt-5">
              <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-ink-faint">Mô tả</h2>
              <p className="whitespace-pre-line text-[15px] leading-relaxed text-ink-soft">{product.description}</p>
            </div>
          )}

          {product.tags.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {product.tags.map((t) => (
                <Link key={t} href={`/shop?q=${encodeURIComponent(t)}`} className="rounded-full bg-surface px-3 py-1 text-sm text-ink-soft ring-1 ring-line hover:text-ink">
                  {t}
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>

      {related.length > 0 && (
        <section className="mt-16">
          <h2 className="mb-5 text-xl font-semibold tracking-tight">Cùng danh mục {product.category}</h2>
          <div className="grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-4">
            {related.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
