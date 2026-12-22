import { isDriveId, streamDriveFile, streamDriveThumbnail } from '@/lib/server/drive';
import { errorJson, isLoggedIn, unauthorized } from '@/lib/server/http';

const CACHE = 'private, max-age=86400, immutable';

/** Serves a private Drive file to the logged-in admin (?thumb=1 for a resized preview). */
export async function GET(request: Request, ctx: RouteContext<'/api/media/[id]'>) {
  if (!(await isLoggedIn())) return unauthorized();
  const { id } = await ctx.params;
  if (!isDriveId(id)) return errorJson(new Error('Invalid id'), 400);
  try {
    const url = new URL(request.url);
    const thumb = url.searchParams.get('thumb');
    if (thumb) {
      const size = Math.min(1600, Math.max(200, Number(thumb) || 640));
      const res = await streamDriveThumbnail(id, size, CACHE);
      if (res) return res;
    }
    const res = await streamDriveFile(id, request.headers.get('range'), CACHE);
    const download = url.searchParams.get('download');
    if (!download) return res;
    const headers = new Headers(res.headers);
    const name = download.replace(/[^\w.-]/g, '_').slice(0, 100) || 'media';
    headers.set('Content-Disposition', `attachment; filename="${name}"`);
    return new Response(res.body, { status: res.status, headers });
  } catch (err) {
    return errorJson(err, 502);
  }
}
