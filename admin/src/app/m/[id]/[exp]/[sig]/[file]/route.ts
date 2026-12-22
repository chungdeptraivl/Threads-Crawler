import { mediaSignature, safeEqual } from '@/lib/sign';
import { isDriveId, streamDriveFile } from '@/lib/server/drive';
import { env } from '@/lib/server/env';

/**
 * Temporary public link to one Drive file, signed and time-limited. Threads downloads post media
 * from here while publishing, so the Drive files never have to be made public.
 */
export async function GET(request: Request, ctx: RouteContext<'/m/[id]/[exp]/[sig]/[file]'>) {
  const { id, exp, sig } = await ctx.params;
  const expires = Number(exp);
  if (!isDriveId(id) || !Number.isFinite(expires) || expires < Date.now()) {
    return new Response('Link expired', { status: 410 });
  }
  const expected = await mediaSignature(env().sessionSecret, id, expires);
  if (!safeEqual(sig, expected)) return new Response('Forbidden', { status: 403 });
  try {
    return await streamDriveFile(id, request.headers.get('range'), 'public, max-age=3600');
  } catch {
    return new Response('Not available', { status: 502 });
  }
}
