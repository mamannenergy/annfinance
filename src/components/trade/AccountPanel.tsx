'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useStoredJSON } from '@/hooks/useClientState';
import { api } from '@/lib/client/api';
import { priceAt } from '@/lib/market/engine';
import { clsx, fmtDateTime, fmtGBP, fmtPct, fmtPrice, fmtQty } from '@/lib/market/format';
import type { OrderDoc, PriceAlert, TradeDoc } from '@/lib/core/types';
import { useAuth } from '../providers/auth';
import { useMarket, useNow } from '../providers/market';
import { useToast } from '../providers/toast';
import { Button, Empty, Panel, Tabs } from '../ui';

type Tab = 'open' | 'history' | 'trades' | 'holdings' | 'alerts';

const TYPE_LABEL: Record<OrderDoc['type'], string> = { market: 'Market', limit: 'Limit', stop_limit: 'Stop-Limit' };

export function useHistory(kind: 'orders' | 'trades', version: number, enabled: boolean, limit = 200) {
  const [rows, setRows] = useState<(OrderDoc | TradeDoc)[]>([]);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    api<{ orders?: OrderDoc[]; trades?: TradeDoc[] }>(`/api/account/${kind}?limit=${limit}`)
      .then((r) => alive && setRows((kind === 'orders' ? r.orders : r.trades) ?? []))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [kind, version, enabled, limit]);
  return rows;
}

export function AccountPanel({ symbol, className }: { symbol?: string; className?: string }) {
  const { user, account, openOrders, accountVersion, refreshAccount, openAuth } = useAuth();
  const [tab, setTab] = useState<Tab>('open');
  const [onlyThis, setOnlyThis] = useState(false);
  const toast = useToast();
  const orders = useHistory('orders', accountVersion, !!user && tab === 'history') as OrderDoc[];
  const trades = useHistory('trades', accountVersion, !!user && tab === 'trades') as TradeDoc[];
  const f = <T extends { symbol: string }>(xs: T[]) => (onlyThis && symbol ? xs.filter((x) => x.symbol === symbol) : xs);

  const cancel = async (id: string) => {
    try {
      await api(`/api/orders/${id}`, { method: 'DELETE' });
      toast({ kind: 'info', title: 'Order cancelled' });
      await refreshAccount();
    } catch (e) {
      toast({ kind: 'error', title: 'Cancel failed', desc: e instanceof Error ? e.message : undefined });
    }
  };
  const cancelAll = async () => {
    for (const o of f(openOrders)) await api(`/api/orders/${o.id}`, { method: 'DELETE' }).catch(() => undefined);
    await refreshAccount();
    toast({ kind: 'info', title: 'Orders cancelled' });
  };

  return (
    <Panel className={className}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-edge/60 px-3 py-2">
        <Tabs
          size="sm"
          value={tab}
          onChange={setTab}
          tabs={[
            { id: 'open', label: `Open orders (${openOrders.length})` },
            { id: 'history', label: 'Order history' },
            { id: 'trades', label: 'Trade history' },
            { id: 'holdings', label: 'Holdings' },
            { id: 'alerts', label: 'Price alerts' },
          ]}
        />
        {symbol ? (
          <label className="flex items-center gap-1.5 text-[11px] text-sub">
            <input type="checkbox" className="range-gold" checked={onlyThis} onChange={(e) => setOnlyThis(e.target.checked)} /> Hide other pairs
          </label>
        ) : null}
      </div>
      {!user ? (
        <Empty>
          <span>
            <button className="text-gold hover:underline" onClick={() => openAuth('login')}>
              Log in
            </button>{' '}
            or{' '}
            <button className="text-gold hover:underline" onClick={() => openAuth('register')}>
              create an account
            </button>{' '}
            to see your orders and holdings.
          </span>
        </Empty>
      ) : (
        <div className="max-h-[360px] overflow-auto">
          {tab === 'open' ? (
            <OrdersTable
              rows={f(openOrders)}
              open
              onCancel={cancel}
              extra={
                f(openOrders).length > 1 ? (
                  <Button variant="ghost" className="px-2 py-1 text-xs" onClick={cancelAll}>
                    Cancel all
                  </Button>
                ) : null
              }
            />
          ) : tab === 'history' ? (
            <OrdersTable rows={f(orders)} />
          ) : tab === 'trades' ? (
            <TradesTable rows={f(trades)} />
          ) : tab === 'holdings' ? (
            <HoldingsTable rows={account?.holdings ?? []} />
          ) : (
            <AlertsTable symbol={symbol} alerts={user.alerts ?? []} />
          )}
        </div>
      )}
    </Panel>
  );
}

