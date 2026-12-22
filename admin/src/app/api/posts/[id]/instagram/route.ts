import { z } from 'zod';
import { errorJson, isLoggedIn, json, originOf, unauthorized } from '@/lib/server/http';
import { pollInstagram, startInstagram } from '@/lib/server/igpublish';
import { getPost } from '@/lib/server/sheets';

export const maxDuration = 120;

const schema = z.object({
  caption: z.string().max(5000),
  driveIds: z.array(z.string()).max(20),
  feed: z.boolean().default(true),
  story: z.boolean().default(true),
  force: z.boolean().default(false),
});

/** Starts posting to Instagram (feed post and/or story). */
export async function POST(request: Request, ctx: RouteContext<'/api/posts/[id]/instagram'>) {
  if (!(await isLoggedIn())) return unauthorized();
  const { id } = await ctx.params;
  try {
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) return json({ error: 'Dữ liệu không hợp lệ' }, 400);
    const post = await getPost(id);
    if (!post) return json({ error: 'Không tìm thấy bài' }, 404);
    return json({ content: await startInstagram({ post, ...parsed.data, origin: originOf(request) }) });
  } catch (err) {
    return errorJson(err, 400);
  }
}

/** Advances Instagram publishing one step (polled by the page). */
export async function GET(_request: Request, ctx: RouteContext<'/api/posts/[id]/instagram'>) {
  if (!(await isLoggedIn())) return unauthorized();
  const { id } = await ctx.params;
  try {
    return json({ content: await pollInstagram(id) });
  } catch (err) {
    return errorJson(err);
  }
}
