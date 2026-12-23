'use client';

import { ArrowLeft, ImagePlus, Plus, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { api } from '@/lib/format';
import { MANUAL_MEDIA_MAX } from '@/lib/types';
import { useToast } from './toast';
import { Button, Card } from './ui';

/** Threads and Instagram show at most 1440 px; this also keeps uploads below Vercel's 4.5 MB limit. */
const MAX_SIDE = 1440;

async function toJpeg(file: File): Promise<Blob> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error(`Không đọc được ảnh "${file.name}" – hãy dùng JPG, PNG hoặc WebP`);
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Trình duyệt không hỗ trợ xử lý ảnh');
  ctx.fillStyle = '#fff'; // transparent PNGs would otherwise turn black
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
  if (!blob) throw new Error(`Không xử lý được ảnh "${file.name}"`);
  return blob;
}

interface Photo {
  file: File;
  preview: string;
  /** Set once stored on Drive, so retrying after an error does not upload it twice. */
  driveId?: string;
}

const INPUT = 'mt-1 w-full rounded-lg border border-line px-3 text-sm outline-none focus:border-brand-500';

export function ProductForm({ categories }: { categories: string[] }) {
  const toast = useToast();
  const router = useRouter();
  const [form, setForm] = useState({ productName: '', price: '', category: '', caption: '' });
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [progress, setProgress] = useState('');
  const previews = useRef<string[]>([]);

  useEffect(() => () => previews.current.forEach((u) => URL.revokeObjectURL(u)), []);

  function addPhotos(files: FileList | null) {
    const images = [...(files ?? [])].filter((f) => f.type.startsWith('image/'));
    const room = MANUAL_MEDIA_MAX - photos.length;
    if (images.length > room) toast(`Tối đa ${MANUAL_MEDIA_MAX} ảnh mỗi sản phẩm`, 'error');
    const added = images.slice(0, Math.max(0, room)).map((file) => ({ file, preview: URL.createObjectURL(file) }));
    previews.current.push(...added.map((p) => p.preview));
    setPhotos((list) => [...list, ...added]);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (progress) return;
    try {
      const uploaded = [...photos];
      for (const [i, photo] of uploaded.entries()) {
        if (photo.driveId) continue;
        setProgress(`Đang tải ảnh ${i + 1}/${uploaded.length}…`);
        const { driveId } = await api<{ driveId: string }>('/api/uploads', {
          method: 'POST',
          headers: { 'Content-Type': 'image/jpeg' },
          body: await toJpeg(photo.file),
        });
        uploaded[i] = { ...photo, driveId };
        setPhotos([...uploaded]);
      }
      setProgress('Đang lưu…');
      const { postId } = await api<{ postId: string }>('/api/posts', {
        method: 'POST',
        body: JSON.stringify({ ...form, driveIds: uploaded.map((p) => p.driveId) }),
      });
      toast('Đã thêm sản phẩm');
      router.push(`/posts/${postId}`);
    } catch (err) {
      toast((err as Error).message, 'error');
      setProgress('');
    }
  }

  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value }));

  return (
    <form onSubmit={submit} className="mx-auto max-w-2xl space-y-5">
      <Link href="/" className="inline-flex items-center gap-1.5 text-sm text-ink-soft hover:text-ink">
        <ArrowLeft className="size-4" /> Kho bài đăng
      </Link>
      <div>
        <h1 className="text-xl font-semibold md:text-2xl tracking-tight">Thêm sản phẩm</h1>
        <p className="mt-1 text-sm text-ink-soft">
          Sản phẩm sẽ vào kho và hàng đợi tự đăng như bài cào về. Có ảnh thì sản phẩm hiện trên trang shop.
        </p>
      </div>
      <Card className="space-y-4 p-4 sm:p-5">
        <Field label="Tên sản phẩm *">
          <input required maxLength={200} value={form.productName} onChange={set('productName')} className={`${INPUT} h-11 md:h-10`} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Giá">
            <input maxLength={80} placeholder="Ví dụ: 280k" value={form.price} onChange={set('price')} className={`${INPUT} h-11 md:h-10`} />
          </Field>
          <Field label="Danh mục">
            <input maxLength={80} list="categories" value={form.category} onChange={set('category')} className={`${INPUT} h-11 md:h-10`} />
            <datalist id="categories">
              {categories.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </Field>
        </div>
        <Field label="Caption">
          <textarea rows={6} maxLength={5000} value={form.caption} onChange={set('caption')} className={`${INPUT} py-2 leading-relaxed`} />
        </Field>
        <div>
          <div className="text-xs font-medium uppercase tracking-wide text-ink-faint">
            Ảnh ({photos.length}/{MANUAL_MEDIA_MAX})
          </div>
          <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-5">
            {photos.map((p) => (
              <div key={p.preview} className="relative aspect-square overflow-hidden rounded-lg border border-line">
                <img src={p.preview} alt={p.file.name} className="size-full object-cover" />
                <button
                  type="button"
                  aria-label={`Bỏ ảnh ${p.file.name}`}
                  disabled={progress !== ''}
                  onClick={() => setPhotos((list) => list.filter((x) => x !== p))}
                  className="absolute right-1 top-1 grid size-8 place-items-center md:size-6 rounded-full bg-black/60 text-white hover:bg-black"
                >
                  <X className="size-3.5" />
                </button>
              </div>
            ))}
            {photos.length < MANUAL_MEDIA_MAX && (
              <label className="grid aspect-square cursor-pointer place-items-center rounded-lg border border-dashed border-line text-ink-faint hover:border-brand-500 hover:text-brand-600">
                <ImagePlus className="size-6" />
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  aria-label="Chọn ảnh"
                  className="sr-only"
                  disabled={progress !== ''}
                  onChange={(e) => {
                    addPhotos(e.target.files);
                    e.target.value = '';
                  }}
                />
              </label>
            )}
          </div>
        </div>
      </Card>
      <div className="max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:z-40 max-md:border-t max-md:border-line max-md:bg-surface/95 max-md:px-4 max-md:pb-[calc(0.75rem+env(safe-area-inset-bottom))] max-md:pt-3 max-md:backdrop-blur-md">
        <Button type="submit" variant="primary" loading={progress !== ''} className="w-full max-md:h-12">
          {!progress && <Plus className="size-4" />} {progress || 'Thêm sản phẩm'}
        </Button>
      </div>
    </form>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="text-xs font-medium uppercase tracking-wide text-ink-faint">{label}</span>
      {children}
    </label>
  );
}
