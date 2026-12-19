'use client';

import { useId, useEffect, useRef, useState } from 'react';
import { CATEGORY_LABEL, type Category } from '@/lib/catalog/types';
import { clsx, fmtPct, fmtPrice, isDown } from '@/lib/market/format';
import { hashString } from '@/lib/market/noise';

const ORG_COLORS: [RegExp, string][] = [
  [/openai/i, '#10a37f'],
  [/anthropic/i, '#d97757'],
  [/deepmind|google/i, '#4c8bf5'],
  [/meta/i, '#0a7cff'],
  [/spacexai|xai/i, '#d4d4d8'],
  [/deepseek/i, '#4d6bfe'],
  [/alibaba|qwen/i, '#ff6a00'],
  [/mistral/i, '#fa520f'],
  [/microsoft|github/i, '#00a4ef'],
  [/moonshot/i, '#a78bfa'],
  [/zhipu|z\.ai/i, '#3b82f6'],
  [/minimax/i, '#f43f5e'],
  [/nvidia/i, '#76b900'],
  [/amazon/i, '#ff9900'],
  [/apple/i, '#a1a1aa'],
  [/ibm/i, '#1f70c1'],
  [/stability/i, '#8b5cf6'],
  [/bytedance/i, '#22d3ee'],
  [/kuaishou/i, '#ff5000'],
  [/perplexity/i, '#20b2aa'],
  [/black forest/i, '#c084fc'],
  [/tesla/i, '#e31937'],
  [/waymo/i, '#00c2a8'],
];

export function orgColor(org: string, symbol: string): string {
  for (const [re, c] of ORG_COLORS) if (re.test(org)) return c;
  return `hsl(${hashString(symbol) % 360} 55% 58%)`;
}

export function AssetIcon({ symbol, org, size = 24 }: { symbol: string; org: string; size?: number }) {
  const c = orgColor(org, symbol);
  const label = symbol.replace(/[^A-Z]/g, '').slice(0, 2) || symbol.slice(0, 2);
  return (
    <span
      aria-hidden
      className="inline-flex shrink-0 items-center justify-center rounded-full font-bold"
      style={{ width: size, height: size, fontSize: size * 0.38, background: `${c}26`, color: c, border: `1px solid ${c}55` }}
    >
      {label}
    </span>
  );
}

export function Change({ value, className, dp = 2 }: { value: number | undefined; className?: string; dp?: number }) {
  const v = value ?? NaN;
  return <span className={clsx('num', !Number.isFinite(v) ? 'text-sub' : isDown(v, dp) ? 'text-down' : 'text-up', className)}>{fmtPct(v, dp)}</span>;
}

export function ChangePill({ value }: { value: number | undefined }) {
  const v = value ?? NaN;
  return (
    <span
      className={clsx(
        'num inline-block min-w-[72px] rounded px-2 py-1 text-center text-xs font-semibold text-black',
        !Number.isFinite(v) ? 'bg-hover' : isDown(v) ? 'bg-down' : 'bg-up',
      )}
    >
      {fmtPct(v)}
    </span>
  );
}

/** Price that flashes green/red when it moves. */
export function LivePrice({ value, refPrice, className }: { value: number; refPrice?: number; className?: string }) {
  const prev = useRef(value);
  const [flash, setFlash] = useState<'' | 'flash-up' | 'flash-down'>('');
  useEffect(() => {
    if (Number.isFinite(prev.current) && Number.isFinite(value) && value !== prev.current) {
      setFlash(value > prev.current ? 'flash-up' : 'flash-down');
      const t = setTimeout(() => setFlash(''), 800);
      prev.current = value;
      return () => clearTimeout(t);
    }
    prev.current = value;
  }, [value]);
  return <span className={clsx('num rounded-sm px-0.5', flash, className)}>{fmtPrice(value, refPrice)}</span>;
}

export function Sparkline({ data, width = 120, height = 36, positive }: { data: number[]; width?: number; height?: number; positive?: boolean }) {
  if (data.length < 2) return <svg width={width} height={height} aria-hidden />;
  const min = Math.min(...data);
  const max = Math.max(...data);
  const span = max - min || 1;
  const pts = data.map((v, i) => `${((i / (data.length - 1)) * width).toFixed(1)},${(height - 2 - ((v - min) / span) * (height - 4)).toFixed(1)}`);
  const up = positive ?? data[data.length - 1] >= data[0];
  const color = up ? '#0ecb81' : '#f6465d';
  const id = `sg${Math.round(data[0] * 1000) % 100000}${data.length}${up ? 'u' : 'd'}`;
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden>
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.25" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon points={`0,${height} ${pts.join(' ')} ${width},${height}`} fill={`url(#${id})`} />
      <polyline points={pts.join(' ')} fill="none" stroke={color} strokeWidth="1.4" strokeLinejoin="round" />
    </svg>
  );
}

