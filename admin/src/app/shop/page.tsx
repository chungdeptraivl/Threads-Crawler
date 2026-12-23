import Link from 'next/link';
import { Search } from 'lucide-react';
import { HolidayHero } from '@/components/shop/holiday-decor';
import { ProductCard } from '@/components/shop/product-card';
import { activeHolidays, forHoliday, HOLIDAYS } from '@/lib/holidays';
import { getShop, shopNow, type ShopProduct } from '@/lib/server/shop';

/** Products shown in the holiday section before the full list. */
const FEATURED = 8;

function fold(s: string): string {
  return s.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
}

export default async function ShopPage({ searchParams }: PageProps<'/shop'>) {
  const sp = await searchParams;
  const category = typeof sp.c === 'string' ? sp.c : '';
  const q = typeof sp.q === 'string' ? sp.q.trim() : '';
  const { settings, products } = await getShop();
  const { today, now } = shopNow();

  // Holiday collections: one chip per holiday in season, plus whichever one a shared link points to.
  const active = activeHolidays(today);
  const current = active[0];
  const chosen = typeof sp.le === 'string' ? HOLIDAYS.find((h) => h.id === sp.le) : undefined;
  const collections = [...new Set([...active.map((o) => o.holiday), ...(chosen ? [chosen] : [])])]
    .map((holiday) => ({ holiday, items: forHoliday(products, holiday) }))
    .filter((c) => c.items.length > 0 || c.holiday === chosen);
  const festive = new Set(collections.find((c) => c.holiday === current?.holiday)?.items.map((p) => p.id));

  const counts = new Map<string, number>();
  for (const p of products) counts.set(p.category, (counts.get(p.category) ?? 0) + 1);
  const categories = [...counts.entries()].sort((a, b) => b[1] - a[1]);

  const needle = fold(q);
  const inChosen = chosen && new Set(collections.find((c) => c.holiday === chosen)?.items.map((p) => p.id));
  const matching = products.filter(
    (p) =>
      (!inChosen || inChosen.has(p.id)) &&
      (!category || p.category === category) &&
      (!needle || fold(`${p.name} ${p.category} ${p.tags.join(' ')} ${p.description}`).includes(needle)),
  );
  // Whatever is being browsed, products for the current holiday come first (best match first).
  const matched = new Map(matching.map((p) => [p.id, p]));
  const shown = [...[...festive].flatMap((id) => matched.get(id) ?? []), ...matching.filter((p) => !festive.has(p.id))];
  const browsing = Boolean(category || needle || chosen);
  const featured = current && !browsing ? shown.filter((p) => festive.has(p.id)).slice(0, FEATURED) : [];
  const rest = shown.slice(featured.length);

  const badge = current && `${current.holiday.emoji} ${current.holiday.label}`;
  const grid = (items: ShopProduct[], eager = 0) => (
    <div className="grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 lg:grid-cols-4">
      {items.map((p, i) => (
        <ProductCard key={p.id} product={p} priority={i < eager} badge={festive.has(p.id) ? badge : undefined} />
      ))}
    </div>
  );

  const href = (c: string, le = '') => {
    const params = new URLSearchParams();
    if (c) params.set('c', c);
    if (le) params.set('le', le);
    if (q) params.set('q', q);
    const s = params.toString();
    return s ? `/shop?${s}` : '/shop';
  };

  const search = (
    <form action="/shop" className="mx-auto mt-6 flex max-w-md items-center gap-2 rounded-full border border-line bg-surface px-4 py-2.5 shadow-card focus-within:border-ink/30">
      <Search className="size-4 shrink-0 text-ink-faint" />
      {category && <input type="hidden" name="c" value={category} />}
      {chosen && <input type="hidden" name="le" value={chosen.id} />}
      <input
        name="q"
        defaultValue={q}
        placeholder="Tìm áo khoác, chân váy, set đồ…"
        className="min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-ink-faint"
      />
    </form>
  );

  return (
    <>
      {current ? (
        <HolidayHero occurrence={current} shopName={settings.name} tagline={settings.tagline} now={now} compact={browsing}>
          {search}
        </HolidayHero>
      ) : (
        <section className="py-6 text-center sm:py-14">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-4xl">{settings.name}</h1>
          <p className="mx-auto mt-3 max-w-xl text-ink-soft">{settings.tagline}</p>
          {search}
        </section>
      )}

      <nav className="scrollbar-thin -mx-4 mb-6 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:justify-center sm:px-0">
        {collections.map(({ holiday, items }) => {
          const on = holiday === chosen;
          return (
            <Link
              key={holiday.id}
              href={href('', holiday.id)}
              className={`shrink-0 rounded-full border px-4 py-2 text-sm font-semibold transition ${
                on ? 'border-brand-600 bg-brand-600 text-white' : 'border-brand-200 bg-brand-50 text-brand-700 hover:border-brand-600'
              }`}
            >
              <span aria-hidden>{holiday.emoji}</span> {holiday.label} <span className={on ? 'text-white/80' : 'opacity-70'}>{items.length}</span>
            </Link>
          );
        })}
        {[['', products.length] as const, ...categories].map(([c, n]) => {
          const active = c === category && !(chosen && !c);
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
        <>
          {current && featured.length > 0 && (
            <section className="mb-12">
              <div className="mb-4 flex items-end justify-between gap-3">
                <h2 className="text-xl font-semibold tracking-tight sm:text-2xl">
                  <span aria-hidden>{current.holiday.emoji}</span> Gợi ý cho {current.holiday.label}
                </h2>
                {festive.size > featured.length && (
                  <Link href={href('', current.holiday.id)} className="shrink-0 py-1 text-sm font-semibold text-brand-700 hover:underline">
                    Xem cả {festive.size} mẫu
                  </Link>
                )}
              </div>
              {grid(featured, 4)}
            </section>
          )}
          {featured.length > 0 && rest.length > 0 && <h2 className="mb-4 text-xl font-semibold tracking-tight sm:text-2xl">Tất cả sản phẩm</h2>}
          {grid(rest, featured.length > 0 ? 0 : 4)}
        </>
      )}
    </>
  );
}
