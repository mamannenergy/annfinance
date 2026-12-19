'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { CATEGORY_LABEL, CATEGORY_ORDER, type Category } from '@/lib/catalog/types';
import { orderBook, priceAt, recentTrades } from '@/lib/market/engine';
import { clsx, fmtCompact, fmtPct, fmtPrice, fmtQty, fmtTime, isDown } from '@/lib/market/format';
import { useAuth } from '../providers/auth';
import { useMarket, useNow, useStats } from '../providers/market';
import { Empty, Panel } from '../ui';

export function setOrderPrice(price: number) {
  window.dispatchEvent(new CustomEvent('aix:setprice', { detail: price }));
}

export function OrderBook({ symbol, className }: { symbol: string; className?: string }) {
  const { map, adj } = useMarket();
  const now = useNow();
  const stats = useStats().get(symbol);
  const a = map.get(symbol);
  const [view, setView] = useState<'both' | 'bids' | 'asks'>('both');
  const book = useMemo(() => (a && now ? orderBook(a, now, adj.get(symbol), 16) : null), [a, now, adj, symbol]);
  if (!a || !book || !Number.isFinite(book.mid))
    return (
      <Panel title="Simulated order book" className={className}>
        <Empty>Waiting for prices…</Empty>
      </Panel>
    );
  const asksN = view === 'both' ? 12 : view === 'asks' ? 24 : 0;
  const bidsN = view === 'both' ? 12 : view === 'bids' ? 24 : 0;
  const asks = book.asks.slice(0, asksN);
  const bids = book.bids.slice(0, bidsN);
  const maxCum = Math.max(
    asks.reduce((s, x) => s + x.qty, 0),
    bids.reduce((s, x) => s + x.qty, 0),
  );
  const cumulative = (xs: { price: number; qty: number }[]) => xs.map((x, i) => ({ ...x, cum: xs.slice(0, i + 1).reduce((s, y) => s + y.qty, 0) }));
  const askRows = cumulative(asks).reverse();
  const bidRows = cumulative(bids);
  const dir = stats ? book.mid >= stats.open24 : true;
  return (
    <Panel
      className={className}
      title="Simulated order book"
      right={
        <div className="flex gap-1">
          {(['both', 'bids', 'asks'] as const).map((v) => (
            <button
              key={v}
              onClick={() => setView(v)}
              className={clsx('rounded px-1.5 py-0.5 text-[10px] uppercase', view === v ? 'bg-hover text-ink' : 'text-faint hover:text-sub')}
            >
              {v}
            </button>
          ))}
        </div>
      }
    >
      <div className="grid grid-cols-3 px-3 py-1.5 text-[11px] text-faint">
        <span>Price (GBP)</span>
        <span className="text-right">Amount ({a.symbol})</span>
        <span className="text-right">Total (GBP)</span>
      </div>
      <div className="text-xs">
        {askRows.map((r, i) => (
          <BookRow key={`a${i}`} price={r.price} qty={r.qty} depth={r.cum / maxCum} side="sell" refPrice={book.mid} />
        ))}
      </div>
      <div className="flex items-center gap-2 border-y border-edge/60 px-3 py-2">
        <span className={clsx('num text-lg font-semibold', dir ? 'text-up' : 'text-down')}>{fmtPrice(book.mid)}</span>
        <span className={clsx('text-xs', dir ? 'text-up' : 'text-down')}>{dir ? '↑' : '↓'}</span>
        <span className="num ml-auto text-[11px] text-sub">Spread {(book.spread * 100).toFixed(3)}%</span>
      </div>
      <div className="text-xs">
        {bidRows.map((r, i) => (
          <BookRow key={`b${i}`} price={r.price} qty={r.qty} depth={r.cum / maxCum} side="buy" refPrice={book.mid} />
        ))}
      </div>
    </Panel>
  );
}

function BookRow({ price, qty, depth, side, refPrice }: { price: number; qty: number; depth: number; side: 'buy' | 'sell'; refPrice: number }) {
  return (
    <button
      onClick={() => setOrderPrice(price)}
      className="relative grid w-full grid-cols-3 px-3 py-[3px] text-left hover:bg-hover"
      title="Click to use this price"
    >
      <span
        className={clsx('absolute inset-y-0 right-0', side === 'buy' ? 'bg-up/10' : 'bg-down/10')}
        style={{ width: `${Math.min(100, depth * 100)}%` }}
        aria-hidden
      />
      <span className={clsx('num relative', side === 'buy' ? 'text-up' : 'text-down')}>{fmtPrice(price, refPrice)}</span>
      <span className="num relative text-right text-ink">{fmtQty(qty)}</span>
      <span className="num relative text-right text-sub">{fmtCompact(qty * price, false)}</span>
    </button>
  );
}

