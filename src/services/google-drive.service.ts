import type { Readable } from 'node:stream';
import { google, type drive_v3 } from 'googleapis';
import { DRIVE } from '../config/constants.js';
import { isTransientError, retry } from '../utils/retry.js';
import { errorMessage, logger } from '../utils/logger.js';
import type { GoogleAuthClient } from './google-auth.js';

export interface DriveFile {
  id: string;
  name: string;
  url: string;
}

/** Minimal Drive surface the media storage needs (lets tests use an in-memory fake). */
export interface DriveStore {
  ensureFolderPath(names: string[]): Promise<string>;
  listFiles(folderId: string): Promise<Map<string, DriveFile>>;
  uploadFile(folderId: string, name: string, mimeType: string, body: Readable): Promise<DriveFile>;
}

/** Escapes a value for use inside a Drive query string literal. */
export function escapeDriveQuery(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

export function driveFileUrl(id: string): string {
  return `https://drive.google.com/file/d/${id}/view`;
}

export class GoogleDriveService implements DriveStore {
  private readonly api: drive_v3.Drive;
  private readonly folderCache = new Map<string, string>();

  constructor(
    auth: GoogleAuthClient,
    private readonly parentFolderId: string,
  ) {
    this.api = google.drive({ version: 'v3', auth });
  }

  private call<T>(label: string, fn: () => Promise<T>): Promise<T> {
    return retry(() => fn(), {
      retries: 5,
      baseDelayMs: 2_000,
      maxDelayMs: 60_000,
      shouldRetry: (err) => isTransientError(err),
      onRetry: (err, attempt, delay) =>
        logger.warn({ attempt, delayMs: delay, err: errorMessage(err) }, `Google Drive ${label} failed, retrying`),
    });
  }

  /** Checks access to the configured parent folder and reports whether it lives in a Shared Drive. */
  async checkAccess(): Promise<{ name: string; sharedDrive: boolean; canAddChildren: boolean }> {
    const res = await this.call('get parent folder', () =>
      this.api.files.get({
        fileId: this.parentFolderId,
        fields: 'id,name,mimeType,driveId,capabilities(canAddChildren)',
        supportsAllDrives: true,
      }),
    );
    if (res.data.mimeType !== DRIVE.folderMimeType) throw new Error('GOOGLE_DRIVE_FOLDER_ID is not a folder');
    return {
      name: res.data.name ?? '',
      sharedDrive: Boolean(res.data.driveId),
      canAddChildren: Boolean(res.data.capabilities?.canAddChildren),
    };
  }

  private async findOrCreateFolder(name: string, parentId: string): Promise<string> {
    const cacheKey = `${parentId}/${name}`;
    const cached = this.folderCache.get(cacheKey);
    if (cached) return cached;

    const q = `name = '${escapeDriveQuery(name)}' and '${escapeDriveQuery(parentId)}' in parents and mimeType = '${DRIVE.folderMimeType}' and trashed = false`;
    const found = await this.call('find folder', () =>
      this.api.files.list({
        q,
        fields: 'files(id,name)',
        pageSize: 10,
        supportsAllDrives: true,
        includeItemsFromAllDrives: true,
      }),
    );
    let id = found.data.files?.[0]?.id ?? undefined;
    if (!id) {
      const created = await this.call('create folder', () =>
        this.api.files.create({
          requestBody: { name, mimeType: DRIVE.folderMimeType, parents: [parentId] },
          fields: 'id',
          supportsAllDrives: true,
        }),
      );
      id = created.data.id ?? undefined;
      if (!id) throw new Error(`Drive did not return an id for folder ${name}`);
    }
    this.folderCache.set(cacheKey, id);
    return id;
  }

  /** Ensures ThreadsCrawler/<names...> exists under the configured parent and returns the last folder's id. */
  async ensureFolderPath(names: string[]): Promise<string> {
    let parent = await this.findOrCreateFolder(DRIVE.rootFolderName, this.parentFolderId);
    for (const name of names) parent = await this.findOrCreateFolder(name, parent);
    return parent;
  }

  async listFiles(folderId: string): Promise<Map<string, DriveFile>> {
    const out = new Map<string, DriveFile>();
    let pageToken: string | undefined;
    do {
      const res = await this.call('list files', () =>
        this.api.files.list({
          q: `'${escapeDriveQuery(folderId)}' in parents and trashed = false and mimeType != '${DRIVE.folderMimeType}'`,
          fields: 'nextPageToken, files(id,name,size)',
          pageSize: 1000,
          supportsAllDrives: true,
          includeItemsFromAllDrives: true,
          ...(pageToken ? { pageToken } : {}),
        }),
      );
      for (const f of res.data.files ?? []) {
        // Ignore zero-byte leftovers of interrupted uploads so they get replaced.
        if (f.id && f.name && f.size !== '0') out.set(f.name, { id: f.id, name: f.name, url: driveFileUrl(f.id) });
      }
      pageToken = res.data.nextPageToken ?? undefined;
    } while (pageToken);
    return out;
  }

  /** Uploads a stream. Not retried here: a consumed stream cannot be replayed (the caller retries download+upload). */
  async uploadFile(folderId: string, name: string, mimeType: string, body: Readable): Promise<DriveFile> {
    const res = await this.api.files.create({
      requestBody: { name, parents: [folderId] },
      media: { mimeType, body },
      fields: 'id,name',
      supportsAllDrives: true,
    });
    const id = res.data.id;
    if (!id) throw new Error(`Drive did not return an id for ${name}`);
    return { id, name, url: driveFileUrl(id) };
  }

  async deleteFile(fileId: string): Promise<void> {
    await this.call('delete file', () => this.api.files.delete({ fileId, supportsAllDrives: true }));
  }
}
