import { z } from 'zod';
import { errorJson, isLoggedIn, json, unauthorized } from '@/lib/server/http';
import { getConnection, setAutoPost } from '@/lib/server/instagram';

const schema = z.object({ autoFeed: z.boolean().optional(), autoStory: z.boolean().optional() });

/** Whether Instagram feed post / story are added automatically whenever a post goes to Threads. */
export async function PATCH(request: Request) {
  if (!(await isLoggedIn())) return unauthorized();
  try {
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) return json({ error: 'Dữ liệu không hợp lệ' }, 400);
    await setAutoPost(parsed.data);
    return json({ connection: await getConnection() });
  } catch (err) {
    return errorJson(err);
  }
}
