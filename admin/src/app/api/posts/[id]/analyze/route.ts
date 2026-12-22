import { analyzePost } from '@/lib/server/gemini';
import { errorJson, isLoggedIn, json, unauthorized } from '@/lib/server/http';
import { getPosts, saveContent } from '@/lib/server/sheets';

export const maxDuration = 120;

/** Runs Gemini on one post and stores the result in CONTENT (keeps any publishing state). */
export async function POST(_request: Request, ctx: RouteContext<'/api/posts/[id]/analyze'>) {
  if (!(await isLoggedIn())) return unauthorized();
  const { id } = await ctx.params;
  try {
    const posts = await getPosts();
    const post = posts.find((p) => p.postId === id);
    if (!post) return json({ error: 'Không tìm thấy bài' }, 404);
    const categories = [...new Set(posts.map((p) => p.content?.category).filter((c): c is string => Boolean(c)))];
    const a = await analyzePost(post, categories);
    const saved = await saveContent(id, {
      category: a.category,
      productName: a.productName,
      tags: a.tags,
      targetAudience: a.targetAudience,
      sellingPoints: a.sellingPoints,
      price: a.price,
      caption: a.caption,
      topicTag: a.topicTag,
      cta: a.cta,
      bestTime: a.bestTime,
      score: a.score,
      scoreReason: a.scoreReason,
      tips: a.tips,
      aiModel: a.model,
      analyzedAt: new Date().toISOString(),
    });
    return json({ content: saved });
  } catch (err) {
    return errorJson(err);
  }
}
