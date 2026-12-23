'use client';

import { BarChart3, CalendarClock, LayoutGrid, LogOut, PlugZap, Sparkle, Store, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';

const NAV: { href: string; label: string; short?: string; icon: LucideIcon }[] = [
  { href: '/', label: 'Bài viết', icon: LayoutGrid },
  { href: '/schedule', label: 'Lịch đăng', icon: CalendarClock },
  { href: '/stats', label: 'Thống kê', icon: BarChart3 },
  { href: '/highlights', label: 'Tin nổi bật', short: 'Nổi bật', icon: Sparkle },
  { href: '/settings', label: 'Kết nối', icon: PlugZap },
  { href: '/shop', label: 'Trang shop', icon: Store },
];

export function AppHeader({ threadsUser }: { threadsUser: string }) {
  const pathname = usePathname();
  const router = useRouter();
  const isActive = (href: string) => (href === '/' ? pathname === '/' || pathname.startsWith('/posts') : pathname.startsWith(href));
  // Product pages pin their own action button to the bottom of the phone screen instead of the tabs.
  const showTabs = !pathname.startsWith('/posts/');
  return (
    <>
    <header className="sticky top-0 z-40 border-b border-line bg-canvas/85 backdrop-blur-md">
      <div className="mx-auto flex h-13 max-w-7xl items-center gap-6 px-4 sm:px-6 md:h-16">
        <Link href="/" className="flex items-center gap-2.5">
          <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-ink text-base font-bold text-white md:size-9 md:text-lg">@</span>
          <span className="whitespace-nowrap leading-tight">
            <span className="block text-[15px] font-semibold">Threads Studio</span>
            <span className="hidden text-xs text-ink-faint lg:block">Quản trị bài đăng</span>
          </span>
        </Link>
        <nav className="hidden items-center gap-1 md:flex">
          {NAV.map(({ href, label, icon: Icon }) => {
            const active = isActive(href);
            return (
              <Link
                key={href}
                href={href}
                className={`flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                  active ? 'bg-surface text-ink shadow-card' : 'text-ink-soft hover:text-ink'
                }`}
              >
                <Icon className="size-4" />
                <span className="max-lg:sr-only">{label}</span>
              </Link>
            );
          })}
        </nav>
        <div className="ml-auto flex items-center gap-1 md:gap-3">
          <Link href="/shop" className="flex h-10 items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium text-ink-soft md:hidden">
            <Store className="size-4" /> Shop
          </Link>
          {threadsUser && (
            <span className="hidden items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1 text-xs text-ink-soft xl:flex">
              <span className="size-1.5 rounded-full bg-emerald-500" />
              Đăng bài bằng @{threadsUser}
            </span>
          )}
          <button
            type="button"
            title="Đăng xuất"
            aria-label="Đăng xuất"
            onClick={async () => {
              await fetch('/api/auth/logout', { method: 'POST' });
              router.replace('/login');
            }}
            className="grid size-10 place-items-center rounded-lg text-ink-soft hover:bg-black/5 hover:text-ink"
          >
            <LogOut className="size-4" />
          </button>
        </div>
      </div>
    </header>
      {showTabs && (
        <nav
          aria-label="Menu chính"
          className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-line bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden"
        >
          {NAV.filter((n) => n.href !== '/shop').map(({ href, label, short, icon: Icon }) => {
            const active = isActive(href);
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? 'page' : undefined}
                className={`flex h-15 flex-col items-center justify-center gap-1 text-[11px] font-medium ${active ? 'text-brand-600' : 'text-ink-soft'}`}
              >
                <Icon className="size-5" />
                {short ?? label}
              </Link>
            );
          })}
        </nav>
      )}
    </>
  );
}
