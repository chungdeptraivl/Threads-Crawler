import 'server-only';
import { unstable_cache } from 'next/cache';
import { vnNow } from '@/lib/schedule';
import { shopMediaSignature } from '@/lib/sign';
import type { Post } from '@/lib/types';
import { env } from './env';
import { getPosts, getSettings, setSettings } from './sheets';
import { getConnection } from './threads';

export const SHOP_TAG = 'shop';

export interface ShopMedia {
  kind: 'image' | 'video';
  /** Full file (image or video). */
  src: string;
  /** Resized preview image (also the video poster). */
  thumb: string;
}

export interface ShopProduct {
  id: string;
  name: string;
  category: string;
  price: string;
  description: string;
  sellingPoints: string[];
  tags: string[];
  /** Highlight group ids; the holiday ones decide what the shop puts first (lib/holidays.ts). */
  highlights: string[];
  media: ShopMedia[];
  /** The product's post on the shop's own Threads account, if it was published there. */
  permalink: string;
  postedAt: string;
}

export interface ShopSettings {
  name: string;
  tagline: string;
  /** Threads username customers message to buy (without @). */
  contact: string;
  hidden: string[];
}

const KEYS = { name: 'SHOP_NAME', tagline: 'SHOP_TAGLINE', contact: 'SHOP_CONTACT', hidden: 'SHOP_HIDDEN' } as const;

function parseHidden(raw: string | undefined): string[] {
  try {
    const v: unknown = JSON.parse(raw || '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function cleanUsername(v: string): string {
  return v.trim().replace(/^https?:\/\/(www\.)?threads\.(net|com)\//i, '').replace(/^@/, '').replace(/[^\w.]/g, '').slice(0, 40);
}

export async function readShopSettings(): Promise<ShopSettings> {
  const s = await getSettings();
  let contact = cleanUsername(s[KEYS.contact] ?? '');
  if (!contact) contact = (await getConnection()).username;
  return {
    name: (s[KEYS.name] ?? '').trim() || (contact ? `@${contact}` : 'Cửa hàng'),
    tagline: (s[KEYS.tagline] ?? '').trim() || 'Thời trang mới mỗi ngày · Nhắn tin qua Threads để đặt hàng',
    contact,
    hidden: parseHidden(s[KEYS.hidden]),
  };
}

export async function saveShopSettings(patch: Partial<Omit<ShopSettings, 'hidden'>> & { hide?: string; show?: string }): Promise<ShopSettings> {
  const current = await readShopSettings();
  const values: Record<string, string> = {};
  if (patch.name !== undefined) values[KEYS.name] = patch.name.trim().slice(0, 60);
  if (patch.tagline !== undefined) values[KEYS.tagline] = patch.tagline.trim().slice(0, 160);
  if (patch.contact !== undefined) values[KEYS.contact] = cleanUsername(patch.contact);
  if (patch.hide || patch.show) {
    const hidden = new Set(current.hidden);
    if (patch.hide) hidden.add(patch.hide);
    if (patch.show) hidden.delete(patch.show);
    values[KEYS.hidden] = JSON.stringify([...hidden]);
  }
  if (Object.keys(values).length > 0) await setSettings(values);
  return readShopSettings();
}

/** Removes hashtags and the call-to-action lines meant for a Threads post, keeping the description. */
function descriptionOf(caption: string): string {
  return caption
    .split('\n')
    .map((l) => l.replace(/(^|\s)#[\p{L}\p{N}_]+/gu, '').trimEnd())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

async function toProduct(p: Post, secret: string): Promise<ShopProduct | null> {
  const c = p.content;
  if (!c || !c.analyzedAt) return null;
  const files = p.media.filter((m) => m.driveId);
  if (files.length === 0) return null;
  const media = await Promise.all(
    files.map(async (m) => {
      const id = m.driveId as string;
      const base = `/shop/m/${id}/${await shopMediaSignature(secret, id)}`;
      return { kind: m.kind, src: base, thumb: `${base}?w=900` } satisfies ShopMedia;
    }),
  );
  // Show images first so the product card opens on a photo, keeping each kind in its original order.
  media.sort((a, b) => Number(a.kind === 'video') - Number(b.kind === 'video'));
  return {
    id: p.postId,
    name: c.productName || p.caption.split('\n')[0]?.slice(0, 80) || 'Sản phẩm',
    category: c.category || 'Khác',
    price: c.price,
    description: descriptionOf(c.caption),
    sellingPoints: c.sellingPoints,
    tags: c.tags,
    highlights: c.highlights,
    media,
    permalink: c.publishStatus === 'PUBLISHED' ? c.threadsPermalink : '',
    postedAt: p.postedAt,
  };
}

async function loadShop(): Promise<{ settings: ShopSettings; products: ShopProduct[] }> {
  const [settings, posts] = await Promise.all([readShopSettings(), getPosts()]);
  const hidden = new Set(settings.hidden);
  const secret = env().sessionSecret;
  const products = (await Promise.all(posts.filter((p) => !hidden.has(p.postId)).map((p) => toProduct(p, secret)))).filter(
    (p): p is ShopProduct => p !== null,
  );
  return { settings, products };
}

/** Shop data, cached for 5 minutes so visitors don't hit the Sheets API on every page view. */
export const getShop = unstable_cache(loadShop, ['shop-data-v2'], { revalidate: 300, tags: [SHOP_TAG] });

/** The shop's "now". SHOP_TODAY=YYYY-MM-DD previews another day's holiday theme (local use only). */
export function shopNow(): { today: string; now: number } {
  const preview = process.env.SHOP_TODAY;
  if (preview && /^\d{4}-\d{2}-\d{2}$/.test(preview)) return { today: preview, now: Date.parse(`${preview}T09:00:00+07:00`) };
  return { today: vnNow().date, now: Date.now() };
}
