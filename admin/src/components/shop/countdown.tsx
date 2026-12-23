'use client';

import { useEffect, useState } from 'react';

/** Live countdown to midnight (Vietnam) of a holiday. Ticks from the server's clock, not the visitor's. */
export function Countdown({ date, serverNow }: { date: string; serverNow: number }) {
  const [now, setNow] = useState(serverNow);
  useEffect(() => {
    const start = performance.now();
    const timer = setInterval(() => setNow(serverNow + performance.now() - start), 1000);
    return () => clearInterval(timer);
  }, [serverNow]);

  const left = Math.max(0, Math.floor((Date.parse(`${date}T00:00:00+07:00`) - now) / 1000));
  if (left === 0) return null;
  const parts: [string, number][] = [
    ['ngày', Math.floor(left / 86_400)],
    ['giờ', Math.floor(left / 3600) % 24],
    ['phút', Math.floor(left / 60) % 60],
    ['giây', left % 60],
  ];
  return (
    <div role="timer" className="flex justify-center gap-2 sm:gap-3">
      {parts.map(([label, value]) => (
        <div key={label} className="w-15 rounded-xl bg-white/15 py-2 text-center ring-1 ring-white/25 backdrop-blur sm:w-18">
          <div className="text-xl font-bold tabular-nums sm:text-2xl">{String(value).padStart(2, '0')}</div>
          <div className="text-[11px] text-white/85">{label}</div>
        </div>
      ))}
    </div>
  );
}
