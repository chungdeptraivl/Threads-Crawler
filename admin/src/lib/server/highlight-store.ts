import 'server-only';
import { getSettings, setSettings } from './sheets';

const KEY = 'HIGHLIGHT_DONE';

/** Which (post, highlight) pairs the owner has already added to that highlight in the Instagram app. */
export async function getHighlightDone(): Promise<Record<string, string>> {
  try {
    const v: unknown = JSON.parse((await getSettings())[KEY] || '{}');
    return v && typeof v === 'object' ? (v as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export async function setHighlightDone(postId: string, highlightId: string, done: boolean): Promise<Record<string, string>> {
  const map = await getHighlightDone();
  const key = `${postId}:${highlightId}`;
  if (done) map[key] = new Date().toISOString();
  else delete map[key];
  await setSettings({ [KEY]: JSON.stringify(map) });
  return map;
}
