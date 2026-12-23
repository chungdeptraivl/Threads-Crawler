'use client';

import { AlertCircle, Camera, CheckCircle2, Unplug } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api, formatDate } from '@/lib/format';
import type { InstagramConnection } from '@/lib/types';
import { useToast } from './toast';
import { Button, Card, CardHeader, Chip, CopyButton } from './ui';

interface Props {
  connection: InstagramConnection;
  redirectUri: string;
  flash: string;
}

export function InstagramSettingsCard({ connection: initial, redirectUri, flash }: Props) {
  const toast = useToast();
  const router = useRouter();
  const [connection, setConnection] = useState(initial);
  const [busy, setBusy] = useState(false);

  async function setAuto(patch: { autoFeed?: boolean; autoStory?: boolean }) {
    setConnection({ ...connection, ...patch });
    try {
      const res = await api<{ connection: InstagramConnection }>('/api/instagram/settings', { method: 'PATCH', body: JSON.stringify(patch) });
      setConnection(res.connection);
      toast('Đã lưu');
    } catch (err) {
      setConnection(connection);
      toast((err as Error).message, 'error');
    }
  }

  async function disconnect() {
    if (!window.confirm('Ngắt kết nối Instagram? Bài mới sẽ không được đăng kèm lên Instagram nữa.')) return;
    setBusy(true);
    try {
      await api('/api/instagram/disconnect', { method: 'POST' });
      router.refresh();
      setConnection({ ...connection, connected: false, username: '' });
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  }

  const toggle = (label: string, hint: string, checked: boolean, onChange: (v: boolean) => void) => (
    <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-line px-4 py-3 hover:border-ink/20">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 size-4 accent-[#c05a33]" />
      <span>
        <span className="block text-sm font-medium">{label}</span>
        <span className="block text-xs text-ink-faint">{hint}</span>
      </span>
    </label>
  );

  return (
    <Card>
      <CardHeader
        title="Instagram"
        icon={<Camera className="size-4 text-[#d6249f]" />}
        actions={connection.connected ? <Chip tone="green">Đã kết nối</Chip> : <Chip>Chưa kết nối</Chip>}
      />
      <div className="space-y-4 p-5">
        {flash && (
          <p className="flex items-center gap-2 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
            <CheckCircle2 className="size-4" /> Đã kết nối Instagram @{flash}.
          </p>
        )}
        {connection.connected ? (
          <>
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <span className="font-medium">@{connection.username}</span>
              {connection.expiresAt ? <span className="text-ink-faint">phiên hết hạn {formatDate(connection.expiresAt)}</span> : <span className="text-ink-faint">phiên không hết hạn</span>}
              <Button size="sm" variant="ghost" className="ml-auto" onClick={disconnect} loading={busy}>
                <Unplug className="size-4" /> Ngắt kết nối
              </Button>
            </div>
            <p className="text-sm text-ink-soft">Mỗi khi đăng lên Threads (bấm tay hoặc tự động theo lịch), đăng kèm lên Instagram:</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {toggle('Bài đăng trên trang cá nhân', 'Tối đa 10 ảnh, khung 4:5. Sản phẩm có video sẽ đăng thành Reel', connection.autoFeed, (v) => setAuto({ autoFeed: v }))}
              {toggle('Story', '3 ảnh đầu, khung 9:16 (tự mất sau 24 giờ)', connection.autoStory, (v) => setAuto({ autoStory: v }))}
            </div>
          </>
        ) : !connection.configured ? (
          <div className="space-y-3 text-sm text-ink-soft">
            <p className="flex gap-2">
              <AlertCircle className="mt-0.5 size-4 shrink-0 text-amber-600" />
              Chưa cấu hình app Meta cho Instagram trên máy chủ (META_APP_ID, META_APP_SECRET, INSTAGRAM_CONFIG_ID).
            </p>
            <div className="flex items-center gap-2 rounded-xl bg-canvas px-3.5 py-2.5">
              <span className="min-w-0 flex-1 truncate text-xs">{redirectUri}</span>
              <CopyButton text={redirectUri} label="Copy" />
            </div>
            <p className="text-xs text-ink-faint">Địa chỉ trên là “URL chuyển hướng” cần dán vào mục API setup with Unified login của app Meta.</p>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-ink-soft">
              Tài khoản Instagram phải là <b>tài khoản chuyên nghiệp</b> (Doanh nghiệp hoặc Người sáng tạo) , đã được gắn vào hồ sơ doanh nghiệp trên Meta. Khi đăng nhập, nhớ chọn tài khoản Instagram này.
            </p>
            <a
              href="/api/instagram/connect"
              className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-[#f58529] via-[#dd2a7b] to-[#8134af] px-5 text-sm font-medium text-white"
            >
              <Camera className="size-4" /> Kết nối tài khoản Instagram
            </a>
          </div>
        )}
      </div>
    </Card>
  );
}
