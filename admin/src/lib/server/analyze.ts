import 'server-only';
import type { Post, PostContent } from '../types';
import { analyzePost } from './gemini';
import { saveContent } from './sheets';

/** Runs Gemini on a post and stores the result in CONTENT (keeps publishing state and queue flag). */
export async function analyzeAndSave(post: Post, allPosts: Post[]): Promise<PostContent> {
  const categories = [...new Set(allPosts.map((p) => p.content?.category).filter((c): c is string => Boolean(c)))];
  const a = await analyzePost(post, categories);
  return saveContent(post.postId, {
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
    ...(a.highlights.length > 0 ? { highlights: a.highlights } : {}),
    aiModel: a.model,
    analyzedAt: new Date().toISOString(),
  });
}
