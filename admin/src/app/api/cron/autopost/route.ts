import { safeEqual } from '@/lib/sign';
import { runAutopost } from '@/lib/server/autopost';
import { env } from '@/lib/server/env';
import { errorJson, json, originOf } from '@/lib/server/http';

export const maxDuration = 300;

/**
 * Auto-post tick, called with "Authorization: Bearer $CRON_SECRET" by:
 *  - the GitHub Actions workflow "scheduler.yml", every 5 minutes on the clock,
 *  - Vercel Cron as a backup, once in every hour (24 daily entries in vercel.json: the Hobby plan only
 *    allows daily jobs, each firing at any minute of its hour, which stays within SLOT_GRACE_MINUTES).
 */
async function handle(request: Request) {
  const secret = env().cronSecret;
  const auth = request.headers.get('authorization') ?? '';
  if (!secret || !safeEqual(auth, `Bearer ${secret}`)) return json({ error: 'Forbidden' }, 403);
  try {
    // Vercel Cron may call the deployment's own URL, which sits behind Vercel login; Threads and Instagram
    // must fetch the media from the public domain.
    const host = process.env.VERCEL_ENV === 'production' ? process.env.VERCEL_PROJECT_PRODUCTION_URL : undefined;
    return json(await runAutopost(host ? `https://${host}` : originOf(request)));
  } catch (err) {
    return errorJson(err);
  }
}

export const GET = handle;
export const POST = handle;
