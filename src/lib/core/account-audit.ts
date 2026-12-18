import { priceAt } from '@/lib/market/engine';
import type { Market } from './market';
import type { AuditEntry, OrderDoc, TradeDoc, UserDoc } from './types';

/** Start of the period being checked: the last reset, or account creation. */
export function auditSince(u: UserDoc): number {
  return u.resetAt ?? (u.createdAt ?? 0) - 1000;
}

export interface AccountAudit {
  ok: boolean;
  reason?: string;
  trades: number;
}

/** Admin credits minus debits for this account since `since` (from the audit log). */
export function adminCashSince(log: AuditEntry[], uid: string, since: number): number {
  let total = 0;
  for (const e of log) {
    if (e.target !== uid || e.ts < since) continue;
    const amount = Number((e.details as { amount?: unknown } | undefined)?.amount) || 0;
    if (e.action === 'user.credit') total += amount;
    else if (e.action === 'user.debit') total -= amount;
  }
  return total;
}

/**
 * Nightly integrity check. Trades run in each visitor's browser, so a determined
 * user could edit their own demo balance. This replays the account since its last
 * reset: every fill must be near the market price at that moment, and cash and
 * holdings must equal what the fills add up to. Accounts that fail are flagged and
 * left off the leaderboard (an admin reset clears the flag).
 */
export function auditAccount(u: UserDoc, trades: TradeDoc[], openOrders: OrderDoc[], adminCash: number, m: Market, complete = true): AccountAudit {
  const since = auditSince(u);
  // A reset and the trade just before it can share a millisecond: after a reset, count strictly later fills.
  const relevant = trades.filter((t) => (u.resetAt ? t.ts > u.resetAt : t.ts >= since)).sort((a, b) => a.ts - b.ts);

  for (const t of relevant) {
    const a = m.map.get(t.symbol);
    if (!a) continue;
    const all = m.adj.get(t.symbol) ?? [];
    // The price the trader saw: adjustments that existed then (or all of them, for lazily matched fills).
    const mids = [priceAt(a, t.ts, all.filter((x) => x.createdAt <= t.ts + 1000)), priceAt(a, t.ts, all)].filter((p) => Number.isFinite(p) && p > 0);
    if (!mids.length) continue;
    const dev = Math.min(...mids.map((p) => Math.abs(t.price / p - 1)));
    if (dev > 0.08) {
      return { ok: false, trades: relevant.length, reason: `${t.symbol} ${t.side} at ${t.price} was ${(dev * 100).toFixed(1)}% away from the market price` };
    }
    if (Math.abs(t.gross - t.qty * t.price) > 1e-6 + t.gross * 1e-6) {
      return { ok: false, trades: relevant.length, reason: `${t.symbol} trade total doesn't equal price × quantity` };
    }
  }

  if (!complete) return { ok: true, trades: relevant.length };

  let cash = u.startingBalance + adminCash;
  const qty = new Map<string, number>();
  for (const t of relevant) {
    if (t.side === 'buy') {
      cash -= t.gross + t.fee;
      qty.set(t.symbol, (qty.get(t.symbol) ?? 0) + t.qty);
    } else {
      cash += t.gross - t.fee;
      qty.set(t.symbol, (qty.get(t.symbol) ?? 0) - t.qty);
    }
  }
  const reservedByOrders = openOrders.filter((o) => o.side === 'buy').reduce((s, o) => s + (o.reservedCash ?? 0), 0);
  const actual = u.cash + (u.reservedCash ?? 0);
  const tol = Math.max(0.05, Math.abs(u.startingBalance) * 1e-6);
  if (Math.abs(actual - cash) > tol) {
    return { ok: false, trades: relevant.length, reason: `cash is £${actual.toFixed(2)} but the trade history gives £${cash.toFixed(2)}` };
  }
  if (Math.abs((u.reservedCash ?? 0) - reservedByOrders) > tol) {
    return { ok: false, trades: relevant.length, reason: `reserved cash £${(u.reservedCash ?? 0).toFixed(2)} doesn't match open orders (£${reservedByOrders.toFixed(2)})` };
  }
  const symbols = new Set([...qty.keys(), ...Object.keys(u.holdings ?? {})]);
  for (const s of symbols) {
    const h = u.holdings?.[s];
    const held = h ? h.qty + h.reserved : 0;
    const expected = qty.get(s) ?? 0;
    if (Math.abs(held - expected) > 1e-6 + Math.abs(expected) * 1e-9) {
      return { ok: false, trades: relevant.length, reason: `${s} holding is ${held} but the trade history gives ${expected}` };
    }
  }
  return { ok: true, trades: relevant.length };
}
