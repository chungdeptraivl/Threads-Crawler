'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';

/** Categorical slots in fixed order (validated: adjacent CVD ΔE ≥ 11.8 on white). Never cycled. */
export const SERIES_COLORS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];

const GRID = '#ece6de';
const AXIS_TEXT = '#8a8076';
const TEXT = '#1f1b16';
const GAP = 2;

export interface Series {
  name: string;
  color: string;
  values: number[];
}

function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(640);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => entry && setWidth(Math.max(240, Math.floor(entry.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width];
}

function niceMax(v: number): number {
  if (v <= 4) return Math.max(1, Math.ceil(v));
  const pow = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * pow >= v) return m * pow;
  return 10 * pow;
}

/** 2100 → "2,1K": axis labels must fit the narrow left margin. */
const axis = (t: number): string => (t >= 1000 ? `${(t / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}K` : String(t));

function ticks(max: number): number[] {
  const step = max <= 4 ? 1 : max / 4;
  const out: number[] = [];
  for (let t = 0; t <= max + 1e-9; t += step) out.push(Math.round(t * 100) / 100);
  return out;
}

/** Bar with a 4px rounded data-end and a square base (path, so only the top corners round). */
function barPath(x: number, y: number, w: number, h: number, rounded: boolean): string {
  const r = rounded ? Math.min(4, w / 2, h) : 0;
  return `M${x},${y + h} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h} Z`;
}

export function Legend({ series }: { series: { name: string; color: string }[] }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-soft">
      {series.map((s) => (
        <span key={s.name} className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm" style={{ background: s.color }} />
          {s.name}
        </span>
      ))}
    </div>
  );
}

