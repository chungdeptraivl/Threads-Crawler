import { Readable } from 'node:stream';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';
import { MEDIA_DOWNLOAD } from '../config/constants.js';
import type { MediaItem } from '../models/post.model.js';
import { isTransientError, retry } from '../utils/retry.js';
import { errorMessage, logger } from '../utils/logger.js';
import type { DriveFile, DriveStore } from './google-drive.service.js';

export interface DownloadedMedia {
  body: Readable;
  contentType: string;
}

export type MediaDownloader = (url: string) => Promise<DownloadedMedia>;

export interface StoreMediaResult {
  /** Drive URL per media index ('' where storing failed). */
  driveUrls: string[];
  errors: string[];
  uploaded: number;
  reused: number;
}

class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Default downloader: streams the CDN response; no disk usage. */
export const fetchDownloader: MediaDownloader = async (url) => {
  const res = await fetch(url, { signal: AbortSignal.timeout(MEDIA_DOWNLOAD.timeoutMs), redirect: 'follow' });
  if (!res.ok || !res.body) {
    // 403/410 from the CDN usually means the signed URL expired; the next crawl refreshes it.
    throw new HttpError(res.status, `HTTP ${res.status} while downloading media`);
  }
  const length = Number(res.headers.get('content-length') ?? '0');
  if (length > MEDIA_DOWNLOAD.maxBytes) {
    await res.body.cancel();
    throw new Error(`Media is too large (${length} bytes)`);
  }
  return {
    body: Readable.fromWeb(res.body as unknown as WebReadableStream<Uint8Array>),
    contentType: res.headers.get('content-type')?.split(';')[0]?.trim() || 'application/octet-stream',
  };
};

const EXT_BY_MIME: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'image/gif': 'gif',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/webm': 'webm',
};

/** File extension guessed from the URL path, falling back to the media kind. */
export function guessExtension(item: Pick<MediaItem, 'kind' | 'url'>): string {
  if (item.url) {
    try {
      const m = /\.([a-z0-9]{2,5})$/i.exec(new URL(item.url).pathname);
      if (m?.[1]) {
        const ext = m[1].toLowerCase();
        if (Object.values(EXT_BY_MIME).includes(ext) || ext === 'jpeg') return ext === 'jpeg' ? 'jpg' : ext;
      }
    } catch {
      // ignore malformed URL
    }
  }
  return item.kind === 'VIDEO' ? 'mp4' : 'jpg';
}

/** Stable, readable file stem: image_001, video_002 … (position in the post, 1-based). */
export function mediaFileStem(item: Pick<MediaItem, 'kind' | 'index'>): string {
  return `${item.kind.toLowerCase()}_${String(item.index + 1).padStart(3, '0')}`;
}

function stemOf(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot > 0 ? fileName.slice(0, dot) : fileName;
}

/** Folder-safe name (Drive allows most characters, but keep names predictable). */
export function safeFolderName(name: string): string {
  return name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 120) || '_';
}

export class MediaStorageService {
  constructor(
    private readonly drive: DriveStore,
    private readonly download: MediaDownloader = fetchDownloader,
  ) {}

  /**
   * Stores every media item of a post in ThreadsCrawler/<page>/<postId>/.
   * Files that already exist (same stem) are reused, never uploaded twice.
   */
  async storePostMedia(pageUsername: string, postId: string, media: MediaItem[]): Promise<StoreMediaResult> {
    const result: StoreMediaResult = { driveUrls: media.map(() => ''), errors: [], uploaded: 0, reused: 0 };
    if (media.length === 0) return result;

    const folderId = await this.drive.ensureFolderPath([safeFolderName(pageUsername), safeFolderName(postId)]);
    const existing = new Map<string, DriveFile>();
    for (const f of (await this.drive.listFiles(folderId)).values()) existing.set(stemOf(f.name), f);

    for (const item of media) {
      const stem = mediaFileStem(item);
      const label = `${item.kind} #${item.index + 1}`;
      const already = existing.get(stem);
      if (already) {
        result.driveUrls[item.index] = already.url;
        result.reused++;
        continue;
      }
      if (!item.url) {
        result.errors.push(`${label}: Threads did not provide a direct URL`);
        continue;
      }
      const url = item.url;
      try {
        const file = await retry(
          async () => {
            const dl = await this.download(url);
            const ext = EXT_BY_MIME[dl.contentType] ?? guessExtension(item);
            return this.drive.uploadFile(folderId, `${stem}.${ext}`, dl.contentType, dl.body);
          },
          {
            retries: 3,
            baseDelayMs: 2_000,
            maxDelayMs: 30_000,
            shouldRetry: (err) => isTransientError(err),
            onRetry: (err, attempt) => logger.warn({ postId, media: label, attempt, err: errorMessage(err) }, 'Media transfer failed, retrying'),
          },
        );
        result.driveUrls[item.index] = file.url;
        result.uploaded++;
      } catch (err) {
        result.errors.push(`${label}: ${errorMessage(err)}`);
      }
    }
    return result;
  }
}
