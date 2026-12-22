import { safeEqual, shopMediaSignature } from '@/lib/sign';
import { isDriveId, streamDriveFile, streamDriveThumbnail } from '@/lib/server/drive';
import { env } from '@/lib/server/env';

const CACHE = 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400';

/** Public, signed media for the shop page (?w=<px> for a resized preview). */
export async function GET(request: Request, ctx: RouteContext<'/shop/m/[id]/[sig]'>) {
  const { id, sig } = await ctx.params;
  if (!isDriveId(id)) return new Response('Not found', { status: 404 });
  if (!safeEqual(sig, await shopMediaSignature(env().sessionSecret, id))) {
    return new Response('Forbidden', { status: 403 });
  }
  try {
    const w = new URL(request.url).searchParams.get('w');
    if (w) {
      const size = Math.min(1600, Math.max(200, Number(w) || 800));
      const res = await streamDriveThumbnail(id, size, CACHE);
      if (res) return res;
    }
    return await streamDriveFile(id, request.headers.get('range'), CACHE);
  } catch {
    return new Response('Not available', { status: 502 });
  }
}
