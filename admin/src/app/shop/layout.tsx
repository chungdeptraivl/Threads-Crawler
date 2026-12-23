import type { Metadata } from 'next';
import Link from 'next/link';
import { MessageCircle } from 'lucide-react';
import { FairyLights, themeVars } from '@/components/shop/holiday-decor';
import { activeHolidays } from '@/lib/holidays';
import { getShop, shopNow } from '@/lib/server/shop';

function siteUrl(): URL {
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  return new URL(host ? `https://${host}` : 'http://localhost:3000');
}

export async function generateMetadata(): Promise<Metadata> {
  const { settings } = await getShop();
  return {
    metadataBase: siteUrl(),
    title: { default: settings.name, template: `%s · ${settings.name}` },
    description: settings.tagline,
    robots: { index: true, follow: true },
  };
}

export default async function ShopLayout({ children }: LayoutProps<'/shop'>) {
  const { settings } = await getShop();
  const holiday = activeHolidays(shopNow().today)[0]?.holiday;
  const profile = settings.contact ? `https://www.threads.com/@${settings.contact}` : '';
  return (
    <div className="min-h-screen bg-canvas" style={holiday && themeVars(holiday)}>
      <header className="sticky top-0 z-40 border-b border-line bg-canvas/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <Link href="/shop" className="flex min-w-0 items-center gap-2.5">
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-ink text-sm font-bold text-white">
              {holiday ? holiday.emoji : settings.name.replace(/^@/, '').slice(0, 1).toUpperCase()}
            </span>
            <span className="truncate text-[17px] font-semibold tracking-tight">{settings.name}</span>
          </Link>
          {profile && (
            <a
              href={profile}
              target="_blank"
              rel="noreferrer"
              className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-line bg-surface px-3.5 py-2 text-sm font-medium hover:border-ink/30"
            >
              <MessageCircle className="size-4" /> <span className="hidden sm:inline">Nhắn tin cho shop</span>
              <span className="sm:hidden">Nhắn shop</span>
            </a>
          )}
        </div>
        {holiday && <FairyLights holiday={holiday} />}
      </header>
      <main className="mx-auto max-w-6xl px-4 pb-20 sm:px-6">{children}</main>
      <footer className="border-t border-line py-8 text-center text-sm text-ink-faint">
        {settings.name}
        {profile && (
          <>
            {' · '}
            <a href={profile} target="_blank" rel="noreferrer" className="hover:text-ink">
              Threads @{settings.contact}
            </a>
          </>
        )}
      </footer>
    </div>
  );
}
