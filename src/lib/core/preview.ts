import { slippage, type quote } from '@/lib/market/engine';
import type { Asset } from '@/lib/market/assets';

export const r8 = (n: number) => Math.round(n * 1e8) / 1e8;
export const floor8 = (n: number) => Math.floor(n * 1e8 + 1e-6) / 1e8;

// Budget includes fees. Check both the rounded fill and reservation cost.
export function budgetUnits(cap: number, price: number, rate: number) {
  const qty = floor8(cap / (price * (1 + rate)));
  const gross = r8(qty * price);
  if (Math.max(r8(gross + r8(gross * rate)), r8(qty * price * (1 + rate))) <= cap) return qty;
  return Math.max(0, floor8((cap - 2e-8) / (price * (1 + rate))));
}
export function buyEstimate(a: Asset, q: ReturnType<typeof quote>, rate: number, limit: number | null, rest: boolean, units: number, budget?: number) {
  const price = rest ? limit! : Math.min(limit ?? Infinity, q.ask * (1 + slippage(a, q.mid, budget ?? units * q.ask)));
  const qty = budget !== undefined ? budgetUnits(budget, price, rate) : floor8(units);
  const px = rest ? price : Math.min(limit ?? Infinity, q.ask * (1 + slippage(a, q.mid, qty * q.ask)));
  const gross = r8(qty * px);
  const fee = r8(gross * rate);
  return { qty, px, fee, cost: rest ? r8(qty * px * (1 + rate)) : r8(gross + fee) };
}
