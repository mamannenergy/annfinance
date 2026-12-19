export function priceDecimals(p: number): number {
  const a = Math.abs(p);
  if (!Number.isFinite(a)) return 2;
  if (a >= 100) return 2;
  if (a >= 1) return 4;
  if (a >= 0.01) return 5;
  return 7;
}

/** Smallest price increment for an asset trading at price p. */
export function tickSize(p: number): number {
  return 10 ** -priceDecimals(p);
}

export function roundToTick(price: number, ref: number): number {
  const d = priceDecimals(ref);
  const f = 10 ** d;
  return Math.round(price * f) / f;
}

/** Rounds to dp decimals and turns -0 into 0, so tiny negatives never print as "-0.00". */
export function roundDp(x: number, dp: number): number {
  const f = 10 ** dp;
  const r = Math.round(x * f) / f;
  return r === 0 ? 0 : r;
}

export function fmtPrice(p: number | undefined | null, ref?: number): string {
  if (p === undefined || p === null || !Number.isFinite(p)) return '—';
  const d = priceDecimals(ref ?? p);
  return roundDp(p, d).toLocaleString('en-GB', { minimumFractionDigits: d, maximumFractionDigits: d });
}

export function fmtGBP(n: number | undefined | null, dp = 2): string {
  if (n === undefined || n === null || !Number.isFinite(n)) return '—';
  const r = roundDp(n, dp);
  const sign = r < 0 ? '-' : '';
  return `${sign}£${Math.abs(r).toLocaleString('en-GB', { minimumFractionDigits: dp, maximumFractionDigits: dp })}`;
}

export function fmtCompact(n: number | undefined | null, currency = true): string {
  if (n === undefined || n === null || !Number.isFinite(n)) return '—';
  const abs = Math.abs(n);
  const units: [number, string][] = [
    [1e12, 'T'],
    [1e9, 'B'],
    [1e6, 'M'],
    [1e3, 'K'],
  ];
  const prefix = currency ? '£' : '';
  for (const [v, s] of units) {
    // Three significant figures: £273B, £50.0B, £8.87B.
    if (abs >= v) {
      const x = abs / v;
      return `${n < 0 ? '-' : ''}${prefix}${x.toFixed(x >= 99.95 ? 0 : x >= 9.995 ? 1 : 2)}${s}`;
    }
  }
  return `${n < 0 ? '-' : ''}${prefix}${abs.toFixed(2)}`;
}

export function fmtQty(q: number | undefined | null): string {
  if (q === undefined || q === null || !Number.isFinite(q)) return '—';
  const a = Math.abs(q);
  const d = a >= 1000 ? 2 : a >= 1 ? 4 : 6;
  return q.toLocaleString('en-GB', { minimumFractionDigits: 0, maximumFractionDigits: d });
}

export function fmtPct(x: number | undefined | null, dp = 2, signed = true): string {
  if (x === undefined || x === null || !Number.isFinite(x)) return '—';
  const v = roundDp(x * 100, dp);
  return `${signed && v > 0 ? '+' : ''}${v.toFixed(dp)}%`;
}

/** True when a fractional change shows as negative at dp decimals of a percent (so "0.00%" is never red). */
export function isDown(x: number | undefined | null, dp = 2): boolean {
  return x !== undefined && x !== null && Number.isFinite(x) && roundDp(x * 100, dp) < 0;
}

export function timeAgo(ms: number, now = Date.now()): string {
  const d = Math.max(0, now - ms);
  const m = Math.floor(d / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const days = Math.floor(h / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function fmtDateTime(ms: number): string {
  return new Date(ms).toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function fmtTime(ms: number): string {
  return new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function clsx(...xs: (string | false | null | undefined)[]): string {
  return xs.filter(Boolean).join(' ');
}
