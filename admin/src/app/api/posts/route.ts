import { revalidateTag } from 'next/cache';
import { z } from 'zod';
import { isDriveId } from '@/lib/server/drive';
import { errorJson, isLoggedIn, json, unauthorized } from '@/lib/server/http';
import { appendManualPost, getAllPosts, saveContent, setDeleted } from '@/lib/server/sheets';
import { SHOP_TAG } from '@/lib/server/shop';
import { MANUAL_MEDIA_MAX } from '@/lib/types';

const createSchema = z.object({
  productName: z.string().trim().min(1).max(200),
  price: z.string().trim().max(80).default(''),
  category: z.string().trim().max(80).default(''),
  caption: z.string().trim().max(5000).default(''),
  driveIds: z.array(z.string().refine(isDriveId)).max(MANUAL_MEDIA_MAX).default([]),
});

const idsSchema = z.object({ ids: z.array(z.string().regex(/^[\w-]+$/)).min(1).max(1000) });

/** Adds a product by hand. */
export async function POST(request: Request) {
  if (!(await isLoggedIn())) return unauthorized();
  try {
    const parsed = createSchema.safeParse(await request.json());
    if (!parsed.success) return json({ error: 'Dữ liệu không hợp lệ (cần tên sản phẩm, tối đa 10 ảnh)' }, 400);
    const { driveIds, ...fields } = parsed.data;
    const postId = await appendManualPost(fields.caption, driveIds);
    // Marked as analysed so it appears in the shop and the AI does not overwrite what was typed.
    await saveContent(postId, { ...fields, aiModel: 'Nhập tay', analyzedAt: new Date().toISOString() });
    revalidateTag(SHOP_TAG, { expire: 0 });
    return json({ postId }, 201);
  } catch (err) {
    return errorJson(err);
  }
}

/** Moves products to the trash: gone from the list, shop, schedule and auto-posting, and never re-crawled. */
export async function DELETE(request: Request) {
  if (!(await isLoggedIn())) return unauthorized();
  try {
    const parsed = idsSchema.safeParse(await request.json());
    if (!parsed.success) return json({ error: 'Dữ liệu không hợp lệ' }, 400);
    const wanted = new Set(parsed.data.ids);
    const found = (await getAllPosts()).filter((p) => wanted.has(p.postId) && !p.content?.deletedAt);
    // A post being published right now would still go live, so it has to finish first.
    const busy = found.filter((p) => p.content?.publishStatus === 'PROCESSING' || p.content?.igStatus === 'PROCESSING').map((p) => p.postId);
    const deleted = found.map((p) => p.postId).filter((id) => !busy.includes(id));
    const deletedAt = new Date().toISOString();
    await setDeleted(deleted, deletedAt);
    if (deleted.length > 0) revalidateTag(SHOP_TAG, { expire: 0 });
    return json({ deleted, busy, deletedAt });
  } catch (err) {
    return errorJson(err);
  }
}

/** Restores products from the trash. */
export async function PATCH(request: Request) {
  if (!(await isLoggedIn())) return unauthorized();
  try {
    const parsed = idsSchema.safeParse(await request.json());
    if (!parsed.success) return json({ error: 'Dữ liệu không hợp lệ' }, 400);
    await setDeleted(parsed.data.ids, '');
    revalidateTag(SHOP_TAG, { expire: 0 });
    return json({ restored: parsed.data.ids });
  } catch (err) {
    return errorJson(err);
  }
}
