'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { buyEstimate, r8, floor8 } from '@/lib/core/preview';
import { roundToTick } from '@/lib/market/format';
import { api } from '@/lib/client/api';
import { quote, slippage } from '@/lib/market/engine';
import { clsx, fmtGBP, fmtPrice, fmtQty, priceDecimals } from '@/lib/market/format';
import type { AccountSnapshot, OrderDoc } from '@/lib/core/types';
import { useAuth } from '../providers/auth';
import { useMarket, useNow } from '../providers/market';
import { useToast } from '../providers/toast';
import { Button, Panel, Tabs, Modal } from '../ui';

type OType = 'limit' | 'market' | 'stop_limit';

export function OrderForm({ symbol, guided = false, className }: { symbol: string; guided?: boolean; className?: string }) {
  const { map, adj, state, error } = useMarket();
  const now = useNow();
  const { user, account, openAuth, refreshAccount } = useAuth();
  const [type, setType] = useState<OType>(guided ? 'market' : 'limit');
  const [side, select] = useState<'buy' | 'sell'>('buy');
  const a = map.get(symbol);
  const q = useMemo(() => (a && now ? quote(a, now, adj.get(symbol)) : null), [a, now, adj, symbol]);
  const halted = state.settings.tradingHalted || a?.halted;
  const toast = useToast();

  const resetDemo = async () => {
    if (!confirm('Cancel open orders, clear holdings and reset your practice balance?')) return;
    try {
      await api('/api/account/reset', { body: {} });
      await refreshAccount();
      toast({ kind: 'success', title: 'Demo funds restored', desc: `Your balance is back to ${fmtGBP(state.settings.startingBalance, 0)}.` });
    } catch (e) {
      toast({ kind: 'error', title: 'Reset failed', desc: e instanceof Error ? e.message : undefined });
    }
  };

  return (
    <Panel className={className}>
      <div className="flex flex-wrap items-center justify-between gap-1 border-b border-edge/60 px-3 py-2">
        {guided ? (
          <Tabs
            tabs={[
              { id: 'buy', label: 'Buy' },
              { id: 'sell', label: 'Sell' },
            ]}
            value={side}
            onChange={select}
          />
        ) : (
          <Tabs
            size="sm"
            tabs={[
              { id: 'limit', label: 'Limit' },
              { id: 'market', label: 'Market' },
              { id: 'stop_limit', label: 'Stop-Limit' },
            ]}
            value={type}
            onChange={setType}
          />
        )}
        <span className="text-[11px] text-sub">Commission {(state.settings.feeRate * 100).toFixed(2)}% per trade</span>
      </div>
      {account?.exhausted ? (
        <div className="m-3 rounded-md border border-gold/40 bg-gold/10 p-3 text-sm">
          <div className="font-semibold text-gold">Your demo funds are used up</div>
          <p className="mt-1 text-xs text-sub">
            You no longer have enough balance to place a trade. Reset your demo account to start again with {fmtGBP(state.settings.startingBalance, 0)}.
          </p>
          <Button className="mt-2 px-3 py-1.5 text-xs" onClick={resetDemo}>
            Reset demo account
          </Button>
        </div>
      ) : null}
      {user && !account && (
        <div role="status" className="p-3 text-sm">
          Waiting for current account data.{' '}
          <button className="text-gold" onClick={() => void refreshAccount()}>
            Retry
          </button>
        </div>
      )}
      {halted ? (
        <div className="m-3 rounded border border-down/40 bg-down/10 px-3 py-2 text-xs text-down">Trading in this market is halted by the exchange.</div>
      ) : null}
      <div className={clsx('grid gap-4 p-3', !guided && 'md:grid-cols-2')}>
        {(guided ? [side] : (['buy', 'sell'] as const)).map((s) => (
          <SideForm
            key={[symbol, type, s].join('-')}
            guided={guided}
            side={s}
            type={type}
            symbol={symbol}
            q={q}
            account={account}
            disabled={!!halted || (!!user && (!account || !!error))}
          />
        ))}
      </div>
      {!guided && type !== 'market' && (
        <p className="px-3 pb-3 text-xs text-sub">
          A limit order can stay open. Funds or units are reserved until filled or cancelled. Orders are checked when your account refreshes and during
          scheduled matching.
        </p>
      )}
      {!user ? (
        <div className="flex items-center justify-center gap-2 border-t border-edge/60 px-3 py-3 text-sm">
          <Button variant="outline" className="px-3 py-1.5" onClick={() => openAuth('login')}>
            Log in
          </Button>
          <span className="text-sub">or</span>
          <Button className="px-3 py-1.5" onClick={() => openAuth('register')}>
            Sign up for {fmtGBP(state.settings.startingBalance, 0)} demo funds
          </Button>
        </div>
      ) : null}
    </Panel>
  );
}

