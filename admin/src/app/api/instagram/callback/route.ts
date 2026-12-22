import { cookies } from 'next/headers';
import { isLoggedIn, originOf } from '@/lib/server/http';
import { connectWithCode } from '@/lib/server/instagram';

export async function GET(request: Request) {
  const origin = originOf(request);
  const back = (q: string) => Response.redirect(`${origin}/settings?${q}`, 302);
  if (!(await isLoggedIn())) return Response.redirect(`${origin}/login`, 302);
  const url = new URL(request.url);
  const jar = await cookies();
  const expected = jar.get('tc_ig_state')?.value;
  jar.delete('tc_ig_state');
  const error = url.searchParams.get('error_description') ?? url.searchParams.get('error');
  if (error) return back(`error=${encodeURIComponent(`Instagram: ${error}`)}`);
  const code = url.searchParams.get('code');
  if (!code || !expected || url.searchParams.get('state') !== expected) {
    return back(`error=${encodeURIComponent('Phiên kết nối Instagram không hợp lệ, hãy thử lại.')}`);
  }
  try {
    const { username } = await connectWithCode(code, `${origin}/api/instagram/callback`);
    return back(`ig=${encodeURIComponent(username)}`);
  } catch (err) {
    return back(`error=${encodeURIComponent(`Instagram: ${(err as Error).message}`)}`);
  }
}
