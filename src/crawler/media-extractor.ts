import { RAW_MEDIA_TYPE } from '../config/constants.js';
import type { MediaItem, MediaKind, MediaType } from '../models/post.model.js';
import { getArray, getNumber, getRecord, getString, isRecord, type JsonRecord } from './json-helpers.js';

interface Variant {
  url: string;
  width: number;
  height: number;
}

function readVariants(list: unknown[]): Variant[] {
  const out: Variant[] = [];
  for (const c of list) {
    if (!isRecord(c)) continue;
    const url = getString(c, 'url');
    if (!url || !/^https?:\/\//.test(url)) continue;
    out.push({ url, width: getNumber(c, 'width') ?? 0, height: getNumber(c, 'height') ?? 0 });
  }
  return out;
}

/**
 * Picks the highest-resolution image. Threads also lists square/cropped renditions;
 * those are only used when no candidate keeps the original aspect ratio.
 */
export function pickBestImage(raw: JsonRecord): Variant | undefined {
  const candidates = readVariants(getArray(getRecord(raw, 'image_versions2') ?? {}, 'candidates'));
  if (candidates.length === 0) return undefined;
  const ow = getNumber(raw, 'original_width');
  const oh = getNumber(raw, 'original_height');
  const ratio = ow && oh ? ow / oh : undefined;
  const sameAspect = ratio
    ? candidates.filter((c) => c.width > 0 && c.height > 0 && Math.abs(c.width / c.height - ratio) / ratio < 0.02)
    : [];
  const pool = sameAspect.length > 0 ? sameAspect : candidates;
  return pool.reduce((best, c) => (c.width * c.height > best.width * best.height ? c : best));
}

/** Picks the highest-resolution direct video URL. Never falls back to a thumbnail. */
export function pickBestVideo(raw: JsonRecord): Variant | undefined {
  const versions = readVariants(getArray(raw, 'video_versions'));
  if (versions.length === 0) return undefined;
  return versions.reduce((best, v) => (v.width * v.height > best.width * best.height ? v : best));
}

/** Decides whether a single (non-carousel) media node is an image, a video, or has no media. */
function kindOf(raw: JsonRecord): MediaKind | undefined {
  const type = getNumber(raw, 'media_type');
  if (type === RAW_MEDIA_TYPE.VIDEO) return 'VIDEO';
  if (type === RAW_MEDIA_TYPE.IMAGE) return 'IMAGE';
  if (type === RAW_MEDIA_TYPE.TEXT) return undefined;
  // Unknown type: infer from what is present.
  if (getArray(raw, 'video_versions').length > 0) return 'VIDEO';
  if (pickBestImage(raw)) return 'IMAGE';
  return undefined;
}

function toItem(raw: JsonRecord, kind: MediaKind, index: number): MediaItem {
  const v = kind === 'VIDEO' ? pickBestVideo(raw) : pickBestImage(raw);
  return {
    index,
    kind,
    url: v?.url ?? null,
    width: v?.width || getNumber(raw, 'original_width') || null,
    height: v?.height || getNumber(raw, 'original_height') || null,
  };
}

/** All media of a post, in display order. */
export function extractMedia(rawPost: JsonRecord): MediaItem[] {
  const carousel = getArray(rawPost, 'carousel_media').filter(isRecord);
  if (carousel.length > 0 || getNumber(rawPost, 'media_type') === RAW_MEDIA_TYPE.CAROUSEL) {
    const items: MediaItem[] = [];
    for (const child of carousel) {
      const kind = kindOf(child);
      if (kind) items.push(toItem(child, kind, items.length));
    }
    return items;
  }
  const kind = kindOf(rawPost);
  return kind ? [toItem(rawPost, kind, 0)] : [];
}

export function classifyMediaType(media: Pick<MediaItem, 'kind'>[]): MediaType {
  if (media.length === 0) return 'TEXT';
  const hasVideo = media.some((m) => m.kind === 'VIDEO');
  const hasImage = media.some((m) => m.kind === 'IMAGE');
  if (hasVideo && hasImage) return 'MIXED';
  return hasVideo ? 'VIDEO' : 'IMAGE';
}

/** Convenience for diagnostics: id of a media node (for logging). */
export function mediaNodeId(raw: JsonRecord): string | undefined {
  return getString(raw, 'pk') ?? getString(raw, 'id');
}
