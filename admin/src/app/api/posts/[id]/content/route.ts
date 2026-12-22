import { z } from 'zod';
import { errorJson, isLoggedIn, json, unauthorized } from '@/lib/server/http';
import { cleanHighlights } from '@/lib/highlights';
import { getPost, saveContent } from '@/lib/server/sheets';

const patchSchema = z
  .object({
    category: z.string().max(80),
    productName: z.string().max(200),
    tags: z.array(z.string().max(60)).max(20),
    caption: z.string().max(5000),
    topicTag: z.string().max(50),
    highlights: z.array(z.string().max(40)).max(30),
  })
  .partial();

/** Saves manual edits (caption, category, tags, topic). */
export async function PATCH(request: Request, ctx: RouteContext<'/api/posts/[id]/content'>) {
  if (!(await isLoggedIn())) return unauthorized();
  const { id } = await ctx.params;
  try {
    const parsed = patchSchema.safeParse(await request.json());
    if (!parsed.success) return json({ error: 'Dữ liệu không hợp lệ' }, 400);
    if (!(await getPost(id))) return json({ error: 'Không tìm thấy bài' }, 404);
    const patch = parsed.data;
    if (patch.topicTag !== undefined) patch.topicTag = patch.topicTag.replace(/^#/, '').replace(/[.&]/g, '').trim();
    if (patch.category !== undefined) patch.category = patch.category.trim();
    if (patch.highlights !== undefined) patch.highlights = cleanHighlights(patch.highlights);
    return json({ content: await saveContent(id, patch) });
  } catch (err) {
    return errorJson(err);
  }
}
