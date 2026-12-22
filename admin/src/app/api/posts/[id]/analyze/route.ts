import { analyzeAndSave } from '@/lib/server/analyze';
import { errorJson, isLoggedIn, json, unauthorized } from '@/lib/server/http';
import { getPosts } from '@/lib/server/sheets';

export const maxDuration = 120;

/** Runs Gemini on one post and stores the result in CONTENT (keeps any publishing state). */
export async function POST(_request: Request, ctx: RouteContext<'/api/posts/[id]/analyze'>) {
  if (!(await isLoggedIn())) return unauthorized();
  const { id } = await ctx.params;
  try {
    const posts = await getPosts();
    const post = posts.find((p) => p.postId === id);
    if (!post) return json({ error: 'Không tìm thấy bài' }, 404);
    return json({ content: await analyzeAndSave(post, posts) });
  } catch (err) {
    return errorJson(err);
  }
}
