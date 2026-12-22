import { revalidateTag } from 'next/cache';
import { z } from 'zod';
import { errorJson, isLoggedIn, json, unauthorized } from '@/lib/server/http';
import { SHOP_TAG, saveShopSettings } from '@/lib/server/shop';

const schema = z.object({
  name: z.string().max(60).optional(),
  tagline: z.string().max(160).optional(),
  contact: z.string().max(80).optional(),
  hide: z.string().regex(/^[\w-]+$/).optional(),
  show: z.string().regex(/^[\w-]+$/).optional(),
});

/** Updates the public shop page settings, or hides / shows one product. */
export async function PATCH(request: Request) {
  if (!(await isLoggedIn())) return unauthorized();
  try {
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) return json({ error: 'Dữ liệu không hợp lệ' }, 400);
    const settings = await saveShopSettings(parsed.data);
    revalidateTag(SHOP_TAG, { expire: 0 });
    return json({ settings });
  } catch (err) {
    return errorJson(err);
  }
}
