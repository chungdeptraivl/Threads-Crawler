// HMAC helpers built on Web Crypto, so they run both in Proxy and in Route Handlers.

const encoder = new TextEncoder();
const keyCache = new Map<string, Promise<CryptoKey>>();

function hmacKey(secret: string): Promise<CryptoKey> {
  let key = keyCache.get(secret);
  if (!key) {
    key = crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    keyCache.set(secret, key);
  }
  return key;
}

function base64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function hmac(secret: string, data: string): Promise<string> {
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(secret), encoder.encode(data));
  return base64url(new Uint8Array(sig));
}

export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export const SESSION_COOKIE = 'tc_admin';
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export async function createSessionToken(secret: string): Promise<string> {
  const exp = Date.now() + SESSION_TTL_MS;
  return `${exp}.${await hmac(secret, `session:${exp}`)}`;
}

export async function verifySessionToken(secret: string | undefined, token: string | undefined): Promise<boolean> {
  if (!secret || !token) return false;
  const [expText, sig] = token.split('.');
  const exp = Number(expText);
  if (!sig || !Number.isFinite(exp) || exp < Date.now()) return false;
  return safeEqual(sig, await hmac(secret, `session:${exp}`));
}

/** Signature for a temporary public media link (used so Threads can fetch a private Drive file). */
export function mediaSignature(secret: string, driveId: string, exp: number): Promise<string> {
  return hmac(secret, `media:${driveId}:${exp}`);
}

/**
 * Permanent signature for a shop media link. Only files of products shown on the public shop get one,
 * so the link cannot be used to read any other Drive file.
 */
export async function shopMediaSignature(secret: string, driveId: string): Promise<string> {
  return (await hmac(secret, `shop:${driveId}`)).slice(0, 22);
}