export function RecentTrades({ symbol, className }: { symbol: string; className?: string }) {
  const { map, adj } = useMarket();
  const now = useNow();
  const a = map.get(symbol);
  const trades = useMemo(() => (a && now ? recentTrades(a, now, adj.get(symbol), 30) : []), [a, now, adj, symbol]);
  return (
    <Panel title="Simulated trades" className={className} bodyClass="overflow-y-auto">
      <div className="grid grid-cols-3 px-3 py-1.5 text-[11px] text-faint">
        <span>Price (GBP)</span>
        <span className="text-right">Amount</span>
        <span className="text-right">Time</span>
      </div>
      {trades.map((t, i) => (
        <div key={`${t.t}-${i}`} className="grid grid-cols-3 px-3 py-[3px] text-xs">
          <span className={clsx('num', t.side === 'buy' ? 'text-up' : 'text-down')}>{fmtPrice(t.price)}</span>
          <span className="num text-right text-ink">{fmtQty(t.qty)}</span>
          <span className="num text-right text-sub">{fmtTime(t.t)}</span>
        </div>
      ))}
      {!trades.length ? <Empty>No trades yet</Empty> : null}
    </Panel>
  );
}

type SortKey = 'symbol' | 'price' | 'change' | 'volume';

export function MarketSelector({ current, className }: { current: string; className?: string }) {
  const { assets, adj } = useMarket();
  const stats = useStats();
  const now = useNow();
  const { user } = useAuth();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<Category | 'all' | 'fav'>('all');
  const [sort, setSort] = useState<{ k: SortKey; dir: 1 | -1 }>({ k: 'volume', dir: -1 });
  const fav = new Set(user?.watchlist ?? []);
  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return assets
      .filter((a) => stats.has(a.symbol))
      .filter((a) => (cat === 'all' ? true : cat === 'fav' ? fav.has(a.symbol) : a.category === cat))
      .filter((a) => !s || a.symbol.toLowerCase().includes(s) || a.name.toLowerCase().includes(s))
      .map((a) => {
        const st = stats.get(a.symbol)!;
        const p = now ? priceAt(a, now, adj.get(a.symbol)) : st.price;
        return { a, p, ch: st.open24 > 0 ? p / st.open24 - 1 : 0, vol: st.volume24 };
      })
      .sort((x, y) => {
        const v =
          sort.k === 'symbol' ? x.a.symbol.localeCompare(y.a.symbol) : sort.k === 'price' ? x.p - y.p : sort.k === 'change' ? x.ch - y.ch : x.vol - y.vol;
        return v * sort.dir;
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assets, stats, now, adj, q, cat, sort, user?.watchlist]);
  const header = (k: SortKey, label: string, right?: boolean) => (
    <button
      onClick={() => setSort((s) => ({ k, dir: s.k === k ? (s.dir === 1 ? -1 : 1) : -1 }))}
      className={clsx('text-[11px] text-faint hover:text-sub', right && 'text-right')}
    >
      {label}
      {sort.k === k ? (sort.dir === 1 ? ' ▲' : ' ▼') : ''}
    </button>
  );
  return (
    <Panel className={className} bodyClass="flex min-h-0 flex-col">
      <div className="p-2">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label="Search trading pairs"
          placeholder="Search"
          className="w-full rounded border border-edge bg-base px-2 py-1.5 text-xs outline-none focus:border-gold"
        />
      </div>
      <div className="flex gap-1 overflow-x-auto px-2 pb-1 text-[11px]">
        {(['fav', 'all', ...CATEGORY_ORDER] as const).map((c) => (
          <button
            key={c}
            onClick={() => setCat(c)}
            className={clsx('shrink-0 rounded px-1.5 py-0.5', cat === c ? 'text-gold' : 'text-sub hover:text-ink')}
          >
            {c === 'fav' ? '★' : c === 'all' ? 'All' : CATEGORY_LABEL[c]}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-[1fr_auto_auto] gap-2 px-3 py-1">
        {header('symbol', 'Pair')}
        {header('price', 'Price', true)}
        {header('change', '24h', true)}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {rows.map((r) => (
          <Link
            key={r.a.symbol}
            href={`/trade/${r.a.symbol}`}
            className={clsx('grid grid-cols-[1fr_auto_auto] items-center gap-2 px-3 py-1 text-xs hover:bg-hover', r.a.symbol === current && 'bg-hover')}
          >
            <span className="truncate">
              {fav.has(r.a.symbol) ? <span className="text-gold">★ </span> : null}
              <span className="font-medium text-ink">{r.a.symbol}</span>
              <span className="text-faint">/GBP</span>
            </span>
            <span className="num text-right text-ink">{fmtPrice(r.p)}</span>
            <span className={clsx('num w-[58px] text-right', isDown(r.ch) ? 'text-down' : 'text-up')}>{fmtPct(r.ch)}</span>
          </Link>
        ))}
        {!rows.length ? <Empty>{cat === 'fav' ? 'Star a market to add it here.' : 'No markets match.'}</Empty> : null}
      </div>
    </Panel>
  );
}
