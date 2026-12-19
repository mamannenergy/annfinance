import type { Asset } from '@/lib/market/assets';
import { EXACT_WINDOW_MS, priceAt, quote, slippage, spreadRel, popularity, TICK_MS } from '@/lib/market/engine';
import { roundToTick } from '@/lib/market/format';
import type { Adjustment } from '@/lib/market/types';
import { AppError } from './errors';
import { newId } from './ids';
import { getMarket, type Market } from './market';
import { getRepo, type AccountTx } from './repo';
import type { AccountSnapshot, Holding, HoldingView, OrderDoc, OrderSide, OrderType, UserDoc } from './types';

const MAX_OPEN_ORDERS = 50;
const MONEY_EPS = 1e-8;

import { buyEstimate, budgetUnits, r8, floor8 } from './preview';
export { r8 } from './preview';
function holdingOf(u: UserDoc, symbol: string): Holding {
  const h = u.holdings?.[symbol];
  return h ? { ...h } : { qty: 0, reserved: 0, avgCost: 0, realizedPnl: 0 };
}

function setHolding(u: UserDoc, symbol: string, h: Holding): void {
  u.holdings ??= {};
  if (h.qty + h.reserved < 1e-9) delete u.holdings[symbol];
  else u.holdings[symbol] = { qty: r8(h.qty), reserved: r8(h.reserved), avgCost: h.avgCost, realizedPnl: r8(h.realizedPnl) };
}

function debitCash(u: UserDoc, amount: number): void {
  if (amount > u.cash + MONEY_EPS) {
    throw new AppError(400, `Insufficient demo funds: this order needs £${amount.toFixed(2)} but £${u.cash.toFixed(2)} is available`);
  }
  u.cash = r8(u.cash - amount);
  if (u.cash < 0) u.cash = 0;
}

/** Execute a fill against the account: cash, holdings, P&L, commission and trade record. */
function applyFill(tx: AccountTx, order: OrderDoc, price: number, ts: number, liquidity: 'maker' | 'taker', feeRate: number): void {
  const u = tx.user;
  const qty = order.qty;
  const gross = r8(qty * price);
  const fee = r8(gross * feeRate);
  const h = holdingOf(u, order.symbol);
  let realized: number | undefined;
  if (order.side === 'buy') {
    const cost = r8(gross + fee);
    debitCash(u, cost);
    const prevQty = h.qty + h.reserved;
    h.avgCost = (prevQty * h.avgCost + cost) / (prevQty + qty);
    h.qty = r8(h.qty + qty);
  } else {
    const proceeds = r8(gross - fee);
    u.cash = r8(u.cash + proceeds);
    realized = r8(proceeds - h.avgCost * qty);
    h.realizedPnl = r8(h.realizedPnl + realized);
    u.realizedPnl = r8((u.realizedPnl ?? 0) + realized);
  }
  setHolding(u, order.symbol, h);
  u.feesPaid = r8((u.feesPaid ?? 0) + fee);
  u.tradeCount = (u.tradeCount ?? 0) + 1;
  u.volume = r8((u.volume ?? 0) + gross);
  order.status = 'filled';
  order.filledQty = qty;
  order.avgPrice = price;
  order.fee = fee;
  order.filledAt = ts;
  order.updatedAt = Date.now();
  tx.putOrder(order);
  tx.addTrade({
    id: newId('t_'),
    orderId: order.id,
    userId: u.id,
    symbol: order.symbol,
    side: order.side,
    qty,
    price,
    gross,
    fee,
    ts,
    liquidity,
    realizedPnl: realized,
  });
  tx.addRevenue(fee);
}

/** Return the funds or units an open order had locked. */
function releaseReservation(u: UserDoc, order: OrderDoc): void {
  if (order.side === 'buy') {
    const r = order.reservedCash ?? 0;
    u.cash = r8(u.cash + r);
    u.reservedCash = r8(Math.max(0, (u.reservedCash ?? 0) - r));
  } else {
    const h = holdingOf(u, order.symbol);
    h.reserved = r8(Math.max(0, h.reserved - order.qty));
    h.qty = r8(h.qty + order.qty);
    setHolding(u, order.symbol, h);
  }
}

