import { z } from 'zod';
import { saveScheduleConfig } from '@/lib/server/autopost';
import { errorJson, isLoggedIn, json, unauthorized } from '@/lib/server/http';

const schema = z.object({
  enabled: z.boolean().optional(),
  slots: z.array(z.string().regex(/^\d{1,2}:\d{2}$/)).min(1).max(6).optional(),
  order: z.enum(['score', 'newest', 'oldest']).optional(),
});

export async function PATCH(request: Request) {
  if (!(await isLoggedIn())) return unauthorized();
  try {
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) return json({ error: 'Khung giờ không hợp lệ (dạng HH:MM, 1–6 khung)' }, 400);
    await saveScheduleConfig(parsed.data);
    return json({ ok: true });
  } catch (err) {
    return errorJson(err);
  }
}
