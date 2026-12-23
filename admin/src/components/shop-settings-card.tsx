'use client';

import { ExternalLink, Store } from 'lucide-react';
import { useState } from 'react';
import { api } from '@/lib/format';
import { useToast } from './toast';
import { Button, Card, CardHeader, CopyButton } from './ui';

interface Props {
  shopUrl: string;
  initial: { name: string; tagline: string; contact: string; hiddenCount: number };
}

export function ShopSettingsCard({ shopUrl, initial }: Props) {
  const toast = useToast();
  const [name, setName] = useState(initial.name);
  const [tagline, setTagline] = useState(initial.tagline);
  const [contact, setContact] = useState(initial.contact);
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    try {
      const { settings } = await api<{ settings: { name: string; tagline: string; contact: string } }>('/api/shop', {
        method: 'PATCH',
        body: JSON.stringify({ name, tagline, contact }),
      });
      setName(settings.name);
      setTagline(settings.tagline);
      setContact(settings.contact);
      toast('Đã lưu trang shop');
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  }

  const field = 'w-full rounded-xl border border-line bg-surface px-3.5 py-2.5 text-sm outline-none focus:border-ink/30';
  return (
    <Card>
      <CardHeader
        title="Trang shop cho khách"
        icon={<Store className="size-4" />}
        actions={
          <a href={shopUrl} target="_blank" rel="noreferrer" className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap py-2 text-sm font-medium text-brand-700 hover:underline">
            Mở<span className="max-sm:hidden"> trang shop</span> <ExternalLink className="size-3.5" />
          </a>
        }
      />
      <div className="space-y-4 p-5">
        <div className="flex items-center gap-2 rounded-xl bg-canvas px-3.5 py-2.5 text-sm">
          <span className="min-w-0 flex-1 truncate font-medium">{shopUrl}</span>
          <CopyButton text={shopUrl} label="Copy link" />
        </div>
        <p className="text-sm text-ink-soft">
          Gửi link này cho khách hoặc gắn vào bio Threads. Sản phẩm tự cập nhật từ các bài đã được AI phân tích (khoảng 5 phút một lần).
          {initial.hiddenCount > 0 && ` Đang ẩn ${initial.hiddenCount} sản phẩm – bấm “Hiện” trong trang chi tiết bài để hiện lại.`}
        </p>
        <label className="block space-y-1.5">
          <span className="text-sm font-medium">Tên shop</span>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} className={field} />
        </label>
        <label className="block space-y-1.5">
          <span className="text-sm font-medium">Dòng giới thiệu</span>
          <input value={tagline} onChange={(e) => setTagline(e.target.value)} maxLength={160} className={field} />
        </label>
        <label className="block space-y-1.5">
          <span className="text-sm font-medium">Tài khoản Threads nhận tin nhắn mua hàng</span>
          <div className="flex items-center rounded-xl border border-line bg-surface focus-within:border-ink/30">
            <span className="pl-3.5 text-sm text-ink-faint">@</span>
            <input value={contact} onChange={(e) => setContact(e.target.value)} maxLength={80} className="w-full bg-transparent px-1 py-2.5 text-sm outline-none" />
          </div>
          <span className="block text-xs text-ink-faint">Khách bấm “Mua hàng” sẽ được mở Threads của tài khoản này, kèm tin nhắn đặt hàng đã copy sẵn.</span>
        </label>
        <Button onClick={save} disabled={busy} className="max-sm:w-full">
          {busy ? 'Đang lưu…' : 'Lưu trang shop'}
        </Button>
      </div>
    </Card>
  );
}
