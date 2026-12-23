'use client';

import { Check, ChevronDown, Copy, Loader2 } from 'lucide-react';
import { useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { copyText } from '@/lib/format';
import { useToast } from './toast';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-brand-600 text-white hover:bg-brand-700 shadow-sm disabled:bg-brand-200',
  secondary: 'bg-surface text-ink border border-line hover:bg-canvas disabled:text-ink-faint',
  ghost: 'text-ink-soft hover:bg-black/5 hover:text-ink disabled:text-ink-faint',
  danger: 'bg-surface text-red-700 border border-red-200 hover:bg-red-50',
};

export function Button({
  variant = 'secondary',
  loading = false,
  size = 'md',
  className = '',
  children,
  disabled,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; loading?: boolean; size?: 'sm' | 'md' }) {
  const sizing = size === 'sm' ? 'h-9 px-3 text-[13px] gap-1.5 md:h-8' : 'h-10 px-4 text-sm gap-2';
  return (
    <button
      {...rest}
      disabled={disabled || loading}
      className={`inline-flex shrink-0 items-center justify-center whitespace-nowrap rounded-lg font-medium transition-colors disabled:cursor-not-allowed ${sizing} ${VARIANTS[variant]} ${className}`}
    >
      {loading && <Loader2 className="size-4 animate-spin" />}
      {children}
    </button>
  );
}

export function CopyButton({
  text,
  label = 'Copy',
  size = 'sm',
  variant = 'secondary',
  className = '',
}: {
  text: string;
  label?: string;
  size?: 'sm' | 'md';
  variant?: Variant;
  className?: string;
}) {
  const toast = useToast();
  const [done, setDone] = useState(false);
  return (
    <Button
      type="button"
      size={size}
      variant={variant}
      className={className}
      disabled={!text}
      onClick={async (e) => {
        e.preventDefault();
        e.stopPropagation();
        const ok = await copyText(text);
        toast(ok ? 'Đã copy vào clipboard' : 'Không copy được', ok ? 'success' : 'error');
        if (ok) {
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        }
      }}
    >
      {done ? <Check className="size-4 text-emerald-600" /> : <Copy className="size-4" />}
      {label}
    </Button>
  );
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-2xl border border-line bg-surface shadow-card ${className}`}>{children}</section>;
}

export function CardHeader({ title, icon, actions }: { title: string; icon?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3 sm:px-5 sm:py-3.5">
      <h2 className="flex items-center gap-2 text-[15px] font-semibold text-ink">
        {icon}
        {title}
      </h2>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}

/** A card for secondary content: folded behind its title on phones, always open on large screens. */
export function CollapsibleCard({
  title,
  icon,
  actions,
  className = '',
  children,
}: {
  title: string;
  icon?: ReactNode;
  actions?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Card className={className}>
      <div className={`flex items-center gap-2 px-4 sm:px-5 lg:border-b lg:border-line lg:py-3.5 ${open ? 'border-b border-line' : ''}`}>
        <h2 className="min-w-0 flex-1 text-[15px] font-semibold text-ink">
          <span className="hidden items-center gap-2 lg:flex">
            {icon}
            {title}
          </span>
          <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex h-13 w-full items-center gap-2 text-left lg:hidden">
            {icon}
            {title}
            <ChevronDown className={`ml-auto size-4 text-ink-faint transition-transform ${open ? 'rotate-180' : ''}`} />
          </button>
        </h2>
        {actions}
      </div>
      <div className={open ? '' : 'max-lg:hidden'}>{children}</div>
    </Card>
  );
}

export function Chip({ children, tone = 'neutral', className = '' }: { children: ReactNode; tone?: 'neutral' | 'brand' | 'green' | 'amber' | 'red' | 'dark'; className?: string }) {
  const tones = {
    neutral: 'bg-canvas text-ink-soft border-line',
    brand: 'bg-brand-50 text-brand-700 border-brand-100',
    green: 'bg-emerald-50 text-emerald-700 border-emerald-100',
    amber: 'bg-amber-50 text-amber-800 border-amber-100',
    red: 'bg-red-50 text-red-700 border-red-100',
    dark: 'bg-black/60 text-white border-transparent backdrop-blur',
  };
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium ${tones[tone]} ${className}`}>
      {children}
    </span>
  );
}

export function scoreTone(score: number | null): 'green' | 'amber' | 'red' | 'neutral' {
  if (score === null) return 'neutral';
  if (score >= 8) return 'green';
  if (score >= 5) return 'amber';
  return 'red';
}
