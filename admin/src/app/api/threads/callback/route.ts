import { cookies } from 'next/headers';
import { isLoggedIn, originOf } from '@/lib/server/http';
import { connectWithCode } from '@/lib/server/threads';

export async function GET(request: Request) {
  const origin = originOf(request);
  const back = (q: string) => Response.redirect(`${origin}/settings?${q}`, 302);
  if (!(await isLoggedIn())) return Response.redirect(`${origin}/login`, 302);
  const url = new URL(request.url);
  const jar = await cookies();
  const expected = jar.get('tc_threads_state')?.value;
  jar.delete('tc_threads_state');
  const error = url.searchParams.get('error_description') ?? url.searchParams.get('error');
  if (error) return back(`error=${encodeURIComponent(error)}`);
  const code = url.searchParams.get('code');
  if (!code || !expected || url.searchParams.get('state') !== expected) {
    return back(`error=${encodeURIComponent('Phiên kết nối không hợp lệ, hãy thử lại.')}`);
  }
  try {
    const { username } = await connectWithCode(code, `${origin}/api/threads/callback`, expected.startsWith('i.'));
    return back(`connected=${encodeURIComponent(username)}`);
  } catch (err) {
    return back(`error=${encodeURIComponent((err as Error).message)}`);
  }
}
