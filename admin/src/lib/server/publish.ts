import 'server-only';
import { mediaSignature } from '../sign';
import { THREADS_CAROUSEL_MAX, THREADS_TEXT_LIMIT, threadsTextLength, type Post, type PostContent } from '../types';
import { env } from './env';
import { appendPublishLog, readContent, saveContent } from './sheets';
import {
  containerStatus,
  createContainer,
  getToken,
  mediaParams,
  permalinkOf,
  publishContainer,
  type PublishMedia,
} from './threads';

/**
 * Publishing runs as a small state machine stored in CONTENT.PUBLISH_STATE, advanced by the
 * browser polling every few seconds. This keeps each request short (video processing on Threads
 * can take minutes) and survives page reloads.
 *
 *   items     → carousel item containers are processing
 *   container → the final (single or carousel) container is processing
 */
interface PublishState {
  stage: 'items' | 'container';
  items: string[];
  container: string | null;
  text: string;
  topicTag: string;
  startedAt: number;
  source?: 'AUTO' | 'MANUAL';
  slot?: string;
  pageUsername?: string;
}

const MEDIA_LINK_TTL_MS = 3 * 3600 * 1000;
const PUBLISH_TIMEOUT_MS = 20 * 60 * 1000;

async function publicMediaUrl(origin: string, driveId: string, kind: 'image' | 'video'): Promise<string> {
  const exp = Date.now() + MEDIA_LINK_TTL_MS;
  const sig = await mediaSignature(env().sessionSecret, driveId, exp);
  return `${origin}/m/${driveId}/${exp}/${sig}/${kind === 'video' ? 'video.mp4' : 'image.jpg'}`;
}

export interface StartOptions {
  post: Post;
  caption: string;
  topicTag: string;
  driveIds: string[];
  origin: string;
  force: boolean;
  source?: 'AUTO' | 'MANUAL';
  slot?: string;
}

async function log(postId: string, state: Partial<PublishState>, content: PostContent, status: 'PUBLISHED' | 'ERROR', message: string) {
  try {
    await appendPublishLog([
      {
        timestamp: new Date().toISOString(),
        postId,
        pageUsername: state.pageUsername ?? '',
        source: state.source ?? 'MANUAL',
        slot: state.slot ?? '',
        status,
        permalink: content.threadsPermalink,
        category: content.category,
        message,
      },
    ]);
  } catch {
    // History is best-effort; never fail a publish because the log could not be written.
  }
}

export async function startPublish(o: StartOptions): Promise<PostContent> {
  const caption = o.caption.trim();
  if (threadsTextLength(caption) > THREADS_TEXT_LIMIT) {
    throw new Error(`Caption dài quá ${THREADS_TEXT_LIMIT} ký tự (Threads giới hạn ${THREADS_TEXT_LIMIT}).`);
  }
  if (o.driveIds.length > THREADS_CAROUSEL_MAX) throw new Error(`Threads cho tối đa ${THREADS_CAROUSEL_MAX} ảnh/video mỗi bài.`);
  if (!caption && o.driveIds.length === 0) throw new Error('Bài đăng cần caption hoặc ít nhất 1 ảnh/video.');
  if (/^https?:\/\/(localhost|127\.|\[::1\])/i.test(o.origin)) {
    throw new Error('Threads cần tải ảnh từ một địa chỉ công khai – hãy đăng từ bản web trên Vercel, không phải localhost.');
  }

  const current = await readContent(o.post.postId);
  if (current.publishStatus === 'PROCESSING') {
    const state = parseState(current.publishState);
    if (state && Date.now() - state.startedAt < PUBLISH_TIMEOUT_MS) throw new Error('Bài này đang được đăng, vui lòng chờ.');
  }
  if (current.publishStatus === 'PUBLISHED' && !o.force) throw new Error('Bài này đã được đăng rồi.');

  const byId = new Map(o.post.media.filter((m) => m.driveId).map((m) => [m.driveId as string, m]));
  const media: PublishMedia[] = [];
  for (const id of o.driveIds) {
    const m = byId.get(id);
    if (!m) throw new Error('Ảnh/video được chọn không thuộc bài này hoặc chưa có trên Drive.');
    media.push({ kind: m.kind, url: await publicMediaUrl(o.origin, id, m.kind) });
  }

  const { token, userId } = await getToken();
  const tagParams: Record<string, string> = o.topicTag.trim() ? { topic_tag: o.topicTag.trim().slice(0, 50) } : {};
  const textParams: Record<string, string> = caption ? { text: caption } : {};
  const state: PublishState = {
    stage: 'container',
    items: [],
    container: null,
    text: caption,
    topicTag: o.topicTag,
    startedAt: Date.now(),
    source: o.source ?? 'MANUAL',
    slot: o.slot ?? '',
    pageUsername: o.post.pageUsername,
  };

  try {
    if (media.length === 0) {
      state.container = await createContainer(token, userId, { media_type: 'TEXT', ...textParams, ...tagParams });
    } else if (media.length === 1) {
      state.container = await createContainer(token, userId, { ...mediaParams(media[0] as PublishMedia), ...textParams, ...tagParams });
    } else {
      state.stage = 'items';
      for (const m of media) {
        state.items.push(await createContainer(token, userId, { ...mediaParams(m), is_carousel_item: 'true' }));
      }
    }
  } catch (err) {
    const message = `Tạo bài trên Threads thất bại: ${(err as Error).message}`;
    const saved = await saveContent(o.post.postId, { publishStatus: 'ERROR', publishState: '', publishError: message });
    await log(o.post.postId, state, saved, 'ERROR', message);
    return saved;
  }

  return saveContent(o.post.postId, {
    caption,
    topicTag: o.topicTag,
    publishMedia: o.driveIds,
    publishStatus: 'PROCESSING',
    publishState: JSON.stringify(state),
    publishError: '',
  });
}

