'use client';

import { AlertTriangle } from 'lucide-react';

export default function AdminError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="mx-auto mt-16 max-w-lg rounded-2xl border border-red-200 bg-white p-6 text-center shadow-card">
      <AlertTriangle className="mx-auto size-8 text-red-500" />
      <h1 className="mt-3 text-lg font-semibold">Không tải được dữ liệu</h1>
      <p className="mt-2 break-words text-sm text-ink-soft">{error.message || 'Đã có lỗi xảy ra.'}</p>
      <button onClick={reset} className="mt-5 rounded-lg bg-ink px-4 py-2 text-sm font-medium text-white">
        Thử lại
      </button>
    </div>
  );
}
