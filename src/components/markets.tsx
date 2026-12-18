'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { CATEGORY_LABEL, CATEGORY_ORDER, type Category } from '@/lib/catalog/types';
import type { Asset } from '@/lib/market/assets';
import { releaseLabel } from '@/lib/market/assets';
import { priceAt } from '@/lib/market/engine';
import { clsx, fmtCompact, fmtPct, fmtPrice } from '@/lib/market/format';
import { useAuth } from './providers/auth';
import { useMarket, useNow, useStats } from './providers/market';
import { AssetIcon, Badge, Change, Empty, Sparkline } from './ui';

export interface Row {
  a: Asset;
  price: number;
  ch24: number;
  ch7: number;
  vol: number;
  mcap: number;
  pop: number;
  spark: number[];
}

/** Live rows for every listed asset (prices tick every second). */
export function useRows(): Row[] {
  const { assets, adj } = useMarket();
  const stats = useStats();
  const now = useNow();
  return useMemo(() => {
    const out: Row[] = [];
    for (const a of assets) {
      const s = stats.get(a.symbol);
      if (!s) continue;
      const price = now ? priceAt(a, now, adj.get(a.symbol)) : s.price;
      out.push({
        a,
        price,
        ch24: s.open24 > 0 ? price / s.open24 - 1 : 0,
        ch7: s.change7d,
        vol: s.volume24,
        mcap: price * a.supply,
        pop: s.pop,
        spark: s.spark,
      });
    }
    return out;
  }, [assets, stats, now, adj]);
}

type SortKey = 'rank' | 'name' | 'price' | 'ch24' | 'ch7' | 'vol' | 'mcap' | 'pop' | 'released';
type SortState = { k: SortKey; dir: 1 | -1 };

function SortHeader({ k, children, right, sort, setSort }: { k: SortKey; children: React.ReactNode; right?: boolean; sort: SortState; setSort: (f: (s: SortState) => SortState) => void }) {
  return (
    <th className={clsx('whitespace-nowrap px-3 py-2.5 text-xs font-normal text-sub', right ? 'text-right' : 'text-left')}>
      <button onClick={() => setSort((s) => ({ k, dir: s.k === k ? (s.dir === 1 ? -1 : 1) : -1 }))} className="hover:text-ink">
        {children}
        {sort.k === k ? (sort.dir === 1 ? ' ▲' : ' ▼') : ''}
      </button>
    </th>
  );
}

