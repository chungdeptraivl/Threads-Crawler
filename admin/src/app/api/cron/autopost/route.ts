import { safeEqual } from '@/lib/sign';
import { runAutopost } from '@/lib/server/autopost';
import { env } from '@/lib/server/env';
import { errorJson, json, originOf } from '@/lib/server/http';

export const maxDuration = 300;

/**
 * Auto-post tick, called every ~15 minutes by the GitHub Actions workflow "autopost.yml"
 * with "Authorization: Bearer $CRON_SECRET".
 */
async function handle(request: Request) {
  const secret = env().cronSecret;
  const auth = request.headers.get('authorization') ?? '';
  if (!secret || !safeEqual(auth, `Bearer ${secret}`)) return json({ error: 'Forbidden' }, 403);
  try {
    return json(await runAutopost(originOf(request)));
  } catch (err) {
    return errorJson(err);
  }
}

export const GET = handle;
export const POST = handle;