export function Badge({
  children,
  tone = 'default',
  className,
}: {
  children: React.ReactNode;
  tone?: 'default' | 'gold' | 'up' | 'down' | 'blue';
  className?: string;
}) {
  const tones = {
    default: 'bg-hover text-sub',
    gold: 'bg-gold/15 text-gold',
    up: 'bg-up/15 text-up',
    down: 'bg-down/15 text-down',
    blue: 'bg-tv/20 text-[#7ea2ff]',
  } as const;
  return (
    <span className={clsx('inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide', tones[tone], className)}>
      {children}
    </span>
  );
}

export function CategoryBadge({ category }: { category: Category }) {
  return <Badge>{CATEGORY_LABEL[category]}</Badge>;
}

export function Spinner({ className }: { className?: string }) {
  return (
    <span className={clsx('inline-block h-4 w-4 animate-spin rounded-full border-2 border-sub border-t-transparent', className)} aria-label="Loading" />
  );
}

export function Button({
  children,
  variant = 'gold',
  className,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'gold' | 'up' | 'down' | 'ghost' | 'outline' | 'blue' }) {
  const v = {
    gold: 'bg-gold text-black hover:brightness-110',
    up: 'bg-up text-black hover:brightness-110',
    down: 'bg-down text-black hover:brightness-110',
    ghost: 'text-sub hover:text-ink hover:bg-hover',
    outline: 'border border-edge text-ink hover:border-sub',
    blue: 'bg-tv text-white hover:brightness-110',
  } as const;
  return (
    <button
      {...rest}
      className={clsx(
        'inline-flex items-center justify-center gap-2 rounded-md px-4 py-2 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-50',
        v[variant],
        className,
      )}
    >
      {children}
    </button>
  );
}

export function Panel({
  title,
  right,
  children,
  className,
  bodyClass,
}: {
  title?: React.ReactNode;
  right?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  bodyClass?: string;
}) {
  return (
    <section className={clsx('flex min-h-0 min-w-0 flex-col rounded-md border border-edge/60 bg-panel', className)}>
      {title !== undefined || right ? (
        <header className="flex items-center justify-between gap-2 border-b border-edge/60 px-3 py-2">
          <h2 className="text-sm font-semibold text-ink">{title}</h2>
          {right}
        </header>
      ) : null}
      <div className={clsx('min-h-0 flex-1', bodyClass)}>{children}</div>
    </section>
  );
}

export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
  className,
  size = 'md',
}: {
  tabs: { id: T; label: React.ReactNode }[];
  value: T;
  onChange: (v: T) => void;
  className?: string;
  size?: 'sm' | 'md';
}) {
  return (
    <div role="tablist" className={clsx('flex items-center gap-1 overflow-x-auto', className)}>
      {tabs.map((t) => (
        <button
          key={t.id}
          role="tab"
          aria-selected={value === t.id}
          onClick={() => onChange(t.id)}
          className={clsx(
            'shrink-0 whitespace-nowrap rounded font-medium transition',
            size === 'sm' ? 'px-2 py-1 text-xs' : 'px-3 py-1.5 text-sm',
            value === t.id ? 'bg-hover text-ink' : 'text-sub hover:text-ink',
          )}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function Stat({ label, value, sub, className }: { label: React.ReactNode; value: React.ReactNode; sub?: React.ReactNode; className?: string }) {
  return (
    <div className={clsx('rounded-md border border-edge/60 bg-panel p-4', className)}>
      <div className="text-xs text-sub">{label}</div>
      <div className="num mt-1 text-xl font-semibold text-ink">{value}</div>
      {sub ? <div className="mt-1 text-xs">{sub}</div> : null}
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  children,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  children: React.ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const el = ref.current;
    if (!open || !el) return;
    const prev = document.activeElement;
    el.showModal();
    el.querySelector('input')?.focus();
    return () => {
      el.close();
      if (prev instanceof HTMLElement && prev.isConnected) prev.focus();
    };
  }, [open]);
  if (!open) return null;
  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className={clsx('w-[94vw] rounded-lg border border-edge bg-raised shadow-2xl', wide ? 'max-w-3xl' : 'max-w-md')}
    >
      <div>
        <div className="flex items-center justify-between border-b border-edge px-5 py-3">
          <h2 id={id} className="text-base font-semibold">
            {title}
          </h2>
          <button onClick={onClose} className="rounded p-1 text-sub hover:bg-hover hover:text-ink" aria-label="Close">
            ✕
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </dialog>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <div className="flex h-full min-h-[80px] items-center justify-center px-4 py-6 text-center text-sm text-faint">{children}</div>;
}

export function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-sub">{label}</span>
      {children}
      {hint ? <span className="mt-1 block text-[11px] text-faint">{hint}</span> : null}
    </label>
  );
}

export const inputClass =
  'w-full rounded-md border border-edge bg-base px-3 py-2 text-sm text-ink outline-none transition placeholder:text-faint focus:border-gold';
