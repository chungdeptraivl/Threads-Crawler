import 'server-only';
import { mediaSignature } from '../sign';
import { IG_CAPTION_LIMIT, IG_CAROUSEL_MAX, IG_STORY_MAX, type Post, type PostContent, type StoryStatus } from '../types';
import { env } from './env';
import { containerStatus, createContainer, getToken, permalinkOf, publishContainer } from './instagram';
import { readContent, saveContent } from './sheets';

/**
 * Instagram cross-posting, stored as a small state machine in CONTENT.IG_STATE and advanced by
 * polling (the admin page every few seconds, or the auto-poster). Feed post and story frames are
 * independent: one failing does not stop the other.
 */
interface FeedState {
  stage: 'items' | 'container' | 'done' | 'error';
  items: string[];
  container: string | null;
  error: string;
}
interface StoryState {
  containers: string[];
  published: number;
  failed: number;
  done: boolean;
  error: string;
}
interface IgState {
  feed: FeedState | null;
  story: StoryState | null;
  caption: string;
  startedAt: number;
  /** IG status before this run, kept when only a story is posted. */
  prevStatus?: PostContent['igStatus'];
}

const LINK_TTL_MS = 3 * 3600 * 1000;
const TIMEOUT_MS = 20 * 60 * 1000;

async function link(origin: string, driveId: string, kind: 'image' | 'video', variant: 'feed' | 'story'): Promise<string> {
  const exp = Date.now() + LINK_TTL_MS;
  if (kind === 'video') {
    const sig = await mediaSignature(env().sessionSecret, driveId, exp);
    return `${origin}/m/${driveId}/${exp}/${sig}/video.mp4`;
  }
  const sig = await mediaSignature(env().sessionSecret, `${driveId}:${variant}`, exp);
  return `${origin}/mi/${driveId}/${exp}/${sig}/${variant}.jpg`;
}

