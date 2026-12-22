import { z } from 'zod';
import { errorJson, isLoggedIn, json, originOf, unauthorized } from '@/lib/server/http';
import { startInstagram } from '@/lib/server/igpublish';
import { pollPublish, startPublish } from '@/lib/server/publish';
import { getPost } from '@/lib/server/sheets';

export const maxDuration = 120;

const startSchema = z.object({
  caption: z.string().max(5000),
  topicTag: z.string().max(50).default(''),
  driveIds: z.array(z.string()).max(20),
  force: z.boolean().default(false),
  /** Also post to Instagram (feed post and/or story). */
  instagram: z.object({ feed: z.boolean(), story: z.boolean() }).optional(),
});

/** Starts publishing a post to Threads. */
export async function POST(request: Request, ctx: RouteContext<'/api/posts/[id]/publish'>) {
  if (!(await isLoggedIn())) return unauthorized();
  const { id } = await ctx.params;
  try {
    const parsed = startSchema.safeParse(await request.json());
    if (!parsed.success) return json({ error: 'Dữ liệu không hợp lệ' }, 400);
    const post = await getPost(id);
    if (!post) return json({ error: 'Không tìm thấy bài' }, 404);
    const { instagram, ...threads } = parsed.data;
    const origin = originOf(request);
    let content = await startPublish({ post, ...threads, origin });
    let instagramError = '';
    if (instagram && (instagram.feed || instagram.story) && content.publishStatus !== 'ERROR') {
      try {
        content = await startInstagram({ post, caption: threads.caption, driveIds: threads.driveIds, origin, ...instagram, force: threads.force });
      } catch (err) {
        instagramError = (err as Error).message;
      }
    }
    return json({ content, instagramError });
  } catch (err) {
    return errorJson(err, 400);
  }
}

/** Advances publishing one step (the page polls this every few seconds). */
export async function GET(_request: Request, ctx: RouteContext<'/api/posts/[id]/publish'>) {
  if (!(await isLoggedIn())) return unauthorized();
  const { id } = await ctx.params;
  try {
    return json({ content: await pollPublish(id) });
  } catch (err) {
    return errorJson(err);
  }
}