export interface PlaceOrderInput {
  symbol: string;
  side: OrderSide;
  type: OrderType;
  qty?: number;
  quoteQty?: number;
  reviewedFee?: number;
  reviewedMid?: number;
  price?: number;
  stopPrice?: number;
}

export async function placeOrder(userId: string, input: PlaceOrderInput): Promise<{ order: OrderDoc; filled: boolean }> {
  const m = await getMarket();
  const a = m.map.get(input.symbol);
  if (!a || a.hidden) throw new AppError(404, `Unknown market ${input.symbol}`);
  const settings = m.state.settings;
  if (settings.tradingHalted) throw new AppError(409, 'Trading is temporarily halted on the exchange');
  if (a.halted) throw new AppError(409, `Trading in ${a.symbol} is halted`);
  const now = Date.now();
  if (now < a.launch) throw new AppError(409, `${a.symbol} is not listed yet`);
  const adjs = m.adj.get(a.symbol);
  const q = quote(a, now, adjs);
  if (!Number.isFinite(q.mid) || q.mid <= 0) throw new AppError(409, 'No price is available for this market');
  const feeRate = settings.feeRate;
  if ((input.reviewedFee !== undefined && feeRate !== input.reviewedFee) || (input.reviewedMid && Math.abs(q.mid / input.reviewedMid - 1) > 0.005))
    throw new AppError(409, 'Quote or fee changed. Review your order again.');
  const minOrder = settings.minOrderGBP;

  const hasQty = typeof input.qty === 'number' && input.qty > 0;
  const hasQuote = typeof input.quoteQty === 'number' && input.quoteQty > 0;
  if (!hasQty && !hasQuote) throw new AppError(400, 'Enter an amount or a total');
  if (input.type !== 'market' && !(input.price && input.price > 0)) throw new AppError(400, 'Enter a limit price');
  if (input.type === 'stop_limit' && !(input.stopPrice && input.stopPrice > 0)) throw new AppError(400, 'Enter a stop price');

  const limit = input.price ? roundToTick(input.price, q.mid) : 0;
  const stop = input.stopPrice ? roundToTick(input.stopPrice, q.mid) : 0;
  if (input.type !== 'market' && limit <= 0) throw new AppError(400, 'Limit price is too small');

  const checkMin = (notional: number) => {
    if (notional + MONEY_EPS < minOrder) throw new AppError(400, `Minimum order value is £${minOrder.toFixed(2)}`);
  };

  return getRepo().transact(userId, async (tx) => {
    const u = tx.user;
    if (u.status !== 'active') throw new AppError(403, 'This account is suspended');
    if (input.side === 'buy' && hasQuote && input.quoteQty! > u.cash) throw new AppError(400, 'Spend exceeds available cash');
    const h = holdingOf(u, a.symbol);
    const order: OrderDoc = {
      id: newId('o_'),
      userId,
      symbol: a.symbol,
      side: input.side,
      type: input.type,
      qty: 0,
      status: 'open',
      createdAt: now,
      updatedAt: now,
      lastCheckedAt: now,
      filledQty: 0,
    };
    if (input.type !== 'market') order.price = limit;
    if (input.type === 'stop_limit') {
      order.stopPrice = stop;
      order.triggered = false;
    }

    const takeBuy = (capPrice: number | null) => {
      const { qty, px, cost } = buyEstimate(a, q, feeRate, capPrice, false, input.qty ?? 0, input.quoteQty);
      if (qty <= 0) throw new AppError(400, 'Amount is too small');
      if (hasQuote && cost > input.quoteQty!) throw new AppError(409, 'Recheck the spending limit');
      checkMin(qty * px);
      order.qty = qty;
      applyFill(tx, order, px, now, 'taker', feeRate);
    };

    const takeSell = (floorPrice: number | null) => {
      const qty = hasQty ? floor8(input.qty!) : floor8(input.quoteQty! / q.bid);
      if (qty <= 0) throw new AppError(400, 'Amount is too small');
      if (h.qty + 1e-9 < qty) throw new AppError(400, `Insufficient ${a.symbol}: you have ${h.qty} available to sell`);
      const px = Math.max(floorPrice ?? 0, q.bid * (1 - slippage(a, q.mid, qty * q.bid)));
      checkMin(qty * px);
      order.qty = qty;
      h.qty = r8(h.qty - qty);
      setHolding(u, a.symbol, h);
      applyFill(tx, order, px, now, 'taker', feeRate);
    };

    const rest = () => {
      if ((u.openOrderCount ?? 0) >= MAX_OPEN_ORDERS) throw new AppError(400, `You can have at most ${MAX_OPEN_ORDERS} open orders`);
      if (input.side === 'buy') {
        const qty = hasQty ? floor8(input.qty!) : budgetUnits(input.quoteQty!, limit, feeRate);
        if (qty <= 0) throw new AppError(400, 'Amount is too small');
        checkMin(qty * limit);
        const reserve = r8(qty * limit * (1 + feeRate));
        debitCash(u, reserve);
        u.reservedCash = r8((u.reservedCash ?? 0) + reserve);
        order.qty = qty;
        order.reservedCash = reserve;
      } else {
        const qty = hasQty ? floor8(input.qty!) : floor8(input.quoteQty! / limit);
        if (qty <= 0) throw new AppError(400, 'Amount is too small');
        if (h.qty + 1e-9 < qty) throw new AppError(400, `Insufficient ${a.symbol}: you have ${h.qty} available to sell`);
        checkMin(qty * limit);
        h.qty = r8(h.qty - qty);
        h.reserved = r8(h.reserved + qty);
        setHolding(u, a.symbol, h);
        order.qty = qty;
      }
      u.openOrderCount = (u.openOrderCount ?? 0) + 1;
      tx.putOrder(order);
    };

    if (input.type === 'market') {
      if (input.side === 'buy') takeBuy(null);
      else takeSell(null);
    } else if (input.type === 'limit') {
      if (input.side === 'buy' && limit >= q.ask) takeBuy(limit);
      else if (input.side === 'sell' && limit <= q.bid) takeSell(limit);
      else rest();
    } else {
      if (input.side === 'buy' && stop <= q.mid) throw new AppError(400, 'For a buy stop-limit, the stop price must be above the current price');
      if (input.side === 'sell' && stop >= q.mid) throw new AppError(400, 'For a sell stop-limit, the stop price must be below the current price');
      rest();
    }
    return { order, filled: order.status === 'filled' };
  });
}

