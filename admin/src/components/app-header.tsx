'use client';

import { BarChart3, CalendarClock, LayoutGrid, LogOut, PlugZap, Sparkle, Store } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';

const NAV = [
  { href: '/', label: 'Bài viết', icon: LayoutGrid },
  { href: '/schedule', label: 'Lịch đăng', icon: CalendarClock },
  { href: '/stats', label: 'Thống kê', icon: BarChart3 },
  { href: '/highlights', label: 'Tin nổi bật', icon: Sparkle },
  { href: '/settings', label: 'Kết nối', icon: PlugZap },
  { href: '/shop', label: 'Trang shop', icon: Store },
];

export function AppHeader({ threadsUser }: { threadsUser: string }) {
  const pathname = usePathname();
  const router = useRouter();
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-canvas/85 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-6 px-4 sm:px-6">
        <Link href="/" className="flex items-center gap-2.5">
          <span className="grid size-9 place-items-center rounded-xl bg-ink text-lg font-bold text-white">@</span>
          <span className="leading-tight">
            <span className="block text-[15px] font-semibold">Threads Studio</span>
            <span className="block text-xs text-ink-faint">Quản trị bài đăng</span>
          </span>
        </Link>
        <nav className="flex items-center gap-1">
          {NAV.map(({ href, label, icon: Icon }) => {
            const active = href === '/' ? pathname === '/' || pathname.startsWith('/posts') : pathname.startsWith(href);
            return (
              <Link
                key={href}
                href={href}
                className={`flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                  active ? 'bg-surface text-ink shadow-card' : 'text-ink-soft hover:text-ink'
                }`}
              >
                <Icon className="size-4" />
                <span className="hidden sm:inline">{label}</span>
              </Link>
            );
          })}
        </nav>
        <div className="ml-auto flex items-center gap-3">
          {threadsUser && (
            <span className="hidden items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1 text-xs text-ink-soft md:flex">
              <span className="size-1.5 rounded-full bg-emerald-500" />
              Đăng bài bằng @{threadsUser}
            </span>
          )}
          <button
            type="button"
            title="Đăng xuất"
            onClick={async () => {
              await fetch('/api/auth/logout', { method: 'POST' });
              router.replace('/login');
            }}
            className="grid size-9 place-items-center rounded-lg text-ink-soft hover:bg-black/5 hover:text-ink"
          >
            <LogOut className="size-4" />
          </button>
        </div>
      </div>
    </header>
  );
}
