import { Readable } from 'node:stream';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  postRecordToRow,
  recordIdentity,
  rowToPageConfig,
  rowToPostRecord,
  startRowOfRange,
  truncateCell,
} from '../src/services/google-sheets.service.js';
import { MediaStorageService, guessExtension, mediaFileStem, safeFolderName } from '../src/services/media-storage.service.js';
import type { DriveFile, DriveStore } from '../src/services/google-drive.service.js';
import { escapeDriveQuery } from '../src/services/google-drive.service.js';
import type { MediaItem, PostRecord } from '../src/models/post.model.js';
import { silenceLogger } from '../src/utils/logger.js';

beforeAll(() => silenceLogger());

const rec: PostRecord = {
  postId: '4057105416572595103',
  pageUsername: 'oaao.studio',
  authorUsername: 'oaao.studio',
  postUrl: 'https://www.threads.com/@oaao.studio/post/DhNu-GDH2uf',
  caption: '=Line 1 🫠\nLine 2',
  mediaType: 'MIXED',
  mediaCount: 2,
  mediaUrls: ['https://cdn.test/a.jpg', 'https://cdn.test/b.mp4'],
  driveMediaUrls: ['https://drive.google.com/file/d/1/view', ''],
  postedAt: '2026-12-21T14:51:16.000Z',
  crawledAt: '2026-12-22T00:00:00.000Z',
  crawlStatus: 'MEDIA_ERROR',
  errorMessage: 'VIDEO #2: HTTP 403',
};

describe('POSTS row mapping', () => {
  it('round-trips a record through a sheet row (13 columns A–M)', () => {
    const row = postRecordToRow(rec);
    expect(row).toHaveLength(13);
    expect(row[7]).toBe(JSON.stringify(rec.mediaUrls));
    expect(rowToPostRecord(row)).toEqual(rec);
  });

  it('tolerates short rows, numbers and hand-edited URL lists', () => {
    const r = rowToPostRecord(['123', 'p', '', '', '', 'IMAGE', 2, 'https://a.test/1\nhttps://a.test/2']);
    expect(r).toMatchObject({ postId: '123', mediaCount: 2, mediaUrls: ['https://a.test/1', 'https://a.test/2'], crawlStatus: '', driveMediaUrls: [] });
  });

  it('truncates oversized cells', () => {
    expect(truncateCell('x'.repeat(60_000)).length).toBeLessThan(50_000);
  });

  it('parses the start row of an append range', () => {
    expect(startRowOfRange("POSTS!A12:M14")).toBe(12);
    expect(startRowOfRange("'POSTS'!A2:M2")).toBe(2);
    expect(startRowOfRange('')).toBeNull();
  });

  it('identifies rows by id, or by normalised URL', () => {
    expect(recordIdentity({ postId: '1', postUrl: 'x' })).toBe('id:1');
    expect(recordIdentity({ postId: '', postUrl: 'https://threads.net/@A/post/AbCdE1/' })).toBe('url:https://www.threads.com/@a/post/AbCdE1');
  });
});

describe('CONFIG row mapping', () => {
  it('normalises URLs and defaults the status', () => {
    expect(rowToPageConfig(['https://threads.net/@Shop/'], 2)).toMatchObject({
      pageUrl: 'https://www.threads.com/@shop',
      username: 'shop',
      status: 'ACTIVE',
      rowNumber: 2,
    });
    expect(rowToPageConfig(['@shop', '', 'inactive'], 3)!.status).toBe('INACTIVE');
    expect(rowToPageConfig(['@shop', '', 'paused'], 3)!.status).toBe('INACTIVE');
    expect(rowToPageConfig([''], 4)).toBeNull();
  });
});

class FakeDrive implements DriveStore {
  files = new Map<string, Map<string, DriveFile>>();
  uploads: string[] = [];
  async ensureFolderPath(names: string[]): Promise<string> {
    const id = names.join('/');
    if (!this.files.has(id)) this.files.set(id, new Map());
    return id;
  }
  async listFiles(folderId: string): Promise<Map<string, DriveFile>> {
    return new Map(this.files.get(folderId));
  }
  async uploadFile(folderId: string, name: string, _mime: string, body: Readable): Promise<DriveFile> {
    for await (const _chunk of body) {
      // consume the stream like the real upload does
    }
    const f = { id: `${folderId}/${name}`, name, url: `https://drive.test/${folderId}/${name}` };
    this.files.get(folderId)!.set(name, f);
    this.uploads.push(f.id);
    return f;
  }
}

const items: MediaItem[] = [
  { index: 0, kind: 'IMAGE', url: 'https://cdn.test/a.jpg?oh=1', width: 1, height: 1 },
  { index: 1, kind: 'VIDEO', url: 'https://cdn.test/b.mp4?oh=1', width: 1, height: 1 },
  { index: 2, kind: 'VIDEO', url: null, width: null, height: null },
];

describe('MediaStorageService', () => {
  it('uploads into page/post folders with readable names and reports missing URLs', async () => {
    const drive = new FakeDrive();
    const svc = new MediaStorageService(drive, async (url) => ({
      body: Readable.from([Buffer.from(url)]),
      contentType: url.includes('.mp4') ? 'video/mp4' : 'image/jpeg',
    }));
    const r = await svc.storePostMedia('oaao.studio', '42', items);
    expect(drive.uploads).toEqual(['oaao.studio/42/image_001.jpg', 'oaao.studio/42/video_002.mp4']);
    expect(r.driveUrls[0]).toContain('image_001.jpg');
    expect(r.driveUrls[2]).toBe('');
    expect(r.errors).toEqual(['VIDEO #3: Threads did not provide a direct URL']);
  });

  it('never uploads the same media twice', async () => {
    const drive = new FakeDrive();
    let downloads = 0;
    const svc = new MediaStorageService(drive, async () => {
      downloads++;
      return { body: Readable.from([Buffer.from('x')]), contentType: 'image/jpeg' };
    });
    await svc.storePostMedia('p', '1', items.slice(0, 2));
    const second = await svc.storePostMedia('p', '1', items.slice(0, 2));
    expect(downloads).toBe(2);
    expect(second.reused).toBe(2);
    expect(drive.uploads).toHaveLength(2);
  });

  it('records download failures (e.g. expired CDN URL) without throwing', async () => {
    const svc = new MediaStorageService(new FakeDrive(), async () => {
      throw Object.assign(new Error('HTTP 403 while downloading media'), { status: 403 });
    });
    const r = await svc.storePostMedia('p', '1', items.slice(0, 1));
    expect(r.errors[0]).toContain('HTTP 403');
    expect(r.driveUrls).toEqual(['']);
  });

  it('helpers', () => {
    expect(mediaFileStem({ kind: 'VIDEO', index: 9 })).toBe('video_010');
    expect(guessExtension({ kind: 'IMAGE', url: 'https://x.test/a.webp?x=1' })).toBe('webp');
    expect(guessExtension({ kind: 'VIDEO', url: 'https://x.test/a' })).toBe('mp4');
    expect(safeFolderName('a/b:c')).toBe('a_b_c');
    expect(escapeDriveQuery("it's")).toBe("it\\'s");
  });
});
