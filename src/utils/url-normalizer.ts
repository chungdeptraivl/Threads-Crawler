import { THREADS } from '../config/constants.js';

export interface NormalizedPage {
  /** Canonical URL, e.g. https://www.threads.com/@oaao.studio */
  url: string;
  username: string;
}

function isThreadsHost(host: string): boolean {
  return (THREADS.hosts as readonly string[]).includes(host.toLowerCase());
}

/**
 * Normalises a Threads profile reference into a canonical URL.
 * Accepts: full URLs on threads.net / threads.com (with or without www, trailing slash,
 * query string, or a sub-path like /replies), "@username" or "username".
 * Throws on anything that is not a Threads profile.
 */
export function normalizePageUrl(input: string): NormalizedPage {
  const raw = input.trim();
  if (!raw) throw new Error('Empty Threads page URL');

  let username: string | undefined;
  if (/^@?[A-Za-z0-9._]+$/.test(raw)) {
    username = raw.replace(/^@/, '');
  } else {
    let url: URL;
    try {
      url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    } catch {
      throw new Error(`Invalid Threads page URL: ${input}`);
    }
    if (!isThreadsHost(url.hostname)) throw new Error(`Not a Threads URL: ${input}`);
    const first = url.pathname.split('/').filter(Boolean)[0];
    if (!first || !first.startsWith('@')) throw new Error(`Threads URL does not point to a profile: ${input}`);
    username = decodeURIComponent(first.slice(1));
  }

  if (!THREADS.usernamePattern.test(username)) throw new Error(`Invalid Threads username: ${username}`);
  username = username.toLowerCase();
  return { url: `${THREADS.canonicalOrigin}/@${username}`, username };
}

/** Canonical post URL: https://www.threads.com/@user/post/<code> */
export function buildPostUrl(username: string, code: string): string {
  return `${THREADS.canonicalOrigin}/@${username.toLowerCase()}/post/${code}`;
}

/**
 * Normalises a Threads post URL (any host variant, trailing slash, query, /media suffix)
 * so the same post always yields the same string. Returns null if not a post URL.
 */
export function normalizePostUrl(input: string): string | null {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  if (!isThreadsHost(url.hostname)) return null;
  const parts = url.pathname.split('/').filter(Boolean);
  const [userPart, postWord, code] = parts;
  if (!userPart?.startsWith('@') || postWord !== 'post' || !code) return null;
  const username = decodeURIComponent(userPart.slice(1));
  if (!THREADS.usernamePattern.test(username) || !THREADS.postCodePattern.test(code)) return null;
  return buildPostUrl(username, code);
}

/** Extracts the post shortcode from a post URL. */
export function extractPostCode(input: string): string | null {
  const normalized = normalizePostUrl(input);
  return normalized ? (normalized.split('/').pop() ?? null) : null;
}
