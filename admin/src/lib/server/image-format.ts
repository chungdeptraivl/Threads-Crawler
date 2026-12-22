import 'server-only';
import sharp from 'sharp';

export type IgVariant = 'feed' | 'story';

const FEED_MIN = 4 / 5;
const FEED_MAX = 1.91;

/**
 * Converts a product photo into a JPEG Instagram accepts:
 *  - feed: aspect ratio 4:5 … 1.91:1 (Threads photos are often 3:4, which Instagram rejects),
 *  - story: 1080×1920 (9:16).
 * Instead of cropping the product away, the photo is fitted inside the frame over a blurred copy of itself.
 */
export async function formatForInstagram(input: Buffer, variant: IgVariant): Promise<Buffer> {
  const { data, info } = await sharp(input).rotate().toColorspace('srgb').toBuffer({ resolveWithObject: true });
  const ratio = info.width / info.height;

  let width: number;
  let height: number;
  if (variant === 'story') {
    width = 1080;
    height = 1920;
  } else if (ratio >= FEED_MIN && ratio <= FEED_MAX) {
    return sharp(data).resize({ width: Math.min(1440, info.width), withoutEnlargement: true }).jpeg({ quality: 90, mozjpeg: true }).toBuffer();
  } else {
    width = 1080;
    height = Math.round(1080 / (ratio < FEED_MIN ? FEED_MIN : FEED_MAX));
  }

  const background = await sharp(data).resize(width, height, { fit: 'cover' }).blur(45).modulate({ brightness: 0.92 }).toBuffer();
  const foreground = await sharp(data).resize(width, height, { fit: 'inside' }).toBuffer();
  return sharp(background)
    .composite([{ input: foreground, gravity: 'center' }])
    .jpeg({ quality: 90, mozjpeg: true })
    .toBuffer();
}
