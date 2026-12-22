import { NextResponse, type NextRequest } from 'next/server';
import { SESSION_COOKIE, verifySessionToken } from './lib/sign';

// Optimistic auth check: everything requires the admin session except the login page/endpoint,
// signed public media links (fetched by Threads), the cron endpoint (checks its own secret) and the
// public shop pages.
const PUBLIC_PREFIXES = ['/login', '/api/auth/login', '/m/', '/mi/', '/api/cron/', '/shop'];

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (PUBLIC_PREFIXES.some((p) => pathname.startsWith(p))) return NextResponse.next();

  const ok = await verifySessionToken(process.env.SESSION_SECRET, request.cookies.get(SESSION_COOKIE)?.value);
  if (ok) return NextResponse.next();

  if (pathname.startsWith('/api/')) {
    return NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 });
  }
  const login = new URL('/login', request.url);
  if (pathname !== '/') login.searchParams.set('next', pathname);
  return NextResponse.redirect(login);
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|icon.svg).*)'],
};
