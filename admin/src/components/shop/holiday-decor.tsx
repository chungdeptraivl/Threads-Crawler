import type { CSSProperties, ReactNode } from 'react';
import type { Holiday, HolidayOccurrence } from '@/lib/holidays';
import { Countdown } from './countdown';

/** Re-colours everything inside the shop by overriding the design tokens of globals.css. */
export function themeVars({ theme }: Holiday): CSSProperties {
  const tint = (percent: number) => `color-mix(in oklab, ${theme.accent} ${percent}%, white)`;
  return {
    '--color-canvas': theme.canvas,
    '--color-line': `color-mix(in oklab, ${theme.accent} 14%, ${theme.canvas})`,
    '--color-brand-50': tint(6),
    '--color-brand-100': tint(14),
    '--color-brand-200': tint(35),
    '--color-brand-500': tint(85),
    '--color-brand-600': theme.accent,
    '--color-brand-700': `color-mix(in oklab, ${theme.accent} 88%, black)`,
    '--color-cta': theme.accent,
  } as CSSProperties;
}

/** A string of blinking fairy lights hanging from the header. */
export function FairyLights({ holiday }: { holiday: Holiday }) {
  const { lights } = holiday.theme;
  return (
    <div aria-hidden className="pointer-events-none absolute inset-x-0 top-full flex h-5 justify-between overflow-hidden border-t-2 border-ink/25 px-1">
      {Array.from({ length: 36 }, (_, i) => (
        <span
          key={i}
          className={`holiday-light h-3 w-2 shrink-0 rounded-b-full rounded-t-sm ${i >= 16 ? 'max-md:hidden' : ''}`}
          style={{ '--light': lights[i % lights.length], animationDelay: `${(i % 3) * 0.6}s` } as CSSProperties}
        />
      ))}
    </div>
  );
}

const PIECES = 16;

function message({ holiday, days }: HolidayOccurrence): string {
  if (days > 0) return `${holiday.label} đang đến gần`;
  if (days === 0) return `Hôm nay là ${holiday.label}!`;
  return `Không khí ${holiday.label} vẫn còn đây`;
}

export function HolidayHero({ occurrence, shopName, tagline, now, compact, children }: {
  occurrence: HolidayOccurrence;
  shopName: string;
  tagline: string;
  now: number;
  /** Shorter banner while the visitor is filtering or searching, so results stay in view. */
  compact: boolean;
  children: ReactNode;
}) {
  const { holiday, days, date } = occurrence;
  const { hero, falling } = holiday.theme;
  return (
    <section
      className={`relative mb-6 mt-8 overflow-hidden rounded-3xl px-4 text-center text-white shadow-lift sm:mb-8 ${compact ? 'py-5' : 'py-8 sm:py-12'}`}
      style={{ background: `linear-gradient(135deg, ${hero[0]}, ${hero[1]})` }}
    >
      <div aria-hidden className="pointer-events-none absolute inset-0">
        {Array.from({ length: PIECES }, (_, i) => (
          <span
            key={i}
            className="holiday-fall absolute -top-10"
            style={{
              left: `${(i * 61) % 100}%`,
              fontSize: `${13 + ((i * 7) % 12)}px`,
              animationDuration: `${9 + ((i * 5) % 8)}s`,
              // Negative delays: pieces are already spread over the hero on first paint.
              animationDelay: `-${(i * 37) % 17}s`,
            }}
          >
            {falling[i % falling.length]}
          </span>
        ))}
      </div>
      <div className="relative">
        <p className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3.5 py-1.5 text-sm font-medium ring-1 ring-white/25">
          <span aria-hidden>{holiday.emoji}</span> {message(occurrence)}
        </p>
        <h1 className={`mx-auto max-w-2xl text-balance font-bold leading-tight tracking-tight ${compact ? 'mt-3 text-xl sm:text-2xl' : 'mt-4 text-3xl sm:text-5xl'}`}>
          {holiday.headline}
        </h1>
        {!compact && (
          <p className="mx-auto mt-3 max-w-xl text-balance text-sm text-white/90 sm:text-base">
            {shopName} · {tagline}
          </p>
        )}
        {days > 0 && !compact && (
          <div className="mt-6">
            <Countdown date={date} serverNow={now} />
          </div>
        )}
        <div className="text-ink">{children}</div>
      </div>
    </section>
  );
}