export async function cancelOrder(userId: string, orderId: string, reason = 'Cancelled by user'): Promise<OrderDoc> {
  return getRepo().transact(userId, async (tx) => {
    const o = await tx.getOrder(orderId);
    if (!o || o.userId !== userId) throw new AppError(404, 'Order not found');
    if (o.status !== 'open') throw new AppError(409, 'This order is no longer open');
    releaseReservation(tx.user, o);
    o.status = 'cancelled';
    o.cancelReason = reason;
    o.updatedAt = Date.now();
    tx.user.openOrderCount = Math.max(0, (tx.user.openOrderCount ?? 1) - 1);
    tx.putOrder(o);
    return o;
  });
}

export type ScanResult = { kind: 'fill'; ts: number; price: number; liquidity: 'maker' | 'taker' } | { kind: 'trigger'; ts: number } | null;

/** Walk the price path since the order was last checked and find its first trigger/fill. */
export function scanOrder(o: OrderDoc, a: Asset, adjs: Adjustment[] | undefined, now: number): ScanResult {
  const from = Math.max(o.lastCheckedAt || o.createdAt, a.launch);
  if (now <= from || !o.price) return null;
  const limit = o.price;
  const spread = spreadRel(popularity(a, now));
  let triggered = o.type !== 'stop_limit' || !!o.triggered;
  let triggeredAt = 0;
  const exactFrom = Math.max(from, now - EXACT_WINDOW_MS);
  const segments: [number, number, number][] = [];
  if (from < exactFrom) segments.push([from, exactFrom, 5 * 60_000]);
  segments.push([exactFrom, now, TICK_MS]);
  for (const [s, e, step] of segments) {
    let t = Math.floor(s / step) * step + step;
    while (true) {
      const ts = Math.min(t, e);
      const p = priceAt(a, ts, adjs);
      if (Number.isFinite(p)) {
        if (!triggered) {
          const hit = o.side === 'buy' ? p >= (o.stopPrice ?? Infinity) : p <= (o.stopPrice ?? 0);
          if (hit) {
            triggered = true;
            triggeredAt = ts;
          }
        }
        if (triggered) {
          const ask = p * (1 + spread / 2);
          const bid = p * (1 - spread / 2);
          if (o.side === 'buy' && ask <= limit) {
            return triggeredAt === ts
              ? { kind: 'fill', ts, price: Math.min(limit, ask), liquidity: 'taker' }
              : { kind: 'fill', ts, price: limit, liquidity: 'maker' };
          }
          if (o.side === 'sell' && bid >= limit) {
            return triggeredAt === ts
              ? { kind: 'fill', ts, price: Math.max(limit, bid), liquidity: 'taker' }
              : { kind: 'fill', ts, price: limit, liquidity: 'maker' };
          }
        }
      }
      if (ts >= e) break;
      t += step;
    }
  }
  return triggeredAt ? { kind: 'trigger', ts: triggeredAt } : null;
}

