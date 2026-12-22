import { z } from 'zod';
import { classifyHighlights } from '@/lib/server/gemini';
import { errorJson, isLoggedIn, json, unauthorized } from '@/lib/server/http';
import { getPosts, saveHighlights } from '@/lib/server/sheets';

export const maxDuration = 300;

const schema = z.object({ mode: z.enum(['missing', 'all']).default('missing') });
const BATCH = 20;

/** Lets the AI assign highlight groups to every product (or only to those without any yet). */
export async function POST(request: Request) {
  if (!(await isLoggedIn())) return unauthorized();
  try {
    const parsed = schema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) return json({ error: 'Dữ liệu không hợp lệ' }, 400);
    const posts = (await getPosts()).filter((p) => parsed.data.mode === 'all' || (p.content?.highlights.length ?? 0) === 0);
    const result = new Map<string, string[]>();
    const errors: string[] = [];
    for (let i = 0; i < posts.length; i += BATCH) {
      const batch = posts.slice(i, i + BATCH).map((p) => ({
        id: p.postId,
        name: p.content?.productName || p.caption.split('\n')[0] || '',
        category: p.content?.category ?? '',
        tags: p.content?.tags ?? [],
        text: p.content?.caption || p.caption,
      }));
      try {
        for (const [id, ids] of await classifyHighlights(batch)) {
          if (batch.some((b) => b.id === id)) result.set(id, ids);
        }
      } catch (err) {
        errors.push((err as Error).message);
      }
    }
    const saved = await saveHighlights(result);
    return json({ total: posts.length, saved, errors });
  } catch (err) {
    return errorJson(err);
  }
}
