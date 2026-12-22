import { mediaSignature, safeEqual } from '@/lib/sign';
import { downloadDriveFile, isDriveId } from '@/lib/server/drive';
import { env } from '@/lib/server/env';
import { formatForInstagram, type IgVariant } from '@/lib/server/image-format';

export const maxDuration = 60;

/**
 * Temporary, signed public link to a Drive photo converted for Instagram (feed.jpg / story.jpg).
 * Instagram downloads post media from here while publishing.
 */
export async function GET(_request: Request, ctx: RouteContext<'/mi/[id]/[exp]/[sig]/[variant]'>) {
  const { id, exp, sig, variant: file } = await ctx.params;
  const variant = file.replace(/\.jpe?g$/i, '') as IgVariant;
  const expires = Number(exp);
  if (!isDriveId(id) || (variant !== 'feed' && variant !== 'story') || !Number.isFinite(expires) || expires < Date.now()) {
    return new Response('Link expired', { status: 410 });
  }
  if (!safeEqual(sig, await mediaSignature(env().sessionSecret, `${id}:${variant}`, expires))) {
    return new Response('Forbidden', { status: 403 });
  }
  try {
    const file = await downloadDriveFile(id, 40 * 1024 * 1024);
    if (!file) return new Response('Too large', { status: 413 });
    const jpeg = await formatForInstagram(file.data, variant);
    return new Response(new Uint8Array(jpeg), {
      headers: { 'Content-Type': 'image/jpeg', 'Content-Length': String(jpeg.length), 'Cache-Control': 'public, max-age=3600' },
    });
  } catch {
    return new Response('Not available', { status: 502 });
  }
}