function SideForm({
  guided,
  side,
  type,
  symbol,
  q,
  account,
  disabled,
}: {
  guided: boolean;
  side: 'buy' | 'sell';
  type: OType;
  symbol: string;
  q: ReturnType<typeof quote> | null;
  account: AccountSnapshot | null;
  disabled: boolean;
}) {
  const { map, state } = useMarket();
  const { refreshAccount, user, openAuth } = useAuth();
  const toast = useToast();
  const a = map.get(symbol)!;
  // null = follow the live market price until the trader sets a price.
  const [priceInput, setPriceInput] = useState<string | null>(null);
  const [stop, setStop] = useState('');
  const [edit, setEdit] = useState<{ field: 'amount' | 'total'; value: string }>(
    guided && side === 'buy' ? { field: 'total', value: '25' } : { field: 'amount', value: '' },
  );
  const [review, setReview] = useState<{ mid: number; fee: number; uid: string; limit: number } | null>(null);
  const [receipt, received] = useState<OrderDoc | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const feeRate = state.settings.feeRate;
  const d = q ? priceDecimals(q.mid) : 2;
  const price = priceInput ?? (q && Number.isFinite(q.mid) ? q.mid.toFixed(d) : '');

  useEffect(() => {
    const onSet = (e: Event) => {
      const p = (e as CustomEvent<number>).detail;
      if (type !== 'market' && Number.isFinite(p)) setPriceInput(p.toFixed(priceDecimals(p)));
    };
    window.addEventListener('aix:setprice', onSet);
    return () => window.removeEventListener('aix:setprice', onSet);
  }, [type]);

  const execPrice = useMemo(() => {
    if (!q) return NaN;
    if (type === 'market') return side === 'buy' ? q.ask : q.bid;
    return roundToTick(Number(price), q.mid);
  }, [q, type, side, price]);

  const holding = account?.holdings.find((h) => h.symbol === symbol);
  const available = side === 'buy' ? (account?.cash ?? 0) : (holding?.qty ?? 0);

  // The field the trader typed in is kept; the other one is derived from the price.
  const editNum = Number(edit.value);
  const budget = edit.field === 'total' && side === 'buy' ? editNum : undefined;
  const limit = type === 'market' ? null : execPrice;
  const resting = !!q && (type === 'stop_limit' || (type === 'limit' && (side === 'buy' ? execPrice < q.ask : execPrice > q.bid)));
  const units = edit.field === 'amount' ? editNum : editNum / execPrice;
  const buy = q && execPrice > 0 ? buyEstimate(a, q, feeRate, limit, resting, units, budget) : null;
  const qtyNum = side === 'buy' ? (buy?.qty ?? 0) : floor8(units);
  const slip = q && !resting ? slippage(a, q.mid, qtyNum * (side === 'buy' ? q.ask : q.bid)) : 0;
  const px = side === 'buy' ? (buy?.px ?? 0) : resting ? execPrice : Math.max(limit ?? 0, (q?.bid ?? 0) * (1 - slip));
  const gross = r8(qtyNum * px);
  const fee = r8(gross * feeRate);
  const net = side === 'buy' ? (buy?.cost ?? 0) : r8(gross - fee);
  const valid = Number.isFinite(net) && net > 0 && qtyNum > 0;
  const amount = edit.field === 'amount' ? edit.value : valid ? String(qtyNum) : '';
  const total = edit.field === 'total' ? edit.value : valid ? (side === 'buy' ? net : gross).toFixed(2) : '';
  const setPct = (pct: number) =>
    setEdit(side === 'buy' ? { field: 'total', value: String(floor8(available * pct)) } : { field: 'amount', value: String(floor8(available * pct)) });
  const changed = !!review && (review.uid !== (user?.id ?? '') || review.fee !== feeRate || Math.abs((q?.mid ?? 0) / review.mid - 1) > 0.005);
  const submit = async () => {
    setErr(null);
    if (!q || busy || disabled) return;
    if (!valid) return setErr('Enter a positive amount.');
    if (gross + 1e-8 < state.settings.minOrderGBP) return setErr('Minimum before fees is ' + fmtGBP(state.settings.minOrderGBP));
    if (account && side === 'buy' && (net > available || (budget ?? 0) > available))
      return setErr('Spend exceeds available cash. Choose 100% to use your balance.');
    if (account && side === 'sell' && qtyNum > available) return setErr('You do not have enough available units.');
    if (type === 'stop_limit' && !(Number(stop) > 0)) return setErr('Enter a valid stop price');
    if (!review || changed) {
      if (type !== 'market') setPriceInput(String(execPrice));
      setReview({ uid: user?.id ?? '', mid: q.mid, fee: feeRate, limit: execPrice });
      return;
    }
    if (!user) {
      setReview(null);
      openAuth('login');
      return;
    }
    const body: Record<string, unknown> = { symbol, side, type, reviewedMid: review.mid, reviewedFee: review.fee };
    if (type !== 'market') {
      const p = Number(price);
      if (!(p > 0)) return setErr('Enter a valid price');
      body.price = p;
    }
    if (type === 'stop_limit') {
      const sp = Number(stop);
      if (!(sp > 0)) return setErr('Enter a valid stop price');
      body.stopPrice = sp;
    }
    if (budget !== undefined) body.quoteQty = budget;
    else body.qty = qtyNum;
    setReview(null);
    received(null);
    setBusy(true);
    try {
      const r = await api<{ order: OrderDoc; filled: boolean }>('/api/orders', { body });
      const o = r.order;
      toast(
        r.filled
          ? {
              kind: 'success',
              title: `${side === 'buy' ? 'Bought' : 'Sold'} ${fmtQty(o.qty)} ${symbol}`,
              desc: `at £${fmtPrice(o.avgPrice)} · commission ${fmtGBP(o.fee ?? 0, 4)}`,
            }
          : {
              kind: 'info',
              title: `${type === 'stop_limit' ? 'Stop-limit' : 'Limit'} ${side} order placed`,
              desc: `${fmtQty(o.qty)} ${symbol} @ £${fmtPrice(o.price)}`,
            },
      );
      setEdit({ field: 'amount', value: '' });
      received(o);
      if (!(await refreshAccount())) setErr('Order accepted. Refresh the account before placing another.');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Order failed');
    } finally {
      setBusy(false);
    }
  };

  const input = 'num w-full bg-transparent text-right text-sm text-ink outline-none placeholder:text-faint';
  const row = 'flex items-center gap-2 rounded-md border border-edge bg-base px-3 py-2 focus-within:border-gold';
  return (
    <div className="space-y-2">
      <div className="flex justify-between text-[11px] text-sub">
        <span>{user ? 'Available' : 'Preview only'}</span>
        <span className="num text-ink">{!user ? 'Virtual funds' : side === 'buy' ? fmtGBP(available) : `${fmtQty(available)} ${symbol}`}</span>
      </div>
      {type === 'stop_limit' ? (
        <label className={row}>
          <span className="w-12 shrink-0 text-xs text-sub">Stop</span>
          <input
            className={input}
            inputMode="decimal"
            value={stop}
            onChange={(e) => setStop(e.target.value)}
            placeholder={side === 'buy' ? 'above price' : 'below price'}
            disabled={disabled}
          />
          <span className="text-xs text-sub">GBP</span>
        </label>
      ) : null}
      <label className={row}>
        <span className="w-12 shrink-0 text-xs text-sub">Price</span>
        {type === 'market' ? (
          <span className="num w-full text-right text-sm text-sub">Market (~{fmtPrice(execPrice)})</span>
        ) : (
          <input className={input} inputMode="decimal" value={price} onChange={(e) => setPriceInput(e.target.value)} disabled={disabled} />
        )}
        <span className="text-xs text-sub">GBP</span>
      </label>
      {(!guided || side === 'sell') && (
        <label className={row}>
          <span className="w-12 shrink-0 text-xs text-sub">Units</span>
          <input
            className={input}
            inputMode="decimal"
            value={amount}
            onChange={(e) => setEdit({ field: 'amount', value: e.target.value })}
            placeholder="0"
            disabled={disabled}
          />
          <span className="text-xs text-sub">{symbol}</span>
        </label>
      )}
      {account && (
        <div className="flex items-center gap-1">
          {[0.25, 0.5, 0.75, 1].map((p) => (
            <button
              key={p}
              type="button"
              disabled={disabled}
              onClick={() => setPct(p)}
              className="flex-1 rounded border border-edge py-0.5 text-[11px] text-sub hover:border-sub hover:text-ink disabled:opacity-40"
            >
              {p * 100}%
            </button>
          ))}
        </div>
      )}
      {(!guided || side === 'buy') && (
        <label className={row}>
          <span className="shrink-0 text-xs text-sub">{side === 'buy' ? 'Spend incl. fee' : 'Gross proceeds'}</span>
          <input
            className={input}
            inputMode="decimal"
            value={total}
            onChange={(e) => setEdit({ field: 'total', value: e.target.value })}
            placeholder="0.00"
            disabled={disabled}
          />
          <span className="text-xs text-sub">GBP</span>
        </label>
      )}
      <div className="space-y-0.5 text-[11px] text-sub">
        <div className="flex justify-between">
          <span>Est. commission ({(feeRate * 100).toFixed(2)}%)</span>
          <span className="num">{fmtGBP(fee, 4)}</span>
        </div>
        {type === 'market' && slip > 0.0001 ? (
          <div className="flex justify-between">
            <span>Est. slippage</span>
            <span className="num">{(slip * 100).toFixed(3)}%</span>
          </div>
        ) : null}
      </div>
      {valid && (
        <p className="text-xs leading-relaxed">
          {fmtQty(qtyNum)} units · {side === 'sell' ? 'Net proceeds' : resting ? 'Reserved' : 'Est. debit'} {fmtGBP(net)}
        </p>
      )}
      {receipt && (
        <p role="status" className="text-sm">
          {receipt.status === 'filled' ? 'Filled' : 'Order placed'} · {fmtQty(receipt.qty)} units{' '}
          <Link className="text-gold" href={'/portfolio/#order-' + receipt.id}>
            View order
          </Link>
        </p>
      )}
      {err ? (
        <div role="alert" className="rounded border border-down/40 bg-down/10 px-2 py-1.5 text-[11px] text-down">
          {err}
        </div>
      ) : null}
      <Button variant={side === 'buy' ? 'up' : 'down'} className="w-full" disabled={disabled || busy} onClick={submit}>
        {busy ? 'Placing…' : `${user ? 'Review' : 'Preview'} ${side} · ${symbol}`}
      </Button>
      <Modal open={!!review} title={'Review practice ' + side} onClose={() => setReview(null)}>
        <div className="space-y-3 text-sm">
          <p className="text-gold">
            {symbol} · {type.replace('_', ' ')} · Simulation
          </p>
          <p>
            {fmtQty(qtyNum)} units at approximately £{fmtPrice(px)} per unit
          </p>
          {type === 'stop_limit' && <p>Stop £{stop}</p>}
          <p>
            Fee {fmtGBP(fee, 4)} · {side === 'sell' ? 'Net proceeds' : resting ? 'Cash reserved' : 'Estimated debit'} {fmtGBP(net)}
          </p>
          {account && <p>Available after {side === 'buy' ? fmtGBP(available - net) : fmtQty(available - qtyNum) + ' units'}</p>}
          <p className="text-sub">
            {resting ? 'Your order can remain open. Cancel it to release the reservation.' : 'Prices update while you review. The final fill may differ.'}
          </p>
          {!user && <p>No order has been placed. Sign in to continue and review again.</p>}
          {changed && <p role="alert">Quote or fees changed. Review again before confirming.</p>}
          {err && <p role="alert">{err}</p>}
          <Button disabled={disabled || busy || !valid} onClick={submit}>
            {changed ? 'Refresh review' : !user ? 'Log in to continue' : 'Confirm practice ' + side}
          </Button>
          <button className="ml-4 text-gold" onClick={() => setReview(null)}>
            Edit
          </button>
        </div>
      </Modal>
      <p className={clsx('text-center text-[10px] text-faint', type === 'market' ? '' : 'invisible')}>
        Market orders use the simulated quote and include slippage.
      </p>
    </div>
  );
}
