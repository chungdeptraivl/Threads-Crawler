import { cookies } from 'next/headers';
import { createSessionToken, safeEqual, SESSION_COOKIE, SESSION_TTL_MS } from '@/lib/sign';
import { env } from '@/lib/server/env';
import { errorJson, json } from '@/lib/server/http';

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as { password?: unknown };
    const password = typeof body.password === 'string' ? body.password : '';
    // Slow down guessing a little.
    await new Promise((r) => setTimeout(r, 400));
    if (!safeEqual(password, env().adminPassword)) return json({ error: 'Sai mật khẩu' }, 401);
    (await cookies()).set(SESSION_COOKIE, await createSessionToken(env().sessionSecret), {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: Math.floor(SESSION_TTL_MS / 1000),
    });
    return json({ ok: true });
  } catch (err) {
    return errorJson(err);
  }
}
