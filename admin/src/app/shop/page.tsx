import Link from 'next/link';
import { Search } from 'lucide-react';
import { ProductCard } from '@/components/shop/product-card';
import { getShop } from '@/lib/server/shop';

function fold(s: string): string {
  return s.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
}

export default async function ShopPage({ searchParams }: PageProps<'/shop'>) {
  const sp = await searchParams;
  const category = typeof sp.c === 'string' ? sp.c : '';
  const q = typeof sp.q === 'string' ? sp.q.trim() : '';
  const { settings, products } = await getShop();

  const counts = new Map<string, number>();
  for (const p of products) counts.set(p.category, (counts.get(p.category) ?? 0) + 1);
  const categories = [...counts.entries()].sort((a, b) => b[1] - a[1]);

  const needle = fold(q);
  const shown = products.filter(
    (p) =>
      (!category || p.category === category) &&
      (!needle || fold(`${p.name} ${p.category} ${p.tags.join(' ')} ${p.description}`).includes(needle)),
  );

  const href = (c: string) => {
    const params = new URLSearchParams();
    if (c) params.set('c', c);
    if (q) params.set('q', q);
    const s = params.toString();
    return s ? `/shop?${s}` : '/shop';
  };

  return (
    <>
      <section className="py-10 text-center sm:py-14">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{settings.name}</h1>
        <p className="mx-auto mt-3 max-w-xl text-ink-soft">{settings.tagline}</p>
        <form action="/shop" className="mx-auto mt-6 flex max-w-md items-center gap-2 rounded-full border border-line bg-surface px-4 py-2.5 shadow-card focus-within:border-ink/30">
          <Search className="size-4 shrink-0 text-ink-faint" />
          {category && <input type="hidden" name="c" value={category} />}
          <input
            name="q"
            defaultValue={q}
            placeholder="Tìm áo khoác, chân váy, set đồ…"
            className="min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-ink-faint"
          />
        </form>
      </section>

      <nav className="scrollbar-thin -mx-4 mb-6 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:justify-center sm:px-0">
        {[['', products.length] as const, ...categories].map(([c, n]) => {
          const active = c === category;
          return (
            <Link
              key={c || 'all'}
              href={href(c)}
              className={`shrink-0 rounded-full border px-4 py-2 text-sm font-medium transition ${
                active ? 'border-ink bg-ink text-white' : 'border-line bg-surface text-ink-soft hover:border-ink/30 hover:text-ink'
              }`}
            >
              {c || 'Tất cả'} <span className={active ? 'text-white/70' : 'text-ink-faint'}>{n}</span>
            </Link>
          );
        })}
      </nav>

      {shown.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-line py-16 text-center text-ink-soft">
          Không tìm thấy sản phẩm phù hợp.{' '}
          <Link href="/shop" className="font-medium text-brand-700 hover:underline">
            Xem tất cả
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 lg:grid-cols-4">
          {shown.map((p, i) => (
            <ProductCard key={p.id} product={p} priority={i < 4} />
          ))}
        </div>
      )}
    </>
  );
}