/** Caption for Instagram: the post caption plus the product tags as hashtags (Instagram has no topic tag). */
export function instagramCaption(caption: string, content: PostContent | null): string {
  const existing = new Set((caption.match(/#[\p{L}\p{N}_]+/gu) ?? []).map((t) => t.toLowerCase()));
  const tags = [content?.topicTag ?? '', ...(content?.tags ?? [])]
    .map((t) => `#${t.replace(/[^\p{L}\p{N}_]/gu, '')}`)
    .filter((t) => t.length > 2 && !existing.has(t.toLowerCase()))
    .slice(0, 10);
  const text = tags.length > 0 ? `${caption.trim()}\n\n${[...new Set(tags)].join(' ')}` : caption.trim();
  return text.slice(0, IG_CAPTION_LIMIT);
}

export interface IgStartOptions {
  post: Post;
  caption: string;
  driveIds: string[];
  origin: string;
  feed: boolean;
  story: boolean;
  force?: boolean;
}

function parse(text: string): IgState | null {
  try {
    const s = JSON.parse(text) as IgState;
    return s && typeof s.startedAt === 'number' ? s : null;
  } catch {
    return null;
  }
}

export async function startInstagram(o: IgStartOptions): Promise<PostContent> {
  if (!o.feed && !o.story) throw new Error('Chọn ít nhất bài đăng hoặc story.');
  if (/^https?:\/\/(localhost|127\.|\[::1\])/i.test(o.origin)) {
    throw new Error('Instagram cần tải ảnh từ địa chỉ công khai – hãy đăng từ bản web trên Vercel.');
  }
  const current = await readContent(o.post.postId);
  if (current.igStatus === 'PROCESSING') {
    const st = parse(current.igState);
    if (st && Date.now() - st.startedAt < TIMEOUT_MS) throw new Error('Bài này đang được đăng lên Instagram, vui lòng chờ.');
  }
  if (current.igStatus === 'PUBLISHED' && !o.force) throw new Error('Bài này đã được đăng lên Instagram rồi.');

  const byId = new Map(o.post.media.filter((m) => m.driveId).map((m) => [m.driveId as string, m]));
  const chosen = o.driveIds.map((id) => byId.get(id)).filter((m) => m !== undefined);
  if (chosen.length === 0) throw new Error('Instagram cần ít nhất 1 ảnh/video.');

  const { token, userId } = await getToken();
  const caption = instagramCaption(o.caption, current);
  const state: IgState = {
    feed: null,
    story: null,
    caption,
    startedAt: Date.now(),
    prevStatus: current.igStatus === 'PROCESSING' ? '' : current.igStatus,
  };
  const errors: string[] = [];

  if (o.feed) {
    // Instagram does not allow Reels inside a carousel, so a product with a video is posted as a Reel
    // (its first video) instead of a photo post.
    const video = chosen.find((m) => m.kind === 'video');
    const items = video ? [video] : chosen.slice(0, IG_CAROUSEL_MAX);
    const feed: FeedState = { stage: 'container', items: [], container: null, error: '' };
    try {
      if (items.length === 1) {
        const m = items[0]!;
        const url = await link(o.origin, m.driveId as string, m.kind, 'feed');
        feed.container = await createContainer(
          token,
          userId,
          m.kind === 'video' ? { media_type: 'REELS', video_url: url, caption, share_to_feed: 'true' } : { image_url: url, caption },
        );
      } else {
        feed.stage = 'items';
        for (const m of items) {
          const url = await link(o.origin, m.driveId as string, m.kind, 'feed');
          feed.items.push(await createContainer(token, userId, { is_carousel_item: 'true', image_url: url }));
        }
      }
    } catch (err) {
      feed.stage = 'error';
      feed.error = `Bài đăng: ${(err as Error).message}`;
      errors.push(feed.error);
    }
    state.feed = feed;
  }

  if (o.story) {
    // Story frames: the first photos (videos may be longer than the 60s story limit).
    const photos = chosen.filter((m) => m.kind === 'image').slice(0, IG_STORY_MAX);
    const frames = photos.length > 0 ? photos : chosen.slice(0, 1);
    const story: StoryState = { containers: [], published: 0, failed: 0, done: false, error: '' };
    for (const m of frames) {
      try {
        const url = await link(o.origin, m.driveId as string, m.kind, 'story');
        story.containers.push(
          await createContainer(token, userId, m.kind === 'video' ? { media_type: 'STORIES', video_url: url } : { media_type: 'STORIES', image_url: url }),
        );
      } catch (err) {
        story.failed++;
        story.error = `Story: ${(err as Error).message}`;
      }
    }
    if (story.containers.length === 0) {
      story.done = true;
      errors.push(story.error);
    }
    state.story = story;
  }

  const saved = await saveContent(o.post.postId, {
    igStatus: 'PROCESSING',
    igState: JSON.stringify(state),
    igError: errors.join(' · '),
    igStory: o.story ? 'PROCESSING' : current.igStory,
  });
  return finishIfDone(o.post.postId, state, saved);
}

function storyResult(s: StoryState): StoryStatus {
  if (s.published > 0 && s.failed === 0) return 'PUBLISHED';
  if (s.published > 0) return 'PARTIAL';
  return 'ERROR';
}

/** Saves the final result once neither the feed post nor the story still has work to do. */
async function finishIfDone(postId: string, state: IgState, content: PostContent, permalink?: string): Promise<PostContent> {
  const feedBusy = state.feed !== null && (state.feed.stage === 'items' || state.feed.stage === 'container');
  const storyBusy = state.story !== null && !state.story.done;
  if (feedBusy || storyBusy) return content;
  const feedOk = state.feed?.stage === 'done';
  const storyStatus = state.story ? storyResult(state.story) : content.igStory;
  const errors = [state.feed?.error, state.story?.error].filter(Boolean).join(' · ');
  const anyOk = feedOk || storyStatus === 'PUBLISHED' || storyStatus === 'PARTIAL';
  return saveContent(postId, {
    igStatus: state.feed ? (feedOk ? 'PUBLISHED' : 'ERROR') : state.prevStatus === 'PUBLISHED' || anyOk ? 'PUBLISHED' : 'ERROR',
    igState: '',
    igStory: storyStatus,
    igError: errors,
    ...(state.story && (storyStatus === 'PUBLISHED' || storyStatus === 'PARTIAL') ? { igStoryAt: new Date().toISOString() } : {}),
    ...(feedOk ? { igPublishedAt: new Date().toISOString(), igPermalink: permalink ?? content.igPermalink } : {}),
    ...(!state.feed && anyOk ? { igPublishedAt: new Date().toISOString() } : {}),
  });
}

/** Advances the Instagram state machine one step. Safe to call repeatedly. */
export async function pollInstagram(postId: string): Promise<PostContent> {
  const content = await readContent(postId);
  if (content.igStatus !== 'PROCESSING') return content;
  const state = parse(content.igState);
  if (!state) return saveContent(postId, { igStatus: 'ERROR', igState: '', igError: 'Trạng thái đăng Instagram không hợp lệ, hãy đăng lại.' });

  const timedOut = Date.now() - state.startedAt > TIMEOUT_MS;
  const { token, userId } = await getToken();
  let permalink: string | undefined;

  const feed = state.feed;
  if (feed && (feed.stage === 'items' || feed.stage === 'container')) {
    const fail = (msg: string) => {
      feed.stage = 'error';
      feed.error = `Bài đăng: ${msg}`;
    };
    try {
      if (timedOut) fail('Instagram xử lý quá lâu (quá 20 phút)');
      else if (feed.stage === 'items') {
        const statuses = await Promise.all(feed.items.map((id) => containerStatus(token, id)));
        const bad = statuses.find((s) => s.status === 'ERROR' || s.status === 'EXPIRED');
        if (bad) fail(`Instagram không xử lý được ảnh/video: ${bad.error || bad.status}`);
        else if (statuses.every((s) => s.status === 'FINISHED')) {
          feed.container = await createContainer(token, userId, { media_type: 'CAROUSEL', children: feed.items.join(','), caption: state.caption });
          feed.stage = 'container';
        }
      } else if (feed.container) {
        const st = await containerStatus(token, feed.container);
        if (st.status === 'ERROR' || st.status === 'EXPIRED') fail(st.error || st.status);
        else if (st.status === 'FINISHED' || st.status === 'PUBLISHED') {
          const mediaId = await publishContainer(token, userId, feed.container);
          permalink = await permalinkOf(token, mediaId);
          feed.stage = 'done';
        }
      } else fail('Thiếu mã bài trên Instagram');
    } catch (err) {
      fail((err as Error).message);
    }
  }

  const story = state.story;
  if (story && !story.done) {
    // Publish frames in order; each must finish processing first.
    while (story.published + story.failed < story.containers.length) {
      const id = story.containers[story.published + story.failed]!;
      try {
        const st = await containerStatus(token, id);
        if (st.status === 'ERROR' || st.status === 'EXPIRED') {
          story.failed++;
          story.error = `Story: ${st.error || st.status}`;
          continue;
        }
        if (st.status !== 'FINISHED' && st.status !== 'PUBLISHED') {
          if (timedOut) {
            story.failed++;
            story.error = 'Story: Instagram xử lý quá lâu';
            continue;
          }
          break;
        }
        await publishContainer(token, userId, id);
        story.published++;
      } catch (err) {
        story.failed++;
        story.error = `Story: ${(err as Error).message}`;
      }
    }
    if (story.published + story.failed >= story.containers.length) story.done = true;
  }

  const saved = await saveContent(postId, { igState: JSON.stringify(state) });
  return finishIfDone(postId, state, saved, permalink);
}
