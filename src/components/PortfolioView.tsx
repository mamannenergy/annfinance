'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { api } from '@/lib/client/api';
import { priceAt } from '@/lib/market/engine';
import { clsx, fmtGBP, fmtPct, roundDp } from '@/lib/market/format';
import type { OrderDoc, TradeDoc } from '@/lib/core/types';
import { useAuth } from './providers/auth';
import { useMarket } from './providers/market';
import { useToast } from './providers/toast';
import { HoldingsTable, TradesTable, useHistory } from './trade/AccountPanel';
import { MiniAreaChart } from './TradingChart';
import { Button, Empty, Panel, Stat, Tabs } from './ui';

const DONUT = ['#f5b83d', '#2962ff', '#0ecb81', '#e040fb', '#29b6f6', '#ff9800', '#f6465d', '#26c6da', '#b388ff', '#8bc34a'];

export function PortfolioView() {
  const { user, loading, account, openAuth, accountVersion, refreshAccount } = useAuth();
  const { map, adj, serverNow, state } = useMarket();
  const toast = useToast();
  const [tab, setTab] = useState<'holdings' | 'trades' | 'orders'>('holdings');
  const trades = useHistory('trades', accountVersion, !!user, 2000) as TradeDoc[];
  useEffect(() => {
    const timer = setTimeout(() => {
      if (location.hash.startsWith('#order-')) setTab('orders');
    }, 0);
    return () => clearTimeout(timer);
  }, []);
  const orders = useHistory('orders', accountVersion, !!user && tab === 'orders', 300) as OrderDoc[];
  useEffect(() => {
    if (location.hash.startsWith('#order-')) document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: 'center' });
  }, [orders.length]);

  // Rebuild the equity curve by replaying fills against historical prices.
  const curve = useMemo(() => {
    if (!user || !account) return [];
    const start = user.resetAt ?? user.createdAt;
    const fills = trades.filter((t) => t.ts >= start).sort((a, b) => a.ts - b.ts);
    const now = serverNow();
    const step = Math.max(5_000, (now - start) / 160);
    const out: { time: number; value: number }[] = [];
    let cash = account.startingBalance;
    const pos = new Map<string, number>();
    let i = 0;
    for (let t = start; t <= now; t += step) {
      while (i < fills.length && fills[i].ts <= t) {
        const f = fills[i++];
        cash += f.side === 'buy' ? -(f.gross + f.fee) : f.gross - f.fee;
        pos.set(f.symbol, (pos.get(f.symbol) ?? 0) + (f.side === 'buy' ? f.qty : -f.qty));
      }
      let v = cash;
      for (const [s, q] of pos) {
        const a = map.get(s);
        if (a && q > 1e-12) v += q * priceAt(a, t, adj.get(s));
      }
      out.push({ time: Math.floor(t / 1000), value: v });
    }
    out.push({ time: Math.floor(now / 1000), value: account.equity });
    const seen = new Set<number>();
    return out.filter((p) => (seen.has(p.time) ? false : (seen.add(p.time), true)));
  }, [user, account, trades, map, adj, serverNow]);

  if (loading) return <div className="p-10 text-center text-sm text-sub">Loading…</div>;
  if (!user) {
    return (
      <div className="mx-auto max-w-lg px-4 py-16 text-center">
        <h1 className="text-2xl font-bold">Your portfolio</h1>
        <p className="mt-3 text-sm text-sub">
          Create an account to get {fmtGBP(state.settings.startingBalance, 0)} in demo funds and start building an AI portfolio.
        </p>
        <div className="mt-6 flex justify-center gap-3">
          <Button onClick={() => openAuth('register')}>Sign up</Button>
          <Button variant="outline" onClick={() => openAuth('login')}>
            Log in
          </Button>
        </div>
      </div>
    );
  }
  if (!account)
    return (
      <div className="p-10 text-center text-sm text-sub">
        Waiting for current account data.{' '}
        <button className="text-gold" onClick={() => void refreshAccount()}>
          Retry
        </button>
      </div>
    );

  const slices = [
    ...account.holdings.map((h) => ({ label: h.symbol, value: h.value })),
    { label: 'Cash', value: account.cash + account.reservedCash },
  ].filter((s) => s.value > 0.005);
  const total = slices.reduce((s, x) => s + x.value, 0);
  const reset = async () => {
    if (!confirm('Reset your demo account? Open orders are cancelled, holdings are cleared and your balance returns to the starting amount.')) return;
    try {
      await api('/api/account/reset', { body: {} });
      await refreshAccount();
      toast({ kind: 'success', title: 'Demo account reset' });
    } catch (e) {
      toast({ kind: 'error', title: 'Reset failed', desc: e instanceof Error ? e.message : undefined });
    }
  };

  return (
    <div className="mx-auto max-w-[1500px] px-3 py-6 md:px-6">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Portfolio</h1>
          <p className="mt-1 text-sm text-sub">
            Demo account · started with {fmtGBP(account.startingBalance, 0)}
            {user.resets ? ` · reset ${user.resets} time${user.resets === 1 ? '' : 's'}` : ''}
          </p>
        </div>
        <Button variant="outline" onClick={reset}>
          Reset demo funds
        </Button>
      </div>
      {account.exhausted ? (
        <div className="mb-4 rounded-md border border-gold/40 bg-gold/10 p-4 text-sm">
          <span className="font-semibold text-gold">Your demo funds are used up.</span>{' '}
          <span className="text-sub">Reset your account to start again with {fmtGBP(state.settings.startingBalance, 0)}.</span>
        </div>
      ) : null}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Stat
          label="Total equity"
          value={fmtGBP(account.equity)}
          sub={
            <span className={roundDp(account.pnl, 2) < 0 ? 'text-down' : 'text-up'}>
              {fmtGBP(account.pnl)} ({fmtPct(account.returnPct)})
            </span>
          }
        />
        <Stat label="Available cash" value={fmtGBP(account.cash)} sub={<span className="text-sub">{fmtGBP(account.reservedCash)} in open orders</span>} />
        <Stat
          label="Holdings value"
          value={fmtGBP(account.holdingsValue)}
          sub={<span className={account.unrealizedPnl >= 0 ? 'text-up' : 'text-down'}>Unrealised {fmtGBP(account.unrealizedPnl)}</span>}
        />
        <Stat
          label="Realised P&L"
          value={<span className={account.realizedPnl >= 0 ? 'text-up' : 'text-down'}>{fmtGBP(account.realizedPnl)}</span>}
          sub={
            <span className="text-sub">
              {account.tradeCount} trade{account.tradeCount === 1 ? '' : 's'}
            </span>
          }
        />
        <Stat
          label="Commission paid"
          value={fmtGBP(account.feesPaid, 4)}
          sub={<span className="text-sub">{(account.feeRate * 100).toFixed(2)}% per trade</span>}
        />
      </div>
      <div className="mt-4 grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Panel title="Equity curve" right={<span className="text-xs text-sub">replayed from your fills</span>} className="h-[340px]">
          {curve.length >= 2 ? (
            <MiniAreaChart data={curve} className="h-[290px] w-full" color={account.pnl >= 0 ? '#0ecb81' : '#f6465d'} />
          ) : (
            <Empty>{trades.length ? 'Building your equity curve…' : 'Make a trade to start your equity curve.'}</Empty>
          )}
        </Panel>
        <Panel title="Allocation" className="h-[340px]">
          {total > 0 ? (
            <div className="flex h-[290px] items-center gap-4 p-4">
              <Donut slices={slices} total={total} />
              <ul className="min-w-0 flex-1 space-y-1 overflow-y-auto text-xs" style={{ maxHeight: 250 }}>
                {slices.map((s, i) => (
                  <li key={s.label} className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: s.label === 'Cash' ? '#5e6673' : DONUT[i % DONUT.length] }} />
                    {s.label === 'Cash' ? (
                      <span>Cash</span>
                    ) : (
                      <Link href={`/trade/${s.label}`} className="hover:text-gold">
                        {s.label}
                      </Link>
                    )}
                    <span className="num ml-auto text-sub">{((s.value / total) * 100).toFixed(1)}%</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <Empty>No funds.</Empty>
          )}
        </Panel>
      </div>
      <Panel className="mt-4">
        <div className="border-b border-edge/60 px-3 py-2">
          <Tabs
            size="sm"
            value={tab}
            onChange={setTab}
            tabs={[
              { id: 'holdings', label: `Holdings (${account.holdings.length})` },
              { id: 'trades', label: 'Trade history' },
              { id: 'orders', label: 'Order history' },
            ]}
          />
        </div>
        <div className="max-h-[520px] overflow-auto">
          {tab === 'holdings' ? (
            <HoldingsTable rows={account.holdings} />
          ) : tab === 'trades' ? (
            <TradesTable rows={trades} />
          ) : orders.length ? (
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-panel text-faint">
                <tr>
                  {['Date', 'Pair', 'Type', 'Side', 'Price', 'Amount', 'Status'].map((h) => (
                    <th key={h} className="px-3 py-2 text-left font-normal">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {orders.map((o) => (
                  <tr key={o.id} id={'order-' + o.id} className="target:bg-gold/20 border-t border-edge/40">
                    <td className="px-3 py-1.5 text-sub">{new Date(o.createdAt).toLocaleString('en-GB')}</td>
                    <td className="px-3 py-1.5">{o.symbol}/GBP</td>
                    <td className="px-3 py-1.5">{o.type.replace('_', '-')}</td>
                    <td className={clsx('px-3 py-1.5', o.side === 'buy' ? 'text-up' : 'text-down')}>{o.side}</td>
                    <td className="num px-3 py-1.5">{o.avgPrice ?? o.price ?? '—'}</td>
                    <td className="num px-3 py-1.5">{o.qty}</td>
                    <td className="px-3 py-1.5 capitalize">{o.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <Empty>No orders yet.</Empty>
          )}
        </div>
      </Panel>
    </div>
  );
}

function Donut({ slices, total }: { slices: { label: string; value: number }[]; total: number }) {
  const R = 70;
  const C = 2 * Math.PI * R;
  const offsets = slices.map((_, i) => slices.slice(0, i).reduce((s, x) => s + x.value / total, 0));
  return (
    <svg width="180" height="180" viewBox="0 0 180 180" className="shrink-0 max-[480px]:w-28" role="img" aria-label="Portfolio allocation">
      <g transform="translate(90 90) rotate(-90)">
        {slices.map((s, i) => (
          <circle
            key={s.label}
            r={R}
            fill="none"
            stroke={s.label === 'Cash' ? '#5e6673' : DONUT[i % DONUT.length]}
            strokeWidth="22"
            strokeDasharray={`${(s.value / total) * C} ${C}`}
            strokeDashoffset={-offsets[i] * C}
          />
        ))}
      </g>
      <text x="90" y="86" textAnchor="middle" fill="#848e9c" fontSize="11">
        Total
      </text>
      <text x="90" y="104" textAnchor="middle" fill="#eaecef" fontSize="15" fontWeight="700">
        {fmtGBP(total, 0)}
      </text>
    </svg>
  );
}