const th = 'px-3 py-2 text-left text-[11px] font-normal text-faint whitespace-nowrap';
const td = 'px-3 py-1.5 text-xs whitespace-nowrap';

function OrdersTable({ rows, open, onCancel, extra }: { rows: OrderDoc[]; open?: boolean; onCancel?: (id: string) => void; extra?: React.ReactNode }) {
  if (!rows.length) return <Empty>{open ? 'You have no open orders.' : 'No orders yet.'}</Empty>;
  return (
    <table className="w-full">
      <thead className="sticky top-0 bg-panel">
        <tr>
          <th className={th}>Date</th>
          <th className={th}>Pair</th>
          <th className={th}>Type</th>
          <th className={th}>Side</th>
          <th className={th}>Price</th>
          {open ? <th className={th}>Trigger</th> : <th className={th}>Avg. fill</th>}
          <th className={th}>Amount</th>
          <th className={th}>Total</th>
          <th className={th}>{open ? 'Reserved' : 'Commission'}</th>
          <th className={th}>Status</th>
          <th className={`${th} text-right`}>{extra}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((o) => (
          <tr key={o.id} className="border-t border-edge/40 hover:bg-raised/50">
            <td className={`${td} text-sub`}>{fmtDateTime(o.createdAt)}</td>
            <td className={td}>
              <Link href={`/trade/${o.symbol}`} className="font-medium hover:text-gold">
                {o.symbol}/GBP
              </Link>
            </td>
            <td className={td}>{TYPE_LABEL[o.type]}</td>
            <td className={clsx(td, o.side === 'buy' ? 'text-up' : 'text-down')}>{o.side === 'buy' ? 'Buy' : 'Sell'}</td>
            <td className={`${td} num`}>{o.price ? fmtPrice(o.price) : 'Market'}</td>
            {open ? (
              <td className={`${td} num text-sub`}>
                {o.stopPrice ? `${o.side === 'buy' ? '≥' : '≤'} ${fmtPrice(o.stopPrice)}${o.triggered ? ' ✓' : ''}` : '—'}
              </td>
            ) : (
              <td className={`${td} num`}>{o.avgPrice ? fmtPrice(o.avgPrice) : '—'}</td>
            )}
            <td className={`${td} num`}>{fmtQty(o.qty)}</td>
            <td className={`${td} num`}>{fmtGBP(o.qty * (o.avgPrice ?? o.price ?? 0))}</td>
            <td className={`${td} num text-sub`}>
              {open ? (o.side === 'buy' ? fmtGBP(o.reservedCash ?? 0) : `${fmtQty(o.qty)} ${o.symbol}`) : o.fee !== undefined ? fmtGBP(o.fee, 4) : '—'}
            </td>
            <td className={td}>
              <span
                className={clsx(
                  'capitalize',
                  o.status === 'filled' ? 'text-up' : o.status === 'cancelled' ? 'text-sub' : o.status === 'open' ? 'text-gold' : 'text-down',
                )}
              >
                {o.status}
              </span>
              {o.cancelReason && o.status === 'cancelled' ? <span className="ml-1 text-[10px] text-faint">({o.cancelReason})</span> : null}
            </td>
            <td className={`${td} text-right`}>
              {open && onCancel ? (
                <button onClick={() => onCancel(o.id)} className="text-gold hover:underline">
                  Cancel
                </button>
              ) : null}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function TradesTable({ rows }: { rows: TradeDoc[] }) {
  if (!rows.length) return <Empty>No trades yet.</Empty>;
  return (
    <table className="w-full">
      <thead className="sticky top-0 bg-panel">
        <tr>
          <th className={th}>Time</th>
          <th className={th}>Pair</th>
          <th className={th}>Side</th>
          <th className={th}>Price</th>
          <th className={th}>Amount</th>
          <th className={th}>Total</th>
          <th className={th}>Commission</th>
          <th className={th}>Role</th>
          <th className={th}>Realised P&L</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((t) => (
          <tr key={t.id} className="border-t border-edge/40 hover:bg-raised/50">
            <td className={`${td} text-sub`}>{fmtDateTime(t.ts)}</td>
            <td className={td}>
              <Link href={`/trade/${t.symbol}`} className="font-medium hover:text-gold">
                {t.symbol}/GBP
              </Link>
            </td>
            <td className={clsx(td, t.side === 'buy' ? 'text-up' : 'text-down')}>{t.side === 'buy' ? 'Buy' : 'Sell'}</td>
            <td className={`${td} num`}>{fmtPrice(t.price)}</td>
            <td className={`${td} num`}>{fmtQty(t.qty)}</td>
            <td className={`${td} num`}>{fmtGBP(t.gross)}</td>
            <td className={`${td} num text-sub`}>{fmtGBP(t.fee, 4)}</td>
            <td className={`${td} capitalize text-sub`}>{t.liquidity}</td>
            <td className={clsx(td, 'num', t.realizedPnl === undefined ? 'text-faint' : t.realizedPnl >= 0 ? 'text-up' : 'text-down')}>
              {t.realizedPnl === undefined ? '—' : fmtGBP(t.realizedPnl)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function HoldingsTable({ rows }: { rows: { symbol: string; name: string; qty: number; reserved: number; avgCost: number }[] }) {
  const { map, adj } = useMarket();
  const now = useNow();
  if (!rows.length) return <Empty>You don&apos;t hold any AI assets yet.</Empty>;
  return (
    <table className="w-full">
      <thead className="sticky top-0 bg-panel">
        <tr>
          <th className={th}>Asset</th>
          <th className={th}>Amount</th>
          <th className={th}>In orders</th>
          <th className={th}>Avg. cost</th>
          <th className={th}>Price</th>
          <th className={th}>Value</th>
          <th className={th}>Unrealised P&L</th>
          <th className={th} />
        </tr>
      </thead>
      <tbody>
        {rows.map((h) => {
          const a = map.get(h.symbol);
          const p = a && now ? priceAt(a, now, adj.get(h.symbol)) : NaN;
          const qty = h.qty + h.reserved;
          const value = qty * p;
          const cost = qty * h.avgCost;
          const pnl = value - cost;
          return (
            <tr key={h.symbol} className="border-t border-edge/40 hover:bg-raised/50">
              <td className={td}>
                <Link href={`/trade/${h.symbol}`} className="font-medium hover:text-gold">
                  {h.symbol}
                </Link>{' '}
                <span className="text-sub">{h.name}</span>
              </td>
              <td className={`${td} num`}>{fmtQty(h.qty)}</td>
              <td className={`${td} num text-sub`}>{h.reserved ? fmtQty(h.reserved) : '—'}</td>
              <td className={`${td} num`}>{fmtPrice(h.avgCost)}</td>
              <td className={`${td} num`}>{fmtPrice(p)}</td>
              <td className={`${td} num`}>{fmtGBP(value)}</td>
              <td className={clsx(td, 'num', pnl >= 0 ? 'text-up' : 'text-down')}>
                {fmtGBP(pnl)} ({fmtPct(cost > 0 ? value / cost - 1 : 0)})
              </td>
              <td className={`${td} text-right`}>
                <Link href={`/trade/${h.symbol}`} className="text-gold hover:underline">
                  Trade
                </Link>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function AlertsTable({ symbol, alerts }: { symbol?: string; alerts: PriceAlert[] }) {
  const { user, setSession } = useAuth();
  const { map, adj } = useMarket();
  const now = useNow();
  const toast = useToast();
  const [prefs, save] = useStoredJSON('ann.alerts', { desktop: false, quiet: true });
  const [cond, setCond] = useState<'above' | 'below'>('above');
  const [price, setPrice] = useState('');
  const a = symbol ? map.get(symbol) : undefined;
  const cur = a && now ? priceAt(a, now, adj.get(a.symbol)) : NaN;
  const add = async () => {
    if (!symbol || !user) return;
    const p = Number(price);
    if (!(p > 0)) return toast({ kind: 'error', title: 'Enter a valid alert price' });
    try {
      const r = await api<{ alerts: PriceAlert[] }>('/api/account/alerts', { body: { action: 'add', symbol, condition: cond, price: p } });
      setSession({ ...user, alerts: r.alerts });
      setPrice('');

      toast({ kind: 'success', title: 'Alert created', desc: `${symbol} ${cond} £${fmtPrice(p)}` });
    } catch (e) {
      toast({ kind: 'error', title: 'Could not create alert', desc: e instanceof Error ? e.message : undefined });
    }
  };
  const remove = async (id: string) => {
    if (!user) return;
    const r = await api<{ alerts: PriceAlert[] }>('/api/account/alerts', { body: { action: 'remove', id } });
    setSession({ ...user, alerts: r.alerts });
  };
  return (
    <div>
      {symbol ? (
        <div className="flex flex-wrap items-center gap-2 border-b border-edge/40 px-3 py-2 text-xs">
          <span className="text-sub">Alert me when {symbol} is</span>
          <select
            aria-label="Alert direction"
            value={cond}
            onChange={(e) => setCond(e.target.value as 'above' | 'below')}
            className="rounded border border-edge bg-base px-2 py-1"
          >
            <option value="above">above</option>
            <option value="below">below</option>
          </select>
          <input
            aria-label="Alert price"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            placeholder={Number.isFinite(cur) ? fmtPrice(cur) : 'price'}
            className="num w-28 rounded border border-edge bg-base px-2 py-1 outline-none focus:border-gold"
          />
          <Button className="px-3 py-1 text-xs" onClick={add}>
            Add alert
          </Button>
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-3 p-3 text-xs">
        <label>
          <input
            type="checkbox"
            checked={prefs.desktop}
            onChange={async (e) => {
              if (!e.target.checked) return save({ ...prefs, desktop: false });
              if (typeof Notification !== 'undefined' && (await Notification.requestPermission()) === 'granted') save({ ...prefs, desktop: true });
              else toast({ kind: 'info', title: 'Browser notifications unavailable. In-app alerts remain active.' });
            }}
          />{' '}
          Desktop price alerts on this device
        </label>
        <label>
          <input type="checkbox" checked={prefs.quiet} onChange={(e) => save({ ...prefs, quiet: e.target.checked })} /> Quiet from 22:00 to 08:00 local
          time
        </label>
        <span>At most one desktop alert per minute while open.</span>
      </div>
      {!alerts.length ? (
        <Empty>No price alerts. Alerts trigger while the site is open in your browser.</Empty>
      ) : (
        <table className="w-full">
          <tbody>
            {alerts.map((al) => (
              <tr key={al.id} className="border-t border-edge/40">
                <td className={td}>
                  <Link href={`/trade/${al.symbol}`} className="font-medium hover:text-gold">
                    {al.symbol}
                  </Link>
                </td>
                <td className={`${td} text-sub`}>
                  {al.condition} £{fmtPrice(al.price)}
                </td>
                <td className={td}>
                  {al.triggeredAt ? <span className="text-up">Triggered {fmtDateTime(al.triggeredAt)}</span> : <span className="text-gold">Active</span>}
                </td>
                <td className={`${td} text-right`}>
                  <button onClick={() => remove(al.id)} className="text-sub hover:text-down">
                    Remove
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
