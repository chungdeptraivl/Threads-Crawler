import { safeEqual } from '@/lib/sign';
import { env } from '@/lib/server/env';
import { errorJson, json } from '@/lib/server/http';
import { collectInstagram } from '@/lib/server/metrics';

export const maxDuration = 60;

/** Records Instagram statistics. Called by the crawler workflow after every crawl (Threads is measured there). */
export async function POST(request: Request) {
  const secret = env().cronSecret;
  const auth = request.headers.get('authorization') ?? '';
  if (!secret || !safeEqual(auth, `Bearer ${secret}`)) return json({ error: 'Forbidden' }, 403);
  try {
    return json({ instagram: await collectInstagram() });
  } catch (err) {
    return errorJson(err);
  }
}
