'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { Star, useClientValue, remember } from '../preferences';
import { CATEGORY_LABEL } from '@/lib/catalog/types';
import { releaseLabel } from '@/lib/market/assets';
import { buildCandles, popularity } from '@/lib/market/engine';
import { clsx, fmtCompact, fmtDateTime, fmtGBP, fmtPct, fmtPrice, isDown } from '@/lib/market/format';
import type { TradeDoc } from '@/lib/core/types';
import { NewsList } from '../NewsList';
import { useAuth } from '../providers/auth';
import { useMarket, useTicker } from '../providers/market';
import { Sparkline } from '../ui';
import type { ChartLine } from '../TradingChart';
import dynamic from 'next/dynamic';
const TradingChart = dynamic(() => import('../TradingChart').then((m) => m.TradingChart), {
  ssr: false,
  loading: () => <p className="p-4">Loading chart…</p>,
});
import { AssetIcon, Badge, Empty, LivePrice, Panel } from '../ui';
import { AccountPanel, useHistory } from './AccountPanel';
import { MarketSelector, OrderBook, RecentTrades } from './MarketPanels';
import { OrderForm } from './OrderForm';

export function TradeView({ symbol }: { symbol: string }) {
  const { map, ready } = useMarket();
  const { user, openOrders, accountVersion } = useAuth();
  const a = map.get(symbol);
  const trades = useHistory('trades', accountVersion, !!user, 500) as TradeDoc[];

  const lines = useMemo<ChartLine[]>(() => {
    const out: ChartLine[] = openOrders
      .filter((o) => o.symbol === symbol && o.price)
      .map((o) => ({
        price: o.price!,
        color: o.side === 'buy' ? '#0ecb81' : '#f6465d',
        title: `${o.side === 'buy' ? 'BUY' : 'SELL'} ${o.type === 'stop_limit' ? 'STOP-LMT' : 'LMT'}`,
      }));
    for (const al of user?.alerts ?? [])
      if (al.symbol === symbol && !al.triggeredAt) out.push({ price: al.price, color: '#f5b83d', title: `ALERT ${al.condition}` });
    return out;
  }, [openOrders, user?.alerts, symbol]);
  const markers = useMemo(
    () => trades.filter((t) => t.symbol === symbol).map((t) => ({ ts: t.ts, side: t.side, price: t.price, qty: t.qty })),
    [trades, symbol],
  );

  const mode = useClientValue(() => new URLSearchParams(location.search).get('mode') || localStorage.getItem('ann.mode') || 'guided');
  const [override, choose] = useState('');
  const guided = (override || mode) !== 'pro';
  useEffect(() => {
    if (ready && a && !a.hidden) remember('last', symbol);
  }, [ready, a, symbol]);
  if (!ready) return <div className="p-8 text-center text-sm text-sub">Loading market…</div>;
  if (!a || a.hidden) {
    return (
      <div className="mx-auto max-w-lg p-10 text-center">
        <h1 className="text-xl font-semibold">Market not found</h1>
        <p className="mt-2 text-sm text-sub">There is no listed market for “{symbol}”.</p>
        <Link href="/markets" className="mt-4 inline-block text-gold hover:underline">
          Browse all markets
        </Link>
      </div>
    );
  }
  return (
    <div className="mx-auto max-w-[1920px] space-y-1 p-1">
      <div className="flex flex-wrap items-center justify-between gap-2 bg-panel px-3 py-2">
        <span className="text-xs text-gold">Simulation · Virtual funds only</span>
        <div>
          {['Guided', 'Pro'].map((label) => (
            <button
              key={label}
              aria-pressed={guided === (label === 'Guided')}
              onClick={() => {
                choose(label.toLowerCase());
                remember('mode', label.toLowerCase());
              }}
              className="rounded px-4 py-2 text-sm aria-pressed:bg-gold aria-pressed:text-black"
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <AssetHeader symbol={symbol} />
      {guided ? (
        <div className="mx-auto grid max-w-5xl grid-cols-1 gap-3 py-2 md:grid-cols-2">
          <OrderForm key={symbol} guided symbol={symbol} />
          <GuidedChart symbol={symbol} />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-1 xl:grid-cols-[300px_minmax(0,1fr)_300px]">
          <div className="order-1 flex min-w-0 flex-col gap-1 xl:order-2">
            <div className="h-[440px] overflow-hidden rounded-md border border-edge/60 md:h-[540px]">
              <TradingChart symbol={symbol} lines={lines} markers={markers} />
            </div>
            <OrderForm symbol={symbol} />
          </div>
          <OrderBook symbol={symbol} className="order-2 xl:order-1 xl:h-[930px]" />
          <div className="order-3 flex min-w-0 flex-col gap-1 xl:h-[930px]">
            <MarketSelector current={symbol} className="h-[460px] shrink-0" />
            <RecentTrades symbol={symbol} className="h-[400px] xl:h-auto xl:flex-1" />
          </div>
        </div>
      )}
      <AccountPanel symbol={symbol} />
      <div className="grid grid-cols-1 gap-1 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Panel title={`${a.name} in the news`} bodyClass="max-h-[520px] overflow-y-auto">
          <NewsList params={{ symbol }} limit={30} emptyHint={`No recent stories mention ${a.name}.`} />
        </Panel>
        <AssetAbout symbol={symbol} />
      </div>
    </div>
  );
}

function GuidedChart({ symbol }: { symbol: string }) {
  const { stats, price, change24 } = useTicker(symbol);
  const { assets } = useMarket();
  const [second, compare] = useState('');
  const other = useTicker(second);
  return (
    <section className="min-w-0 rounded-md border border-edge bg-panel p-4">
      <h2 className="font-semibold">Last 7 days · {symbol}</h2>
      {stats && (
        <div className="my-3 overflow-hidden">
          <Sparkline data={stats.spark} width={280} height={90} />
        </div>
      )}
      <p className="text-sm">
        £{fmtPrice(price)} · {fmtPct(change24)} over 24 hours
      </p>
      <label className="mt-4 block text-sm text-sub">
        Compare daily change
        <select className="mt-1 w-full rounded bg-raised p-2" value={second} onChange={(e) => compare(e.target.value)}>
          <option value="">Choose another model</option>
          {assets
            .filter((a) => a.symbol !== symbol)
            .map((a) => (
              <option key={a.symbol} value={a.symbol}>
                {a.name} · {a.symbol}
              </option>
            ))}
        </select>
      </label>
      {second && (
        <p className="mt-2 text-gold">
          {second} · £{fmtPrice(other.price)} · {fmtPct(other.change24)}
        </p>
      )}
      <details className="mt-3 text-sm leading-relaxed text-sub">
        <summary className="cursor-pointer text-gold">How this price works</summary>Modelled popularity, supply, simulated fluctuations and exchange
        adjustments shape the price. Headlines alone do not explain individual moves. The spread is the gap between the buy and sell prices. Larger orders
        can move the simulated execution price.
        {stats && (
          <table className="mt-2 w-full">
            <caption>24 hour range</caption>
            <tbody>
              <tr>
                <th>Low</th>
                <td>£{fmtPrice(stats.low24)}</td>
              </tr>
              <tr>
                <th>High</th>
                <td>£{fmtPrice(stats.high24)}</td>
              </tr>
            </tbody>
          </table>
        )}
      </details>
    </section>
  );
}
function AssetHeader({ symbol }: { symbol: string }) {
  const { map } = useMarket();
  const a = map.get(symbol)!;
  const { price, change24, stats } = useTicker(symbol);
  const up = !isDown(change24);
  const pop = stats?.pop ?? NaN;
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-md border border-edge/60 bg-panel px-4 py-2.5">
      <div className="flex items-center gap-3">
        <AssetIcon symbol={a.symbol} org={a.org} size={34} />
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-lg font-bold">
              {a.symbol}
              <span className="text-sub">/GBP</span>
            </h1>
            <Star symbol={symbol} />
          </div>
          <div className="text-xs text-sub">
            {a.name} · {a.org}
          </div>
        </div>
      </div>
      <div>
        <LivePrice value={price} className={clsx('text-2xl font-semibold', up ? 'text-up' : 'text-down')} />
        <div className="num text-xs text-sub">≈ {fmtGBP(price, price < 1 ? 5 : 2)}</div>
      </div>
      <HeaderStat label="24h change">
        <span className={clsx('num', up ? 'text-up' : 'text-down')}>
          {stats ? `${fmtPrice(price - stats.open24, price)} ` : ''}
          {fmtPct(change24)}
        </span>
      </HeaderStat>
      <HeaderStat label="24h high">{fmtPrice(stats ? Math.max(stats.high24, price) : NaN)}</HeaderStat>
      <HeaderStat label="24h low">{fmtPrice(stats ? Math.min(stats.low24, price) : NaN)}</HeaderStat>
      <HeaderStat label="24h volume (GBP)">{fmtCompact(stats?.volume24, false)}</HeaderStat>
      <HeaderStat label="Market cap">{fmtCompact(stats?.mcap)}</HeaderStat>
      <HeaderStat label="Popularity index">
        <span className="flex items-center gap-2">
          <span className="num text-gold">{Number.isFinite(pop) ? pop.toFixed(1) : '—'}</span>
          <span className="h-1.5 w-16 overflow-hidden rounded bg-hover">
            <span className="block h-full bg-gold" style={{ width: `${Math.min(100, pop || 0)}%` }} />
          </span>
        </span>
      </HeaderStat>
      <div className="ml-auto flex flex-wrap items-center gap-1.5">
        <Badge>{CATEGORY_LABEL[a.category]}</Badge>
        <Badge tone="blue">Since {releaseLabel(a.released)}</Badge>
        {a.open ? <Badge tone="up">Open weights</Badge> : null}
        {a.retired ? <Badge tone="down">Retired {releaseLabel(a.retired)}</Badge> : null}
        {a.halted ? <Badge tone="down">Halted</Badge> : null}
      </div>
    </div>
  );
}

function HeaderStat({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-[11px] text-sub">{label}</div>
      <div className="num text-sm text-ink">{children}</div>
    </div>
  );
}

function AssetAbout({ symbol }: { symbol: string }) {
  const { map, adj, assets, serverNow } = useMarket();
  const a = map.get(symbol)!;
  const adjs = adj.get(symbol);
  const facts = useMemo(() => {
    const now = serverNow();
    const weekly = buildCandles(a, '1w', now, adjs, 3200);
    let ath = { p: -Infinity, t: 0 };
    let atl = { p: Infinity, t: 0 };
    for (const c of weekly) {
      if (c.high > ath.p) ath = { p: c.high, t: c.time * 1000 };
      if (c.low < atl.p) atl = { p: c.low, t: c.time * 1000 };
    }
    let peak = { v: 0, t: 0 };
    const step = Math.max(86_400_000, (now - a.launch) / 400);
    for (let tt = a.launch; tt <= now; tt += step) {
      const v = popularity(a, tt);
      if (v > peak.v) peak = { v, t: tt };
    }
    return { ath, atl, peak };
  }, [a, adjs, serverNow]);
  const family = a.family ? assets.filter((x) => x.family === a.family).sort((x, y) => x.launch - y.launch) : [];
  const notices = (adjs ?? []).filter((x) => x.publicNote).sort((x, y) => y.createdAt - x.createdAt);
  return (
    <Panel title={`About ${a.name}`} bodyClass="max-h-[520px] overflow-y-auto p-4 text-sm">
      <p className="leading-relaxed text-ink/90">{a.desc}</p>
      <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
        <Fact k="Developer" v={a.org} />
        <Fact k="Released" v={releaseLabel(a.released)} />
        <Fact k="Category" v={CATEGORY_LABEL[a.category]} />
        <Fact k="Type" v={a.kind === 'milestone' ? 'Historic milestone' : a.kind[0].toUpperCase() + a.kind.slice(1)} />
        <Fact k="Weights" v={a.open === true ? 'Open' : a.open === false ? 'Closed' : '—'} />
        <Fact k="Status" v={a.retired ? `Retired ${releaseLabel(a.retired)}` : a.halted ? 'Trading halted' : 'Active'} />
        <Fact k="All-time high" v={`£${fmtPrice(facts.ath.p)} (${new Date(facts.ath.t).getUTCFullYear()})`} />
        <Fact k="All-time low" v={`£${fmtPrice(facts.atl.p)} (${new Date(facts.atl.t).getUTCFullYear()})`} />
        <Fact
          k="Peak popularity"
          v={`${facts.peak.v.toFixed(1)} (${new Date(facts.peak.t).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })})`}
        />
        <Fact k="Circulating supply" v={`${fmtCompact(a.supply, false)} ${a.symbol}`} />
      </dl>
      {family.length > 1 ? (
        <div className="mt-4">
          <div className="mb-1 text-xs font-semibold text-sub">Model family</div>
          <div className="flex flex-wrap gap-1">
            {family.map((f) => (
              <Link
                key={f.symbol}
                href={`/trade/${f.symbol}`}
                className={clsx('rounded px-2 py-0.5 text-[11px]', f.symbol === a.symbol ? 'bg-gold/20 text-gold' : 'bg-hover text-ink hover:text-gold')}
              >
                {f.name}
              </Link>
            ))}
          </div>
        </div>
      ) : null}
      <div className="mt-4">
        <div className="mb-1 text-xs font-semibold text-sub">Market notices</div>
        {notices.length ? (
          <ul className="space-y-1.5">
            {notices.map((n) => (
              <li key={n.id} className="rounded border border-edge/60 bg-base px-2 py-1.5 text-xs">
                <span className="text-faint">{fmtDateTime(n.createdAt)} · </span>
                {n.publicNote}
              </li>
            ))}
          </ul>
        ) : (
          <Empty>No exchange notices for this market.</Empty>
        )}
      </div>
      <p className="mt-4 text-[11px] leading-relaxed text-faint">
        Price is driven by the AI Popularity Index — a model of public attention to {a.name} since its release — plus market noise. It is not a real
        security.
      </p>
    </Panel>
  );
}

function Fact({ k, v }: { k: string; v: string }) {
  return (
    <div>
      <dt className="text-faint">{k}</dt>
      <dd className="num text-ink">{v}</dd>
    </div>
  );
}
