import { errorJson, isLoggedIn, json, unauthorized } from '@/lib/server/http';
import { disconnect } from '@/lib/server/instagram';

export async function POST() {
  if (!(await isLoggedIn())) return unauthorized();
  try {
    await disconnect();
    return json({ ok: true });
  } catch (err) {
    return errorJson(err);
  }
}
