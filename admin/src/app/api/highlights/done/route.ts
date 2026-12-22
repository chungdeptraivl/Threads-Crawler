import { z } from 'zod';
import { highlightById } from '@/lib/highlights';
import { setHighlightDone } from '@/lib/server/highlight-store';
import { errorJson, isLoggedIn, json, unauthorized } from '@/lib/server/http';

const schema = z.object({ postId: z.string().regex(/^[\w-]+$/), highlightId: z.string(), done: z.boolean() });

/** Ticks / unticks "already added to this highlight in the Instagram app". */
export async function PATCH(request: Request) {
  if (!(await isLoggedIn())) return unauthorized();
  try {
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success || !highlightById(parsed.data.highlightId)) return json({ error: 'Dữ liệu không hợp lệ' }, 400);
    const { postId, highlightId, done } = parsed.data;
    return json({ done: await setHighlightDone(postId, highlightId, done) });
  } catch (err) {
    return errorJson(err);
  }
}