const lastMatch = new Map<string, number>();

/** Lazily match a user's resting orders against the price path. Returns the number of fills. */
export async function matchUserOrders(userId: string, opts: { minIntervalMs?: number; market?: Market; open?: OrderDoc[] } = {}): Promise<number> {
  const minInterval = opts.minIntervalMs ?? 8000;
  const last = lastMatch.get(userId) ?? 0;
  if (Date.now() - last < minInterval) return 0;
  lastMatch.set(userId, Date.now());
  if (lastMatch.size > 20000) lastMatch.clear();

  const repo = getRepo();
  const open = opts.open ?? (await repo.listUserOpenOrders(userId));
  if (!open.length) return 0;
  const m = opts.market ?? (await getMarket());
  const now = Date.now();
  const events = new Map<string, NonNullable<ScanResult>>();
  const progress: string[] = [];
  for (const o of open) {
    const a = m.map.get(o.symbol);
    if (!a || a.halted || m.state.settings.tradingHalted) continue;
    const r = scanOrder(o, a, m.adj.get(o.symbol), now);
    if (r) events.set(o.id, r);
    else if (now - o.lastCheckedAt > 60_000) progress.push(o.id);
  }
  if (!events.size && !progress.length) return 0;
  const feeRate = m.state.settings.feeRate;
  return repo.transact(userId, async (tx) => {
    let fills = 0;
    // Read every affected order first (Firestore requires reads before writes).
    const ids = [...events.keys(), ...progress];
    const docs = new Map<string, OrderDoc>();
    for (const id of ids) {
      const o = await tx.getOrder(id);
      if (o && o.status === 'open') docs.set(id, o);
    }
    for (const [id, ev] of events) {
      const o = docs.get(id);
      if (!o) continue;
      if (ev.kind === 'trigger') {
        o.triggered = true;
        o.lastCheckedAt = now;
        o.updatedAt = Date.now();
        tx.putOrder(o);
        continue;
      }
      if (o.type === 'stop_limit') o.triggered = true;
      // Unlock what the order reserved, then settle at the fill price.
      if (o.side === 'buy') {
        const r = o.reservedCash ?? 0;
        tx.user.cash = r8(tx.user.cash + r);
        tx.user.reservedCash = r8(Math.max(0, (tx.user.reservedCash ?? 0) - r));
        const cost = r8(r8(o.qty * ev.price) * (1 + feeRate));
        if (cost > tx.user.cash + MONEY_EPS) {
          // Commission changed since the order was placed and funds no longer cover it.
          o.status = 'cancelled';
          o.cancelReason = 'Insufficient funds at execution';
          o.updatedAt = Date.now();
          tx.putOrder(o);
          tx.user.openOrderCount = Math.max(0, (tx.user.openOrderCount ?? 1) - 1);
          continue;
        }
      } else {
        const h = holdingOf(tx.user, o.symbol);
        h.reserved = r8(Math.max(0, h.reserved - o.qty));
        setHolding(tx.user, o.symbol, h);
      }
      applyFill(tx, o, ev.price, ev.ts, ev.liquidity, feeRate);
      tx.user.openOrderCount = Math.max(0, (tx.user.openOrderCount ?? 1) - 1);
      fills++;
    }
    for (const id of progress) {
      const o = docs.get(id);
      if (!o) continue;
      o.lastCheckedAt = now;
      tx.putOrder(o);
    }
    return fills;
  });
}