export function TableView({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  return (
    <details className="group mt-2 text-xs">
      <summary className="cursor-pointer select-none py-1.5 text-ink-faint hover:text-ink">Xem dạng bảng</summary>
      <div className="mt-2 max-h-64 overflow-auto rounded-lg border border-line">
        <table className="w-full text-left tabular-nums">
          <thead className="sticky top-0 bg-canvas">
            <tr>
              {head.map((h) => (
                <th key={h} className="px-3 py-1.5 font-medium text-ink-soft">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className="border-t border-line">
                {r.map((c, j) => (
                  <td key={j} className="px-3 py-1.5">
                    {c}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

interface ColumnChartProps {
  labels: string[];
  /** Long labels for tooltips / table (defaults to labels). */
  fullLabels?: string[];
  series: Series[];
  target?: { value: number; label: string };
  height?: number;
  /** Show every n-th x label. */
  labelEvery?: number;
  unit?: string;
  footer?: ReactNode;
}

/** Stacked column chart with hover tooltip, optional dashed target line, legend (≥2 series) and table view. */
export function ColumnChart({ labels, fullLabels, series, target, height = 220, labelEvery: labelStep = 1, unit = 'bài' }: ColumnChartProps) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const titles = fullLabels ?? labels;
  const totals = labels.map((_, i) => series.reduce((n, s) => n + (s.values[i] ?? 0), 0));
  const max = niceMax(Math.max(1, ...totals, target?.value ?? 0));
  // On phones the target label sits above its line instead of taking a quarter of the width.
  const narrow = width < 480;
  const labelEvery = narrow ? labelStep * 2 : labelStep;
  const pad = { top: narrow && target ? 22 : 12, right: target && !narrow ? 92 : 8, bottom: 24, left: 28 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const band = plotW / Math.max(1, labels.length);
  const barW = Math.max(2, Math.min(24, band - GAP));
  const y = (v: number) => pad.top + plotH - (v / max) * plotH;

  return (
    <div>
      {series.length > 1 && <Legend series={series} />}
      <div ref={ref} className="relative mt-2">
        <svg width={width} height={height} role="img" aria-label={series.map((s) => s.name).join(', ')}>
          {ticks(max).map((t) => (
            <g key={t}>
              <line x1={pad.left} x2={width - pad.right} y1={y(t)} y2={y(t)} stroke={GRID} strokeWidth={1} />
              <text x={pad.left - 6} y={y(t)} dy="0.32em" textAnchor="end" fontSize={11} fill={AXIS_TEXT}>
                {axis(t)}
              </text>
            </g>
          ))}
          {hover !== null && (
            <rect x={pad.left + hover * band} y={pad.top} width={band} height={plotH} fill="#1f1b16" opacity={0.04} />
          )}
          {labels.map((label, i) => {
            const cx = pad.left + i * band + (band - barW) / 2;
            let acc = 0;
            const visible = series.map((s) => s.values[i] ?? 0);
            const topIndex = visible.reduce((last, v, k) => (v > 0 ? k : last), -1);
            return (
              <g key={i}>
                {series.map((s, k) => {
                  const v = s.values[i] ?? 0;
                  if (v <= 0) return null;
                  const y0 = y(acc);
                  acc += v;
                  const y1 = y(acc);
                  // 2px surface gap between stacked segments
                  const h = Math.max(1, y0 - y1 - (acc > v ? GAP : 0));
                  return <path key={s.name} d={barPath(cx, y1, barW, h, k === topIndex)} fill={s.color} />;
                })}
                {i % labelEvery === 0 && (
                  <text x={cx + barW / 2} y={height - 6} textAnchor="middle" fontSize={11} fill={AXIS_TEXT}>
                    {label}
                  </text>
                )}
              </g>
            );
          })}
          {target && (
            <g>
              <line
                x1={pad.left}
                x2={width - pad.right}
                y1={y(target.value)}
                y2={y(target.value)}
                stroke="#5d554b"
                strokeWidth={1.5}
                strokeDasharray="6 4"
              />
              <text
                x={narrow ? pad.left + 4 : width - pad.right + 6}
                y={y(target.value) - (narrow ? 7 : 0)}
                dy={narrow ? undefined : '0.32em'}
                fontSize={11}
                fill="#5d554b"
              >
                {target.label}
              </text>
            </g>
          )}
          {labels.map((_, i) => (
            <rect
              key={i}
              x={pad.left + i * band}
              y={pad.top}
              width={band}
              height={plotH + pad.bottom}
              fill="transparent"
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
            />
          ))}
        </svg>
        {hover !== null && (
          <div
            className="pointer-events-none absolute z-10 min-w-36 rounded-lg border border-line bg-white px-3 py-2 text-xs shadow-lift"
            style={{
              left: Math.min(width - 160, Math.max(0, pad.left + hover * band + band / 2 - 72)),
              top: 0,
            }}
          >
            <div className="mb-1 font-semibold" style={{ color: TEXT }}>
              {titles[hover]}
            </div>
            {series.map((s) => (
              <div key={s.name} className="flex items-center justify-between gap-4">
                <span className="inline-flex items-center gap-1.5 text-ink-soft">
                  <span className="size-2 rounded-sm" style={{ background: s.color }} />
                  {s.name}
                </span>
                <span className="font-medium tabular-nums">{s.values[hover] ?? 0}</span>
              </div>
            ))}
            {series.length > 1 && (
              <div className="mt-1 flex justify-between border-t border-line pt-1 font-medium">
                <span>Tổng</span>
                <span className="tabular-nums">
                  {totals[hover]} {unit}
                </span>
              </div>
            )}
            {target && <div className="mt-1 text-ink-faint">{target.label}</div>}
          </div>
        )}
      </div>
      <TableView
        head={['', ...series.map((s) => s.name), ...(series.length > 1 ? ['Tổng'] : []), ...(target ? ['Mục tiêu'] : [])]}
        rows={labels.map((_, i) => [
          titles[i] ?? '',
          ...series.map((s) => s.values[i] ?? 0),
          ...(series.length > 1 ? [totals[i] ?? 0] : []),
          ...(target ? [target.value] : []),
        ])}
      />
    </div>
  );
}

/** One measure of one thing over time: x is real time, so uneven gaps between measurements stay visible. */
export function ProgressChart({ points, name, height = 180 }: { points: { t: string; value: number }[]; name: string; height?: number }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const color = SERIES_COLORS[0] as string;
  const max = niceMax(Math.max(1, ...points.map((p) => p.value)));
  const pad = { top: 12, right: 12, bottom: 24, left: 36 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const times = points.map((p) => Date.parse(p.t));
  const [t0, t1] = [times[0] ?? 0, times.at(-1) ?? 1];
  const x = (t: number) => pad.left + ((t - t0) / Math.max(1, t1 - t0)) * plotW;
  const y = (v: number) => pad.top + plotH - (v / max) * plotH;
  const label = (t: string) =>
    new Date(t).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const pick = (clientX: number, box: DOMRect) => {
    const px = clientX - box.left;
    let best = 0;
    times.forEach((t, i) => {
      if (Math.abs(x(t) - px) < Math.abs(x(times[best] as number) - px)) best = i;
    });
    setHover(best);
  };
  const active = hover === null ? undefined : points[hover];
  const last = points.at(-1);
  return (
    <div>
      <div ref={ref} className="relative">
        <svg
          width={width}
          height={height}
          role="img"
          aria-label={name}
          onPointerMove={(e) => pick(e.clientX, e.currentTarget.getBoundingClientRect())}
          onPointerDown={(e) => pick(e.clientX, e.currentTarget.getBoundingClientRect())}
          onPointerLeave={() => setHover(null)}
        >
          {ticks(max).map((t) => (
            <g key={t}>
              <line x1={pad.left} x2={width - pad.right} y1={y(t)} y2={y(t)} stroke={GRID} strokeWidth={1} />
              <text x={pad.left - 6} y={y(t)} dy="0.32em" textAnchor="end" fontSize={11} fill={AXIS_TEXT}>
                {axis(t)}
              </text>
            </g>
          ))}
          <text x={pad.left} y={height - 6} fontSize={11} fill={AXIS_TEXT}>
            {points[0] && label(points[0].t)}
          </text>
          <text x={width - pad.right} y={height - 6} textAnchor="end" fontSize={11} fill={AXIS_TEXT}>
            {last && label(last.t)}
          </text>
          {active && <line x1={x(Date.parse(active.t))} x2={x(Date.parse(active.t))} y1={pad.top} y2={pad.top + plotH} stroke={AXIS_TEXT} strokeWidth={1} />}
          <polyline
            points={points.map((p) => `${x(Date.parse(p.t))},${y(p.value)}`).join(' ')}
            fill="none"
            stroke={color}
            strokeWidth={2}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          {(active ?? last) && (
            <circle cx={x(Date.parse((active ?? last)!.t))} cy={y((active ?? last)!.value)} r={4.5} fill={color} stroke="#fff" strokeWidth={2} />
          )}
        </svg>
        {active && (
          <div
            className="pointer-events-none absolute top-0 z-10 w-36 rounded-lg border border-line bg-white px-3 py-2 text-xs shadow-lift"
            style={{ left: Math.min(width - 150, Math.max(0, x(Date.parse(active.t)) + (x(Date.parse(active.t)) > width / 2 ? -156 : 12))) }}
          >
            <div className="font-semibold tabular-nums">{active.value.toLocaleString('vi-VN')} {name.toLowerCase()}</div>
            <div className="text-ink-soft">{label(active.t)}</div>
          </div>
        )}
      </div>
      <TableView head={['Thời điểm', name]} rows={[...points].reverse().map((p) => [label(p.t), p.value.toLocaleString('vi-VN')])} />
    </div>
  );
}

/** Horizontal stacked bars (one row per category) with the total at the tip. */
export function BarList({ rows, series, wideLabels = false }: { wideLabels?: boolean; rows: { label: string; values: number[] }[]; series: { name: string; color: string }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...rows.map((r) => r.values.reduce((a, b) => a + b, 0)));
  return (
    <div>
      {series.length > 1 && <Legend series={series} />}
      <div className="mt-3 space-y-2.5">
        {rows.map((r, i) => {
          const total = r.values.reduce((a, b) => a + b, 0);
          return (
            <div
              key={r.label}
              className={`relative grid items-center gap-3 text-sm ${wideLabels ? 'grid-cols-[9.5rem_1fr]' : 'grid-cols-[5.5rem_1fr] sm:grid-cols-[7.5rem_1fr]'}`}
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
            >
              <span className="truncate text-ink-soft" title={r.label}>
                {r.label}
              </span>
              <div className="flex items-center gap-2">
                <div className="flex h-4 items-stretch" style={{ width: `${(total / max) * 85}%`, gap: GAP }}>
                  {r.values.map((v, k) =>
                    v > 0 ? (
                      <div
                        key={k}
                        style={{ flexGrow: v, background: series[k]?.color }}
                        className="last:rounded-r first:rounded-l-none"
                      />
                    ) : null,
                  )}
                </div>
                <span className="text-xs font-medium tabular-nums">{total}</span>
              </div>
              {hover === i && (
                <div className="pointer-events-none absolute left-32 top-6 z-10 rounded-lg border border-line bg-white px-3 py-2 text-xs shadow-lift">
                  <div className="mb-1 font-semibold">{r.label}</div>
                  {series.map((s, k) => (
                    <div key={s.name} className="flex items-center justify-between gap-4">
                      <span className="inline-flex items-center gap-1.5 text-ink-soft">
                        <span className="size-2 rounded-sm" style={{ background: s.color }} />
                        {s.name}
                      </span>
                      <span className="font-medium tabular-nums">{r.values[k] ?? 0}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <TableView head={['Danh mục', ...series.map((s) => s.name), 'Tổng']} rows={rows.map((r) => [r.label, ...r.values, r.values.reduce((a, b) => a + b, 0)])} />
    </div>
  );
}
