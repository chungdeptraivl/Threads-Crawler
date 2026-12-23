'use client';

import { AlertCircle, AtSign, CheckCircle2, FileSpreadsheet, FolderOpen, Sparkles, Unplug } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api, formatDate } from '@/lib/format';
import type { ThreadsConnection } from '@/lib/types';
import { useToast } from './toast';
import { Button, Card, CardHeader, Chip, CopyButton } from './ui';

interface Props {
  connection: ThreadsConnection;
  redirectUri: string;
  origin: string;
  sheetUrl: string;
  gemini: { configured: boolean; model: string; fallback: string };
  flash: { connected: string; error: string };
}

export function SettingsPanel({ connection, redirectUri, origin, sheetUrl, gemini, flash }: Props) {
  const toast = useToast();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const daysLeft = connection.expiresAt ? Math.round((Date.parse(connection.expiresAt) - Date.now()) / 86_400_000) : null;

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight md:text-2xl">Kết nối</h1>
        <p className="mt-1 text-sm text-ink-soft max-md:hidden">Tài khoản Threads để đăng bài, AI và nguồn dữ liệu.</p>
      </div>

      {flash.connected && (
        <Banner tone="green">Đã kết nối tài khoản Threads @{flash.connected}. Giờ bạn có thể đăng bài từ trang chi tiết.</Banner>
      )}
      {flash.error && <Banner tone="red">Kết nối Threads thất bại: {flash.error}</Banner>}

      <Card>
        <CardHeader title="Tài khoản Threads" icon={<AtSign className="size-4 text-brand-600" />} />
        <div className="space-y-4 px-5 py-4 text-sm">
          {connection.connected ? (
            <div className="flex flex-wrap items-center gap-3">
              <Chip tone="green">
                <CheckCircle2 className="size-3.5" /> Đã kết nối
              </Chip>
              <span className="font-semibold">@{connection.username}</span>
              {daysLeft !== null && (
                <span className="text-ink-faint">
                  Quyền đăng bài hiệu lực tới {formatDate(connection.expiresAt)} ({daysLeft} ngày) – tự gia hạn hằng ngày
                </span>
              )}
              <Button
                size="sm"
                variant="danger"
                className="ml-auto"
                loading={busy}
                onClick={async () => {
                  if (!window.confirm('Ngắt kết nối tài khoản Threads?')) return;
                  setBusy(true);
                  try {
                    await api('/api/threads/disconnect', { method: 'POST' });
                    toast('Đã ngắt kết nối');
                    router.refresh();
                  } catch (err) {
                    toast((err as Error).message, 'error');
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <Unplug className="size-3.5" /> Ngắt kết nối
              </Button>
            </div>
          ) : connection.configured ? (
            <div className="space-y-3">
              <p className="text-ink-soft">
                Bấm nút dưới, đăng nhập Threads và chọn <b>Cho phép</b>. Web sẽ đăng bài bằng API chính thức của Threads.
              </p>
              <a
                href="/api/threads/connect"
                className="inline-flex h-10 items-center gap-2 rounded-lg bg-ink px-4 text-sm font-medium text-white hover:bg-black"
              >
                <AtSign className="size-4" /> Kết nối tài khoản Threads
              </a>
            </div>
          ) : (
            <Banner tone="amber">
              Chưa cấu hình ứng dụng Threads (THREADS_APP_ID / THREADS_APP_SECRET). Làm theo hướng dẫn trong README, mục “Kết nối
              Threads API”.
            </Banner>
          )}

          <details className="rounded-xl bg-canvas px-4 py-3">
            <summary className="cursor-pointer text-xs font-medium text-ink-soft">Redirect URI cho ứng dụng Meta</summary>
            <div className="mt-1 flex items-center gap-2">
              <code className="min-w-0 flex-1 truncate text-[13px]">{redirectUri}</code>
              <CopyButton text={redirectUri} />
            </div>
            <p className="mt-1.5 text-xs text-ink-faint">
              Dán vào Meta Developers → app → Use cases → Access the Threads API → Settings → Redirect Callback URLs.
            </p>
          </details>
          {origin.includes('localhost') && (
            <Banner tone="amber">
              Bạn đang mở web trên máy (localhost). Threads cần tải ảnh từ địa chỉ công khai, nên hãy đăng bài từ bản web trên Vercel.
            </Banner>
          )}
        </div>
      </Card>

      <Card>
        <CardHeader title="AI (Google Gemini)" icon={<Sparkles className="size-4 text-brand-600" />} />
        <div className="flex flex-wrap items-center gap-3 px-5 py-4 text-sm">
          {gemini.configured ? (
            <Chip tone="green">
              <CheckCircle2 className="size-3.5" /> Đã cấu hình
            </Chip>
          ) : (
            <Chip tone="red">Chưa có GEMINI_API_KEY</Chip>
          )}
          <span className="text-ink-soft">
            Model <code>{gemini.model}</code>, dự phòng <code>{gemini.fallback}</code>
          </span>
        </div>
      </Card>

      <Card>
        <CardHeader title="Nguồn dữ liệu" icon={<FolderOpen className="size-4 text-brand-600" />} />
        <div className="grid gap-3 px-5 py-4 text-sm sm:grid-cols-2">
          <a href={sheetUrl} target="_blank" rel="noreferrer" className="flex items-center gap-3 rounded-xl border border-line p-3 hover:bg-canvas">
            <FileSpreadsheet className="size-5 text-emerald-600" />
            <span>
              <b className="block">Google Sheet</b>
              <span className="text-xs text-ink-faint">POSTS · CONFIG (thêm shop) · CONTENT · LOGS</span>
            </span>
          </a>
          <a
            href="https://drive.google.com/drive/search?q=ThreadsCrawler"
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-3 rounded-xl border border-line p-3 hover:bg-canvas"
          >
            <FolderOpen className="size-5 text-amber-500" />
            <span>
              <b className="block">Google Drive</b>
              <span className="text-xs text-ink-faint">Thư mục ThreadsCrawler (ảnh/video gốc)</span>
            </span>
          </a>
        </div>
        <p className="border-t border-line px-5 py-3 text-xs text-ink-faint">
          Muốn theo dõi thêm shop: mở Google Sheet → tab CONFIG → thêm dòng (cột A: link Threads, cột C: ACTIVE).
        </p>
      </Card>
    </div>
  );
}

function Banner({ tone, children }: { tone: 'green' | 'red' | 'amber'; children: React.ReactNode }) {
  const styles = {
    green: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    red: 'bg-red-50 text-red-800 border-red-200',
    amber: 'bg-amber-50 text-amber-900 border-amber-200',
  };
  return (
    <div className={`flex items-start gap-2 rounded-xl border px-4 py-3 text-sm ${styles[tone]}`}>
      {tone === 'green' ? <CheckCircle2 className="mt-0.5 size-4 shrink-0" /> : <AlertCircle className="mt-0.5 size-4 shrink-0" />}
      <span className="break-words">{children}</span>
    </div>
  );
}
