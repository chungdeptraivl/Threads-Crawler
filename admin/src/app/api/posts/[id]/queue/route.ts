import { z } from 'zod';
import { errorJson, isLoggedIn, json, unauthorized } from '@/lib/server/http';
import { getPost, saveContent } from '@/lib/server/sheets';

const schema = z.object({ queue: z.enum(['', 'SKIP']) });

/** Excludes a post from (SKIP) or returns it to ('') the auto-post queue. */
export async function POST(request: Request, ctx: RouteContext<'/api/posts/[id]/queue'>) {
  if (!(await isLoggedIn())) return unauthorized();
  const { id } = await ctx.params;
  try {
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) return json({ error: 'Dữ liệu không hợp lệ' }, 400);
    const post = await getPost(id);
    if (!post) return json({ error: 'Không tìm thấy bài' }, 404);
    const patch = parsed.data.queue === '' && post.content?.publishStatus === 'ERROR' ? { queue: '' as const, publishStatus: '' as const, publishError: '' } : { queue: parsed.data.queue };
    return json({ content: await saveContent(id, patch) });
  } catch (err) {
    return errorJson(err);
  }
}