function parseState(text: string): PublishState | null {
  try {
    const s = JSON.parse(text) as PublishState;
    return s && (s.stage === 'items' || s.stage === 'container') ? s : null;
  } catch {
    return null;
  }
}

/** Advances the publishing state machine one step. Safe to call repeatedly. */
export async function pollPublish(postId: string): Promise<PostContent> {
  const content = await readContent(postId);
  if (content.publishStatus !== 'PROCESSING') return content;
  const state = parseState(content.publishState);
  if (!state) return saveContent(postId, { publishStatus: 'ERROR', publishError: 'Trạng thái đăng bài không hợp lệ, hãy đăng lại.' });

  const fail = async (message: string) => {
    const saved = await saveContent(postId, { publishStatus: 'ERROR', publishState: '', publishError: message });
    await log(postId, state, saved, 'ERROR', message);
    return saved;
  };
  if (Date.now() - state.startedAt > PUBLISH_TIMEOUT_MS) return fail('Threads xử lý quá lâu (quá 20 phút). Hãy thử đăng lại.');

  const { token, userId } = await getToken();

  if (state.stage === 'items') {
    const statuses = await Promise.all(state.items.map((id) => containerStatus(token, id)));
    const bad = statuses.find((s) => s.status === 'ERROR' || s.status === 'EXPIRED');
    if (bad) return fail(`Threads không xử lý được ảnh/video: ${bad.error || bad.status}`);
    if (!statuses.every((s) => s.status === 'FINISHED')) return content;
    const tag: Record<string, string> = state.topicTag.trim() ? { topic_tag: state.topicTag.trim().slice(0, 50) } : {};
    try {
      state.container = await createContainer(token, userId, {
        media_type: 'CAROUSEL',
        children: state.items.join(','),
        ...(state.text ? { text: state.text } : {}),
        ...tag,
      });
    } catch (err) {
      return fail(`Tạo carousel thất bại: ${(err as Error).message}`);
    }
    state.stage = 'container';
    return saveContent(postId, { publishState: JSON.stringify(state) });
  }

  if (!state.container) return fail('Thiếu mã bài trên Threads, hãy đăng lại.');
  const status = await containerStatus(token, state.container);
  if (status.status === 'ERROR' || status.status === 'EXPIRED') return fail(`Threads báo lỗi: ${status.error || status.status}`);
  if (status.status === 'IN_PROGRESS') return content;

  let mediaId: string;
  try {
    // Re-publishing an already published container returns the same post id (no duplicate post).
    mediaId = await publishContainer(token, userId, state.container);
  } catch (err) {
    return fail(`Đăng bài thất bại: ${(err as Error).message}`);
  }
  const permalink = await permalinkOf(token, mediaId);
  const saved = await saveContent(postId, {
    publishStatus: 'PUBLISHED',
    publishState: '',
    threadsMediaId: mediaId,
    threadsPermalink: permalink,
    publishedAt: new Date().toISOString(),
    publishError: '',
  });
  await log(postId, state, saved, 'PUBLISHED', '');
  return saved;
}
