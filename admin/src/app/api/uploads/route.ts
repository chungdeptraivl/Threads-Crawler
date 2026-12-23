import { uploadManualImage } from '@/lib/server/drive';
import { errorJson, isLoggedIn, json, unauthorized } from '@/lib/server/http';

export const maxDuration = 60;

/** Vercel rejects request bodies over 4.5 MB; the browser shrinks photos before sending them. */
const MAX_BYTES = 4_400_000;

/** Stores one JPEG product photo (raw request body) on Drive and returns its file id. */
export async function POST(request: Request) {
  if (!(await isLoggedIn())) return unauthorized();
  try {
    const data = new Uint8Array(await request.arrayBuffer());
    if (data.length > MAX_BYTES) return json({ error: 'Ảnh quá lớn (tối đa 4 MB)' }, 413);
    if (data[0] !== 0xff || data[1] !== 0xd8 || data[2] !== 0xff) return json({ error: 'Chỉ nhận ảnh JPEG' }, 400);
    return json({ driveId: await uploadManualImage(data, 'image/jpeg', `${Date.now()}.jpg`) }, 201);
  } catch (err) {
    return errorJson(err);
  }
}