/** Match every open order on the exchange (cron job / admin). */
export async function matchAllOrders(): Promise<{ users: number; fills: number }> {
  const open = await getRepo().listAllOpenOrders(5000);
  const users = [...new Set(open.map((o) => o.userId))];
  const m = await getMarket(true);
  let fills = 0;
  for (const uid of users) {
    try {
      fills += await matchUserOrders(uid, { minIntervalMs: 0, market: m });
    } catch (e) {
      console.error('[match] failed for user', uid, e);
    }
  }
  return { users: users.length, fills };
}

/** Cancel open orders and restore the demo balance. */
export async function resetAccount(userId: string, startingBalance: number): Promise<void> {
  const repo = getRepo();
  const open = await repo.listUserOpenOrders(userId);
  await repo.transact(userId, async (tx) => {
    const docs: OrderDoc[] = [];
    for (const o of open) {
      const d = await tx.getOrder(o.id);
      if (d && d.status === 'open') docs.push(d);
    }
    const now = Date.now();
    for (const d of docs) {
      d.status = 'cancelled';
      d.cancelReason = 'Account reset';
      d.updatedAt = now;
      tx.putOrder(d);
    }
    const u = tx.user;
    u.cash = startingBalance;
    u.reservedCash = 0;
    u.holdings = {};
    u.openOrderCount = 0;
    u.startingBalance = startingBalance;
    u.realizedPnl = 0;
    u.resets = (u.resets ?? 0) + 1;
    u.resetAt = now;
  });
}

/** Admin: add or remove demo funds. */
export async function adjustCash(userId: string, amount: number): Promise<UserDoc> {
  return getRepo().transact(userId, async (tx) => {
    if (amount < 0 && -amount > tx.user.cash + MONEY_EPS) throw new AppError(400, 'Cannot remove more than the available cash');
    tx.user.cash = r8(Math.max(0, tx.user.cash + amount));
    return tx.user;
  });
}

export function accountSnapshot(u: UserDoc, m: Market, now = Date.now()): AccountSnapshot {
  const holdings: HoldingView[] = [];
  let holdingsValue = 0;
  let unrealized = 0;
  for (const [symbol, h] of Object.entries(u.holdings ?? {})) {
    const a = m.map.get(symbol);
    const price = a ? priceAt(a, now, m.adj.get(symbol)) : 0;
    const qty = h.qty + h.reserved;
    const value = qty * (Number.isFinite(price) ? price : 0);
    const cost = qty * h.avgCost;
    holdingsValue += value;
    unrealized += value - cost;
    holdings.push({
      symbol,
      name: a?.name ?? symbol,
      qty: h.qty,
      reserved: h.reserved,
      avgCost: h.avgCost,
      price,
      value,
      cost,
      unrealized: value - cost,
      unrealizedPct: cost > 0 ? value / cost - 1 : 0,
      realizedPnl: h.realizedPnl,
    });
  }
  holdings.sort((x, y) => y.value - x.value);
  const equity = u.cash + (u.reservedCash ?? 0) + holdingsValue;
  const start = u.startingBalance || m.state.settings.startingBalance;
  const minOrder = m.state.settings.minOrderGBP;
  return {
    cash: u.cash,
    reservedCash: u.reservedCash ?? 0,
    holdingsValue,
    equity,
    startingBalance: start,
    returnPct: start > 0 ? equity / start - 1 : 0,
    pnl: equity - start,
    unrealizedPnl: unrealized,
    realizedPnl: u.realizedPnl ?? 0,
    feesPaid: u.feesPaid ?? 0,
    tradeCount: u.tradeCount ?? 0,
    openOrderCount: u.openOrderCount ?? 0,
    feeRate: m.state.settings.feeRate,
    minOrder,
    exhausted: u.cash < minOrder && (u.reservedCash ?? 0) < minOrder && holdingsValue < minOrder,
    holdings,
  };
}
