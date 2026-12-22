import 'server-only';
import { cookies } from 'next/headers';
import { SESSION_COOKIE, verifySessionToken } from '../sign';
import { env } from './env';

/** Second line of defence behind proxy.ts: every API route checks the session itself. */
export async function isLoggedIn(): Promise<boolean> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return verifySessionToken(env().sessionSecret, token);
}

export function json(data: unknown, status = 200): Response {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
}

export function errorJson(err: unknown, status = 500): Response {
  const message = err instanceof Error ? err.message : String(err);
  return json({ error: message }, status);
}

export const unauthorized = (): Response => json({ error: 'Chưa đăng nhập' }, 401);

/** Public origin of this deployment (used for OAuth redirects and media links Threads must fetch). */
export function originOf(request: Request): string {
  const url = new URL(request.url);
  const host = request.headers.get('x-forwarded-host') ?? url.host;
  const proto = request.headers.get('x-forwarded-proto') ?? url.protocol.replace(':', '');
  return `${proto.split(',')[0]}://${host.split(',')[0]}`;
}
