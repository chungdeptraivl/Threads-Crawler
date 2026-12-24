import { cookies } from 'next/headers';
import { isLoggedIn, originOf } from '@/lib/server/http';
import { authorizeUrl, hasInsights } from '@/lib/server/threads';

/** Starts the official Threads OAuth flow. `?insights=1` also asks for profile statistics. */
export async function GET(request: Request) {
  const origin = originOf(request);
  if (!(await isLoggedIn())) return Response.redirect(`${origin}/login`, 302);
  try {
    // Reconnecting keeps the statistics permission once it was granted.
    const insights = new URL(request.url).searchParams.get('insights') === '1' || (await hasInsights());
    const state = `${insights ? 'i' : 'b'}.${crypto.randomUUID()}`;
    (await cookies()).set('tc_threads_state', state, { httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: 600 });
    return Response.redirect(authorizeUrl(`${origin}/api/threads/callback`, state, insights), 302);
  } catch (err) {
    return Response.redirect(`${origin}/settings?error=${encodeURIComponent((err as Error).message)}`, 302);
  }
}
