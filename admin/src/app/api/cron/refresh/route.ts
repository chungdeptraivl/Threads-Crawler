import { safeEqual } from '@/lib/sign';
import { env } from '@/lib/server/env';
import { errorJson, json } from '@/lib/server/http';
import { getConnection, refreshToken } from '@/lib/server/threads';

/**
 * Daily Vercel Cron: keeps the Threads token alive (long-lived tokens expire after 60 days
 * unless refreshed). Vercel sends "Authorization: Bearer $CRON_SECRET".
 */
export async function GET(request: Request) {
  const secret = env().cronSecret;
  const auth = request.headers.get('authorization') ?? '';
  if (!secret || !safeEqual(auth, `Bearer ${secret}`)) return json({ error: 'Forbidden' }, 403);
  try {
    const c = await getConnection();
    if (!c.connected) return json({ refreshed: false, reason: 'not connected' });
    const ageLeftDays = c.expiresAt ? (Date.parse(c.expiresAt) - Date.now()) / 86_400_000 : 0;
    if (ageLeftDays > 50) return json({ refreshed: false, reason: 'token is fresh' });
    await refreshToken();
    return json({ refreshed: true });
  } catch (err) {
    return errorJson(err);
  }
}
