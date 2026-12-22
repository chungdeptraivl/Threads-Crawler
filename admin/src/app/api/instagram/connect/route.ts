import { cookies } from 'next/headers';
import { isLoggedIn, originOf } from '@/lib/server/http';
import { authorizeUrl } from '@/lib/server/instagram';

/** Starts the Instagram Business Login OAuth flow. */
export async function GET(request: Request) {
  const origin = originOf(request);
  if (!(await isLoggedIn())) return Response.redirect(`${origin}/login`, 302);
  try {
    const state = crypto.randomUUID();
    (await cookies()).set('tc_ig_state', state, { httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: 600 });
    return Response.redirect(authorizeUrl(`${origin}/api/instagram/callback`, state), 302);
  } catch (err) {
    return Response.redirect(`${origin}/settings?error=${encodeURIComponent((err as Error).message)}`, 302);
  }
}