export function MarketTable({ rows, limit, compact }: { rows: Row[]; limit?: number; compact?: boolean }) {
  const [sort, setSort] = useState<SortState>({ k: 'mcap', dir: -1 });
  const router = useRouter();
  const ranked = useMemo(() => {
    const byCap = [...rows].sort((x, y) => y.mcap - x.mcap);
    const rank = new Map(byCap.map((r, i) => [r.a.symbol, i + 1]));
    const sorted = [...rows].sort((x, y) => {
      const k = sort.k;
      const v =
        k === 'rank' || k === 'mcap'
          ? x.mcap - y.mcap
          : k === 'name'
            ? y.a.name.localeCompare(x.a.name)
            : k === 'released'
              ? x.a.launch - y.a.launch
              : (x[k] as number) - (y[k] as number);
      return v * sort.dir * (k === 'rank' ? -1 : 1);
    });
    return sorted.slice(0, limit ?? sorted.length).map((r) => ({ ...r, rank: rank.get(r.a.symbol) ?? 0 }));
  }, [rows, sort, limit]);
  if (!rows.length) return <Empty>Loading markets…</Empty>;
  return (
    <div className="overflow-x-auto">
      <table className={clsx('w-full', compact ? 'min-w-[760px]' : 'min-w-[900px]')}>
        <thead>
          <tr className="border-b border-edge/60">
            <SortHeader k="rank" sort={sort} setSort={setSort}>#</SortHeader>
            <SortHeader k="name" sort={sort} setSort={setSort}>Name</SortHeader>
            <SortHeader k="price" right sort={sort} setSort={setSort}>
              Price
            </SortHeader>
            <SortHeader k="ch24" right sort={sort} setSort={setSort}>
              24h
            </SortHeader>
            {!compact ? (
              <SortHeader k="ch7" right sort={sort} setSort={setSort}>
                7d
              </SortHeader>
            ) : null}
            <SortHeader k="vol" right sort={sort} setSort={setSort}>
              24h volume
            </SortHeader>
            <SortHeader k="mcap" right sort={sort} setSort={setSort}>
              Market cap
            </SortHeader>
            <SortHeader k="pop" right sort={sort} setSort={setSort}>
              Popularity
            </SortHeader>
            {!compact ? <SortHeader k="released" sort={sort} setSort={setSort}>Released</SortHeader> : null}
            <th className="px-3 py-2.5 text-right text-xs font-normal text-sub">Last 7 days</th>
            {!compact ? <th className="px-3 py-2.5" /> : null}
          </tr>
        </thead>
        <tbody>
          {ranked.map((r) => (
            <tr key={r.a.symbol} className="cursor-pointer border-b border-edge/30 hover:bg-raised/60" onClick={() => router.push(`/trade/${r.a.symbol}`)}>
              <td className="num px-3 py-2 text-xs text-sub">{r.rank}</td>
              <td className="px-3 py-2">
                <div className="flex items-center gap-2.5">
                  <AssetIcon symbol={r.a.symbol} org={r.a.org} size={26} />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-semibold text-ink">{r.a.symbol}</span>
                      {r.a.retired ? <Badge tone="down">Retired</Badge> : null}
                      {r.a.halted ? <Badge tone="down">Halted</Badge> : null}
                      {r.a.custom ? <Badge tone="gold">New</Badge> : null}
                    </div>
                    <div className="max-w-[220px] truncate text-xs text-sub">
                      {r.a.name} · {r.a.org}
                    </div>
                  </div>
                </div>
              </td>
              <td className="num px-3 py-2 text-right text-sm text-ink">£{fmtPrice(r.price)}</td>
              <td className="px-3 py-2 text-right text-sm">
                <Change value={r.ch24} />
              </td>
              {!compact ? (
                <td className="px-3 py-2 text-right text-sm">
                  <Change value={r.ch7} />
                </td>
              ) : null}
              <td className="num px-3 py-2 text-right text-sm text-ink">{fmtCompact(r.vol)}</td>
              <td className="num px-3 py-2 text-right text-sm text-ink">{fmtCompact(r.mcap)}</td>
              <td className="px-3 py-2 text-right">
                <div className="flex items-center justify-end gap-2">
                  <span className="num text-xs text-gold">{r.pop.toFixed(1)}</span>
                  <span className="h-1.5 w-14 overflow-hidden rounded bg-hover">
                    <span className="block h-full bg-gold/80" style={{ width: `${Math.min(100, r.pop)}%` }} />
                  </span>
                </div>
              </td>
              {!compact ? <td className="whitespace-nowrap px-3 py-2 text-xs text-sub">{releaseLabel(r.a.released)}</td> : null}
              <td className="px-3 py-2 text-right">
                <span className="inline-block">
                  <Sparkline data={r.spark} width={110} height={32} />
                </span>
              </td>
              {!compact ? (
                <td className="px-3 py-2 text-right">
                  <Link href={`/trade/${r.a.symbol}`} onClick={(e) => e.stopPropagation()} className="rounded border border-edge px-2.5 py-1 text-xs text-gold hover:border-gold">
                    Trade
                  </Link>
                </td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Squarified treemap layout (Bruls, Huizing & van Wijk). */
function squarify<T>(items: { v: number; d: T }[], box: Rect): (Rect & { d: T })[] {
  const total = items.reduce((s, i) => s + i.v, 0);
  if (!total) return [];
  const scale = (box.w * box.h) / total;
  const queue = items.map((i) => ({ area: i.v * scale, d: i.d })).filter((i) => i.area > 0);
  const out: (Rect & { d: T })[] = [];
  let rect = { ...box };
  let row: typeof queue = [];
  const worst = (r: typeof queue, side: number) => {
    const s = r.reduce((a, b) => a + b.area, 0);
    const mx = Math.max(...r.map((x) => x.area));
    const mn = Math.min(...r.map((x) => x.area));
    return Math.max((side * side * mx) / (s * s), (s * s) / (side * side * mn));
  };
  const layout = (r: typeof queue) => {
    const s = r.reduce((a, b) => a + b.area, 0);
    if (rect.w >= rect.h) {
      const w = s / rect.h;
      let y = rect.y;
      for (const it of r) {
        const h = it.area / w;
        out.push({ x: rect.x, y, w, h, d: it.d });
        y += h;
      }
      rect = { x: rect.x + w, y: rect.y, w: rect.w - w, h: rect.h };
    } else {
      const h = s / rect.w;
      let x = rect.x;
      for (const it of r) {
        const w = it.area / h;
        out.push({ x, y: rect.y, w, h, d: it.d });
        x += w;
      }
      rect = { x: rect.x, y: rect.y + h, w: rect.w, h: rect.h - h };
    }
  };
  while (queue.length) {
    const side = Math.min(rect.w, rect.h);
    const next = queue[0];
    if (!row.length || worst([...row, next], side) <= worst(row, side)) {
      row.push(next);
      queue.shift();
    } else {
      layout(row);
      row = [];
    }
  }
  if (row.length) layout(row);
  return out;
}

function heatColor(ch: number): string {
  const c = Math.max(-1, Math.min(1, ch / 0.06));
  const mix = (a: number[], b: number[], t: number) => a.map((x, i) => Math.round(x + (b[i] - x) * t));
  const base = [43, 49, 57];
  const rgb = c >= 0 ? mix(base, [14, 203, 129], c * 0.85) : mix(base, [246, 70, 93], -c * 0.85);
  return `rgb(${rgb.join(',')})`;
}

export function Heatmap({ rows, count = 60 }: { rows: Row[]; count?: number }) {
  const W = 1200;
  const H = 560;
  const top = useMemo(() => [...rows].sort((a, b) => b.mcap - a.mcap).slice(0, count), [rows, count]);
  const rects = useMemo(() => squarify(top.map((r) => ({ v: r.mcap, d: r })), { x: 0, y: 0, w: W, h: H }), [top]);
  return (
    <div className="w-full overflow-hidden rounded-md">
      <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img" aria-label="Market heatmap by market cap, coloured by 24h change">
        {rects.map((r) => {
          const big = r.w > 70 && r.h > 40;
          // Fit the ticker inside its tile.
          const fs = Math.max(8, Math.min(28, Math.sqrt(r.w * r.h) / 6, (r.w - 8) / (r.d.a.symbol.length * 0.66)));
          return (
            <a key={r.d.a.symbol} href={`/trade/${r.d.a.symbol}`}>
              <g>
                <rect x={r.x + 1} y={r.y + 1} width={Math.max(0, r.w - 2)} height={Math.max(0, r.h - 2)} rx={3} fill={heatColor(r.d.ch24)} className="transition hover:opacity-80" />
                <title>{`${r.d.a.name}: £${fmtPrice(r.d.price)} (${fmtPct(r.d.ch24)})`}</title>
                {r.w > 34 && r.h > 18 ? (
                  <text x={r.x + r.w / 2} y={r.y + r.h / 2 - (big ? fs * 0.25 : -fs * 0.35)} textAnchor="middle" fill="#fff" fontSize={fs} fontWeight={700}>
                    {r.d.a.symbol}
                  </text>
                ) : null}
                {big ? (
                  <text x={r.x + r.w / 2} y={r.y + r.h / 2 + fs * 0.85} textAnchor="middle" fill="#ffffffcc" fontSize={fs * 0.6}>
                    {fmtPct(r.d.ch24)}
                  </text>
                ) : null}
              </g>
            </a>
          );
        })}
      </svg>
    </div>
  );
}

export function MarketsView() {
  const rows = useRows();
  const { user } = useAuth();
  const [cat, setCat] = useState<Category | 'all' | 'fav' | 'open'>('all');
  const [q, setQ] = useState('');
  const [view, setView] = useState<'table' | 'heatmap'>('table');
  const fav = new Set(user?.watchlist ?? []);
  const filtered = rows.filter((r) => {
    if (cat === 'fav' && !fav.has(r.a.symbol)) return false;
    if (cat === 'open' && !r.a.open) return false;
    if (cat !== 'all' && cat !== 'fav' && cat !== 'open' && r.a.category !== cat) return false;
    const s = q.trim().toLowerCase();
    return !s || r.a.symbol.toLowerCase().includes(s) || r.a.name.toLowerCase().includes(s) || r.a.org.toLowerCase().includes(s);
  });
  const totalCap = rows.reduce((s, r) => s + r.mcap, 0);
  const totalVol = rows.reduce((s, r) => s + r.vol, 0);
  const capWeighted = totalCap ? rows.reduce((s, r) => s + r.ch24 * r.mcap, 0) / totalCap : 0;
  const gainers = [...rows].sort((a, b) => b.ch24 - a.ch24).slice(0, 5);
  const losers = [...rows].sort((a, b) => a.ch24 - b.ch24).slice(0, 5);
  const hot = [...rows].sort((a, b) => b.vol - a.vol).slice(0, 5);
  return (
    <div className="mx-auto max-w-[1500px] px-3 py-6 md:px-6">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Markets</h1>
          <p className="mt-1 text-sm text-sub">
            {rows.length} AI models and tools, priced live by their popularity since launch. Total AI market cap <span className="num text-ink">{fmtCompact(totalCap)}</span> (
            <Change value={capWeighted} />
            ), 24h volume <span className="num text-ink">{fmtCompact(totalVol)}</span>.
          </p>
        </div>
      </div>
      <div className="mb-5 grid gap-3 md:grid-cols-3">
        <MiniList title="🔥 Hot (24h volume)" rows={hot} />
        <MiniList title="Top gainers" rows={gainers} />
        <MiniList title="Top losers" rows={losers} />
      </div>
      <div className="rounded-md border border-edge/60 bg-panel">
        <div className="flex flex-wrap items-center gap-2 border-b border-edge/60 px-3 py-2">
          <div className="flex flex-1 gap-1 overflow-x-auto">
            {(['fav', 'all', 'open', ...CATEGORY_ORDER] as const).map((c) => (
              <button key={c} onClick={() => setCat(c)} className={clsx('shrink-0 rounded px-2.5 py-1 text-sm', cat === c ? 'bg-hover text-gold' : 'text-sub hover:text-ink')}>
                {c === 'fav' ? '★ Watchlist' : c === 'all' ? 'All' : c === 'open' ? 'Open weights' : CATEGORY_LABEL[c]}
              </button>
            ))}
          </div>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search models" className="w-44 rounded border border-edge bg-base px-2 py-1 text-sm outline-none focus:border-gold" />
          <div className="flex rounded border border-edge">
            {(['table', 'heatmap'] as const).map((v) => (
              <button key={v} onClick={() => setView(v)} className={clsx('px-2.5 py-1 text-xs capitalize', view === v ? 'bg-hover text-ink' : 'text-sub')}>
                {v}
              </button>
            ))}
          </div>
        </div>
        {view === 'table' ? (
          filtered.length ? (
            <MarketTable rows={filtered} />
          ) : (
            <Empty>{cat === 'fav' ? 'Your watchlist is empty. Star a market on its trading page.' : 'No markets match your filters.'}</Empty>
          )
        ) : (
          <div className="p-3">
            <Heatmap rows={filtered} count={80} />
            <p className="mt-2 text-xs text-faint">Tile size = market cap, colour = 24h change. Top 80 shown.</p>
          </div>
        )}
      </div>
    </div>
  );
}

export function MiniList({ title, rows }: { title: string; rows: Row[] }) {
  return (
    <div className="rounded-md border border-edge/60 bg-panel p-3">
      <div className="mb-2 text-sm font-semibold">{title}</div>
      {rows.map((r) => (
        <Link key={r.a.symbol} href={`/trade/${r.a.symbol}`} className="flex items-center justify-between rounded px-1 py-1.5 text-sm hover:bg-hover">
          <span className="flex items-center gap-2">
            <AssetIcon symbol={r.a.symbol} org={r.a.org} size={20} />
            <span className="font-medium">{r.a.symbol}</span>
          </span>
          <span className="num text-ink">£{fmtPrice(r.price)}</span>
          <Change value={r.ch24} className="w-16 text-right" />
        </Link>
      ))}
      {!rows.length ? <Empty>Loading…</Empty> : null}
    </div>
  );
}
