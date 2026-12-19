'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { CATALOG } from '@/lib/catalog/data';
import { priceAt } from '@/lib/market/engine';
import { fmtCompact, fmtGBP } from '@/lib/market/format';
import { MarketTable, MiniList, useRows } from './markets';
import { WatchReview } from './WatchReview';
import { NewsList } from './NewsList';
import { useAuth } from './providers/auth';
import { useMarket } from './providers/market';
import dynamic from 'next/dynamic';
const MiniAreaChart = dynamic(() => import('./TradingChart').then((m) => m.MiniAreaChart), { ssr: false });
import { Change, Panel } from './ui';

function useMarketCapHistory() {
  const { assets, adj, ready, serverNow } = useMarket();
  const [data, setData] = useState<{ time: number; value: number }[]>([]);
  useEffect(() => {
    if (!ready) return;
    let id = setTimeout(() => {
      const now = serverNow();
      const start = Date.UTC(2016, 0, 7);
      const week = 7 * 86_400_000;
      const out: { time: number; value: number }[] = [];
      let t = start;
      function batch() {
        const end = Math.min(now, t + 12 * week);
        for (; t <= end; t += week) {
          let cap = 0;
          for (const a of assets) if (a.launch <= t) cap += priceAt(a, t, adj.get(a.symbol)) * a.supply;
          out.push({ time: Math.floor(t / 1000), value: cap });
        }
        if (t <= now) {
          id = setTimeout(batch, 0);
          return;
        }
        let cap = 0;
        for (const a of assets) if (a.launch <= now) cap += priceAt(a, now, adj.get(a.symbol)) * a.supply;
        out.push({ time: Math.floor(now / 1000), value: cap });
        setData(out);
      }
      batch();
    }, 150);
    return () => clearTimeout(id);
  }, [ready, assets, adj, serverNow]);
  return data;
}

export function HomeView() {
  const rows = useRows();
  const { user, account } = useAuth();
  const { state } = useMarket();
  const history = useMarketCapHistory();
  const totalCap = rows.reduce((s, r) => s + r.mcap, 0);
  const totalVol = rows.reduce((s, r) => s + r.vol, 0);
  const capCh = totalCap ? rows.reduce((s, r) => s + r.ch24 * r.mcap, 0) / totalCap : 0;
  const gainers = useMemo(() => [...rows].sort((a, b) => b.ch24 - a.ch24).slice(0, 5), [rows]);
  const losers = useMemo(() => [...rows].sort((a, b) => a.ch24 - b.ch24).slice(0, 5), [rows]);
  const hot = useMemo(() => [...rows].sort((a, b) => b.vol - a.vol).slice(0, 5), [rows]);
  const fresh = useMemo(() => [...rows].sort((a, b) => b.a.launch - a.a.launch).slice(0, 5), [rows]);
  const start = state.settings.startingBalance;

  return (
    <div className="mx-auto max-w-[1500px] px-3 py-6 md:px-6">
      <section className="grid items-center gap-6 py-6 lg:grid-cols-[1.1fr_1fr]">
        <div>
          <h1 className="text-4xl font-extrabold leading-tight tracking-tight md:text-5xl">
            Explore AI popularity with <span className="text-gold">virtual money</span>.
          </h1>
          <p className="mt-4 max-w-xl text-base leading-relaxed text-sub">
            Compare AI tools, practise a trade and see how fees affect your result. Prices are simulated. Start with {fmtGBP(start, 0)} in virtual cash. No
            deposits or withdrawals.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            {user ? (
              <>
                <Link className="rounded-md bg-gold px-6 py-3 font-semibold text-black" href="/trade/">
                  Start trading
                </Link>
                <Link className="rounded-md border border-edge px-6 py-3 font-semibold hover:border-sub" href="/portfolio">
                  My portfolio {account ? `· ${fmtGBP(account.equity)}` : ''}
                </Link>
              </>
            ) : (
              <>
                <Link className="rounded-md bg-gold px-6 py-3 font-semibold text-black" href="/trade/CHATGPT/?mode=guided">
                  Try a practice trade
                </Link>
                <Link className="rounded-md border border-edge px-6 py-3 font-semibold hover:border-sub" href="/markets">
                  Explore markets
                </Link>
              </>
            )}
          </div>
          <dl className="mt-8 grid max-w-xl grid-cols-2 gap-4 sm:grid-cols-4">
            <HeroStat k="Markets" v={String(rows.length || CATALOG.length)} />
            <HeroStat k="AI market cap" v={rows.length ? fmtCompact(totalCap) : '…'} sub={rows.length ? <Change value={capCh} /> : null} />
            <HeroStat k="24h volume" v={rows.length ? fmtCompact(totalVol) : '…'} />
            <HeroStat k="History since" v="1958" />
          </dl>
        </div>
        <Panel title="Simulated AI market cap" right={<span className="text-xs text-sub">weekly since 2016</span>} className="h-[340px]">
          {history.length ? (
            <MiniAreaChart data={history} className="h-[290px] w-full" />
          ) : (
            <div className="flex h-[290px] items-center justify-center text-sm text-faint">Computing index…</div>
          )}
        </Panel>
      </section>

      <WatchReview />
      <section className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <MiniList title="🔥 Hot" rows={hot} />
        <MiniList title="Top gainers (24h)" rows={gainers} />
        <MiniList title="Top losers (24h)" rows={losers} />
        <MiniList title="New listings" rows={fresh} />
      </section>

      <section className="mt-8 grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Panel
          title="Top AI markets"
          right={
            <Link href="/markets" className="text-xs text-gold hover:underline">
              View all {rows.length || ''} →
            </Link>
          }
        >
          <MarketTable rows={rows} limit={15} compact />
        </Panel>
        <Panel
          title="Latest AI news"
          right={
            <Link href="/news" className="text-xs text-gold hover:underline">
              News terminal →
            </Link>
          }
          bodyClass="max-h-[760px] overflow-y-auto"
        >
          <NewsList params={{ category: 'all' }} limit={14} compact />
        </Panel>
      </section>

      <section className="mt-10 grid gap-3 md:grid-cols-2 lg:grid-cols-4">
        {[
          [
            'Pro-grade charts',
            'TradingView Lightweight Charts™ with 7 timeframes, candles, Heikin Ashi, MA/EMA, Bollinger Bands, VWAP, RSI, MACD, comparison and log scale.',
          ],
          [
            'Practice order types',
            `Market, limit and stop-limit orders with funds reserved on placement, a simulated order book, spread and slippage — and a ${Number((state.settings.feeRate * 100).toFixed(4))}% commission per trade.`,
          ],
          [
            'Popularity-driven prices',
            'Each asset tracks a modelled AI Popularity Index from its launch day to now. Successor models and shutdowns move prices like they move attention.',
          ],
          [
            'AI news and sentiment',
            'Headlines from Google News, Reuters, BBC, The Guardian, FT, TechCrunch, The Verge, arXiv and more — tagged to tickers and scored for sentiment.',
          ],
        ].map(([t, d]) => (
          <div key={t} className="rounded-md border border-edge/60 bg-panel p-5">
            <div className="text-sm font-semibold text-gold">{t}</div>
            <p className="mt-2 text-sm leading-relaxed text-sub">{d}</p>
          </div>
        ))}
      </section>
    </div>
  );
}

function HeroStat({ k, v, sub }: { k: string; v: string; sub?: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-sub">{k}</dt>
      <dd className="num mt-1 text-xl font-bold">{v}</dd>
      {sub ? <dd className="text-xs">{sub}</dd> : null}
    </div>
  );
}
