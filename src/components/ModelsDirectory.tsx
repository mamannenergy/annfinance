'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { CATEGORY_LABEL, CATEGORY_ORDER, type Category } from '@/lib/catalog/types';
import { releaseLabel } from '@/lib/market/assets';
import { popularity, priceAt } from '@/lib/market/engine';
import { clsx, fmtPrice } from '@/lib/market/format';
import { useMarket, useNow, useStats } from './providers/market';
import { AssetIcon, Badge, Change, Sparkline } from './ui';

const ERAS = [
  { id: 'all', label: 'All eras', from: 0, to: 9999 },
  { id: 'found', label: '1958–2011 Foundations', from: 1950, to: 2011 },
  { id: 'deep', label: '2012–2019 Deep learning', from: 2012, to: 2019 },
  { id: 'scale', label: '2020–2022 Scaling', from: 2020, to: 2022 },
  { id: 'boom', label: '2023–2024 Generative boom', from: 2023, to: 2024 },
  { id: 'agents', label: '2025–2026 Agents & reasoning', from: 2025, to: 2026 },
] as const;

export function ModelsDirectory() {
  const { assets, adj, serverNow, ready } = useMarket();
  const stats = useStats();
  const now = useNow();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<Category | 'all'>('all');
  const [era, setEra] = useState<(typeof ERAS)[number]['id']>('all');
  const [org, setOrg] = useState('all');
  const [openOnly, setOpenOnly] = useState(false);

  const orgs = useMemo(() => {
    const counts = new Map<string, number>();
    for (const a of assets) counts.set(a.org, (counts.get(a.org) ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1]).map(([o]) => o);
  }, [assets]);

  // Popularity since launch for every model (30 samples each).
  const curves = useMemo(() => {
    if (!ready) return new Map<string, number[]>();
    const t = serverNow();
    const m = new Map<string, number[]>();
    for (const a of assets) {
      const pts: number[] = [];
      const span = Math.max(1, t - a.launch);
      for (let i = 0; i <= 30; i++) {
        const v = popularity(a, a.launch + (span * i) / 30);
        if (Number.isFinite(v)) pts.push(v);
      }
      m.set(a.symbol, pts);
    }
    return m;
  }, [assets, ready, serverNow]);

  const e = ERAS.find((x) => x.id === era)!;
  const list = assets
    .filter((a) => {
      const y = Number(a.released.slice(0, 4));
      if (y < e.from || y > e.to) return false;
      if (cat !== 'all' && a.category !== cat) return false;
      if (org !== 'all' && a.org !== org) return false;
      if (openOnly && !a.open) return false;
      const s = q.trim().toLowerCase();
      return (
        !s || a.name.toLowerCase().includes(s) || a.org.toLowerCase().includes(s) || a.symbol.toLowerCase().includes(s) || a.desc.toLowerCase().includes(s)
      );
    })
    .sort((x, y) => y.launch - x.launch);

  const [limit, more] = useState(36);
  const byYear = new Map<number, typeof list>();
  for (const a of list.slice(0, limit)) {
    const y = Number(a.released.slice(0, 4));
    byYear.set(y, [...(byYear.get(y) ?? []), a]);
  }
  const perYear = useMemo(() => {
    const m = new Map<number, number>();
    for (const a of assets) {
      const y = Number(a.released.slice(0, 4));
      if (y >= 2012) m.set(y, (m.get(y) ?? 0) + 1);
    }
    return [...m].sort((a, b) => a[0] - b[0]);
  }, [assets]);
  const maxY = Math.max(1, ...perYear.map(([, n]) => n));

  return (
    <div className="mx-auto max-w-[1500px] px-3 py-6 md:px-6">
      <div className="grid gap-6 lg:grid-cols-[1fr_420px]">
        <div>
          <h1 className="text-2xl font-bold">AI models & tools directory</h1>
          <p className="mt-2 max-w-3xl text-sm leading-relaxed text-sub">
            Every listed AI system from the first learning machines of 1958 to the frontier models of December 2026 — {assets.length} in total. Each one
            trades on the exchange, and its chart follows its popularity from launch day to today.
          </p>
        </div>
        <div className="rounded-md border border-edge/60 bg-panel p-3">
          <div className="mb-2 text-xs text-sub">Listings by release year (2012 →)</div>
          <div className="flex h-24 items-end gap-1">
            {perYear.map(([y, n]) => (
              <div key={y} className="flex flex-1 flex-col items-center gap-1" title={`${y}: ${n}`}>
                <div className="w-full rounded-t bg-gold/70" style={{ height: `${(n / maxY) * 72}px` }} />
                <span className="text-[9px] text-faint">{String(y).slice(2)}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="sticky top-14 z-20 mt-5 flex flex-wrap items-center gap-2 rounded-md border border-edge/60 bg-panel/95 p-2 backdrop-blur">
        <input
          aria-label="Search model directory"
          value={q}
          onChange={(ev) => setQ(ev.target.value)}
          placeholder="Search models, labs, descriptions…"
          className="w-64 rounded border border-edge bg-base px-2.5 py-1.5 text-sm outline-none focus:border-gold"
        />
        <select
          aria-label="Release era"
          value={era}
          onChange={(ev) => setEra(ev.target.value as typeof era)}
          className="rounded border border-edge bg-base px-2 py-1.5 text-sm"
        >
          {ERAS.map((x) => (
            <option key={x.id} value={x.id}>
              {x.label}
            </option>
          ))}
        </select>
        <select
          aria-label="Model category"
          value={cat}
          onChange={(ev) => setCat(ev.target.value as Category | 'all')}
          className="rounded border border-edge bg-base px-2 py-1.5 text-sm"
        >
          <option value="all">All categories</option>
          {CATEGORY_ORDER.map((c) => (
            <option key={c} value={c}>
              {CATEGORY_LABEL[c]}
            </option>
          ))}
        </select>
        <select
          aria-label="Developer"
          value={org}
          onChange={(ev) => setOrg(ev.target.value)}
          className="max-w-[220px] rounded border border-edge bg-base px-2 py-1.5 text-sm"
        >
          <option value="all">All developers</option>
          {orgs.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-1.5 text-sm text-sub">
          <input type="checkbox" className="range-gold" checked={openOnly} onChange={(ev) => setOpenOnly(ev.target.checked)} /> Open weights only
        </label>
        <span className="ml-auto text-xs text-sub">
          {Math.min(limit, list.length)} of {list.length} shown
        </span>
      </div>

      <div className="mt-4 space-y-8">
        {[...byYear].map(([year, items]) => (
          <section key={year}>
            <h2 className="mb-3 flex items-baseline gap-3 border-b border-edge/60 pb-2">
              <span className="text-xl font-bold text-gold">{year}</span>
              <span className="text-xs text-sub">
                {items.length} release{items.length === 1 ? '' : 's'}
              </span>
            </h2>
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {items.map((a) => {
                const st = stats.get(a.symbol);
                const p = now ? priceAt(a, now, adj.get(a.symbol)) : NaN;
                const ch = st && st.open24 > 0 ? p / st.open24 - 1 : NaN;
                return (
                  <Link
                    key={a.symbol}
                    href={`/trade/${a.symbol}`}
                    className="group rounded-md border border-edge/60 bg-panel p-3 transition hover:border-gold/50"
                  >
                    <div className="flex items-start gap-3">
                      <AssetIcon symbol={a.symbol} org={a.org} size={32} />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-ink group-hover:text-gold">{a.name}</span>
                          <Badge>{CATEGORY_LABEL[a.category]}</Badge>
                          {a.open ? <Badge tone="up">Open</Badge> : null}
                          {a.retired ? <Badge tone="down">Retired</Badge> : null}
                        </div>
                        <div className="text-xs text-sub">
                          {a.org} · {releaseLabel(a.released)}
                        </div>
                      </div>
                    </div>
                    <p className="mt-2 line-clamp-2 min-h-[2.5rem] text-xs leading-relaxed text-sub">{a.desc}</p>
                    <div className="mt-2 flex items-end justify-between gap-2">
                      <div>
                        <div className="text-[10px] uppercase tracking-wide text-faint">Popularity since launch</div>
                        <Sparkline data={curves.get(a.symbol) ?? []} width={150} height={30} />
                      </div>
                      <div className="text-right">
                        <div className="text-[10px] text-faint">{a.symbol}/GBP</div>
                        <div className="num text-sm font-semibold">£{fmtPrice(p)}</div>
                        <Change value={ch} className={clsx('text-xs')} />
                      </div>
                    </div>
                  </Link>
                );
              })}
            </div>
          </section>
        ))}
        {!list.length ? <div className="py-10 text-center text-sm text-faint">No models match your filters.</div> : null}
      </div>
      {list.length > limit && (
        <button className="mt-5 p-3 text-gold" onClick={() => more(limit + 36)}>
          Load more models
        </button>
      )}
    </div>
  );
}
