'use client';

import { useEffect, useMemo, useState } from 'react';
import { api } from '@/lib/client/api';
import { quote, slippage } from '@/lib/market/engine';
import { clsx, fmtGBP, fmtPrice, fmtQty, priceDecimals } from '@/lib/market/format';
import type { AccountSnapshot, OrderDoc } from '@/lib/core/types';
import { useAuth } from '../providers/auth';
import { useMarket, useNow } from '../providers/market';
import { useToast } from '../providers/toast';
import { Button, Panel, Tabs } from '../ui';

type OType = 'limit' | 'market' | 'stop_limit';

export function OrderForm({ symbol, className }: { symbol: string; className?: string }) {
  const { map, adj, state } = useMarket();
  const now = useNow();
  const { user, account, openAuth, refreshAccount } = useAuth();
  const [type, setType] = useState<OType>('limit');
  const a = map.get(symbol);
  const q = useMemo(() => (a && now ? quote(a, now, adj.get(symbol)) : null), [a, now, adj, symbol]);
  const halted = state.settings.tradingHalted || a?.halted;
  const toast = useToast();

  const resetDemo = async () => {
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
      <div className="flex items-center justify-between border-b border-edge/60 px-3 py-2">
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
        <span className="text-[11px] text-sub">Commission {(state.settings.feeRate * 100).toFixed(2)}% per trade</span>
      </div>
      {account?.exhausted ? (
        <div className="m-3 rounded-md border border-gold/40 bg-gold/10 p-3 text-sm">
          <div className="font-semibold text-gold">Your demo funds are used up</div>
          <p className="mt-1 text-xs text-sub">You no longer have enough balance to place a trade. Reset your demo account to start again with {fmtGBP(state.settings.startingBalance, 0)}.</p>
          <Button className="mt-2 px-3 py-1.5 text-xs" onClick={resetDemo}>
            Reset demo account
          </Button>
        </div>
      ) : null}
      {halted ? <div className="m-3 rounded border border-down/40 bg-down/10 px-3 py-2 text-xs text-down">Trading in this market is halted by the exchange.</div> : null}
      <div className="grid gap-4 p-3 md:grid-cols-2">
        <SideForm key={`${symbol}-${type}-buy`} side="buy" type={type} symbol={symbol} q={q} account={account} disabled={!user || !!halted} />
        <SideForm key={`${symbol}-${type}-sell`} side="sell" type={type} symbol={symbol} q={q} account={account} disabled={!user || !!halted} />
      </div>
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

function SideForm({ side, type, symbol, q, account, disabled }: { side: 'buy' | 'sell'; type: OType; symbol: string; q: ReturnType<typeof quote> | null; account: AccountSnapshot | null; disabled: boolean }) {
  const { map, state } = useMarket();
  const { refreshAccount } = useAuth();
  const toast = useToast();
  const a = map.get(symbol)!;
  // null = follow the live market price until the trader sets a price.
  const [priceInput, setPriceInput] = useState<string | null>(null);
  const [stop, setStop] = useState('');
  const [edit, setEdit] = useState<{ field: 'amount' | 'total'; value: string }>({ field: 'amount', value: '' });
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
    return Number(price);
  }, [q, type, side, price]);

  const holding = account?.holdings.find((h) => h.symbol === symbol);
  const available = side === 'buy' ? account?.cash ?? 0 : holding?.qty ?? 0;

  // The field the trader typed in is kept; the other one is derived from the price.
  const editNum = Number(edit.value);
  const amount = edit.field === 'amount' ? edit.value : editNum > 0 && execPrice > 0 ? (editNum / execPrice).toFixed(6) : '';
  const total = edit.field === 'total' ? edit.value : editNum > 0 && execPrice > 0 ? (editNum * execPrice).toFixed(2) : '';

  const setPct = (pct: number) => {
    if (!(execPrice > 0) || !account) return;
    if (side === 'buy') {
      const spend = account.cash * pct;
      setEdit({ field: 'total', value: pct === 1 ? spend.toFixed(8) : (spend / (1 + feeRate)).toFixed(2) });
    } else {
      setEdit({ field: 'amount', value: pct === 1 ? String(holding?.qty ?? 0) : ((holding?.qty ?? 0) * pct).toFixed(6) });
    }
  };

  const qtyNum = Number(amount);
  const notional = edit.field === 'total' ? Number(total) : qtyNum * execPrice;
  const fee = Number.isFinite(notional) ? notional * feeRate : 0;
  const slip = q && Number.isFinite(notional) && type === 'market' ? slippage(a, q.mid, notional) : 0;

  const submit = async () => {
    setErr(null);
    if (!q) return;
    const body: Record<string, unknown> = { symbol, side, type };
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
    if (side === 'buy' && edit.field === 'total' && type === 'market') {
      const tv = Number(total);
      if (!(tv > 0)) return setErr('Enter a total');
      const cash = account?.cash ?? 0;
      // "100%" spends the whole balance including commission; otherwise commission is added on top.
      const spend = Math.abs(tv - cash) < 1e-6 ? tv : tv * (1 + feeRate);
      body.quoteQty = Math.min(spend, cash);
    } else {
      if (!(qtyNum > 0)) return setErr('Enter an amount');
      body.qty = qtyNum;
    }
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
          : { kind: 'info', title: `${type === 'stop_limit' ? 'Stop-limit' : 'Limit'} ${side} order placed`, desc: `${fmtQty(o.qty)} ${symbol} @ £${fmtPrice(o.price)}` },
      );
      setEdit({ field: 'amount', value: '' });
      await refreshAccount();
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
        <span>Avbl</span>
        <span className="num text-ink">{side === 'buy' ? fmtGBP(available) : `${fmtQty(available)} ${symbol}`}</span>
      </div>
      {type === 'stop_limit' ? (
        <label className={row}>
          <span className="w-12 shrink-0 text-xs text-sub">Stop</span>
          <input className={input} inputMode="decimal" value={stop} onChange={(e) => setStop(e.target.value)} placeholder={side === 'buy' ? 'above price' : 'below price'} disabled={disabled} />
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
      <label className={row}>
        <span className="w-12 shrink-0 text-xs text-sub">Amount</span>
        <input className={input} inputMode="decimal" value={amount} onChange={(e) => setEdit({ field: 'amount', value: e.target.value })} placeholder="0" disabled={disabled} />
        <span className="text-xs text-sub">{symbol}</span>
      </label>
      <div className="flex items-center gap-1">
        {[0.25, 0.5, 0.75, 1].map((p) => (
          <button key={p} type="button" disabled={disabled} onClick={() => setPct(p)} className="flex-1 rounded border border-edge py-0.5 text-[11px] text-sub hover:border-sub hover:text-ink disabled:opacity-40">
            {p * 100}%
          </button>
        ))}
      </div>
      <label className={row}>
        <span className="w-12 shrink-0 text-xs text-sub">Total</span>
        <input className={input} inputMode="decimal" value={total} onChange={(e) => setEdit({ field: 'total', value: e.target.value })} placeholder="0.00" disabled={disabled} />
        <span className="text-xs text-sub">GBP</span>
      </label>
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
      {err ? <div className="rounded border border-down/40 bg-down/10 px-2 py-1.5 text-[11px] text-down">{err}</div> : null}
      <Button variant={side === 'buy' ? 'up' : 'down'} className="w-full" disabled={disabled || busy} onClick={submit}>
        {busy ? 'Placing…' : `${side === 'buy' ? 'Buy' : 'Sell'} ${symbol}`}
      </Button>
      <p className={clsx('text-center text-[10px] text-faint', type === 'market' ? '' : 'invisible')}>Market orders fill instantly at the best available price.</p>
    </div>
  );
}
