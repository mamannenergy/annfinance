/**
 * The market engine.
 *
 * price(t) = base × popularityMultiplier(t) × exp(noise(t) + adminAdjustments(t))
 *
 * - popularity(t) follows each model's attention curve since launch (0–100).
 * - noise(t) is multi-scale value noise. All octave break-points sit on a 10-second
 *   grid, so the price path is (to within rounding) piecewise linear between
 *   10-second ticks and its highs/lows always fall on a tick. That lets candles,
 *   the order-matching engine and every client agree exactly on recent prices.
 * - Admin adjustments (shift, glide, correction, volatility) multiply the price
 *   from their start time onwards.
 *
 * The module is pure and shared by the browser and the server.
 */
import { DAY_MS, type Asset } from './assets';
import { gauss, smoothstep, u01, valueNoise } from './noise';
import type { Adjustment, Candle, Timeframe } from './types';
import { tfSeconds } from './types';

export const TICK_MS = 10_000;
/** Charts never start before this (lightweight-charts uses positive timestamps). */
export const CHART_EPOCH = Date.UTC(1970, 0, 5);
/** Candles newer than this window are computed from every 10-second tick. */
export const EXACT_WINDOW_MS = 48 * 3_600_000;

const POP_OCTAVES: [number, number][] = [
  [7, 0.03],
  [31, 0.045],
  [97, 0.035],
];

const PRICE_OCTAVES: [number, number][] = [
  [20, 0.017],
  [120, 0.04],
  [600, 0.09],
  [3600, 0.2],
  [21600, 0.45],
  [86400, 0.8],
  [345600, 1.3],
  [1382400, 1.8],
  [5529600, 2.2],
];

function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}

function easeOutCubic(x: number): number {
  const c = clamp(x, 0, 1);
  return 1 - (1 - c) ** 3;
}

function interpKeys(pts: { t: number; v: number }[], t: number): number {
  if (t <= pts[0].t) return pts[0].v;
  const last = pts[pts.length - 1];
  if (t >= last.t) return last.v;
  let lo = 0;
  let hi = pts.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (pts[mid].t <= t) lo = mid;
    else hi = mid;
  }
  const a = pts[lo];
  const b = pts[hi];
  return a.v + (b.v - a.v) * smoothstep((t - a.t) / (b.t - a.t));
}

function templateCurve(a: Asset, t: number): number {
  const days = (t - a.launch) / DAY_MS;
  const H = a.hype;
  const Q = Math.min(a.plateau, H);
  const start = H * 0.45;
  if (days <= a.peakDays) return start + (H - start) * easeOutCubic(days / Math.max(a.peakDays, 0.5));
  return Q + (H - Q) * 0.5 ** ((days - a.peakDays) / Math.max(a.halfLife, 1));
}

/** Popularity index 0–100 at time t (NaN before launch). */
export function popularity(a: Asset, t: number): number {
  if (t < a.launch) return NaN;
  let v = a.keyPts && a.keyPts.length ? interpKeys(a.keyPts, t) : templateCurve(a, t);
  const lastKey = a.keyPts && a.keyPts.length ? a.keyPts[a.keyPts.length - 1].t : 0;
  if (a.successorAt) {
    const from = Math.max(a.successorAt, lastKey);
    if (t > from) v *= 0.35 + 0.65 * 0.5 ** ((t - from) / (120 * DAY_MS));
  }
  if (a.retiredAt && t > a.retiredAt) v *= 0.12 + 0.88 * 0.5 ** ((t - a.retiredAt) / (30 * DAY_MS));
  const d = t / DAY_MS;
  let n = 0;
  for (let i = 0; i < POP_OCTAVES.length; i++) n += POP_OCTAVES[i][1] * valueNoise(a.seed, 101 + i, d, POP_OCTAVES[i][0]);
  return clamp(v * Math.exp(n), 0.2, 100);
}

function rawNoise(a: Asset, tSec: number): number {
  let s = 0;
  for (let i = 0; i < PRICE_OCTAVES.length; i++) {
    s += PRICE_OCTAVES[i][1] * valueNoise(a.seed, 11 + i, tSec, PRICE_OCTAVES[i][0]);
  }
  return s * a.vol;
}

function noiseAt(a: Asset, t: number, adjs?: Adjustment[]): number {
  const tSec = t / 1000;
  const n = rawNoise(a, tSec);
  if (!adjs || !adjs.length) return n;
  let extra = 0;
  for (const j of adjs) {
    if (j.kind !== 'volatility' || !j.vol || j.vol <= 0 || t < j.start) continue;
    const s = j.start / 1000;
    const e = j.end ? j.end / 1000 : Infinity;
    const nt = tSec <= e ? n : rawNoise(a, e);
    extra += (j.vol - 1) * (nt - rawNoise(a, s));
  }
  return n + extra;
}

/** Sum of log-factors from shift / glide / correction adjustments at time t. */
export function adjustmentLog(adjs: Adjustment[] | undefined, t: number): number {
  if (!adjs || !adjs.length) return 0;
  let s = 0;
  for (const j of adjs) {
    if (j.kind === 'volatility' || !j.factor || j.factor <= 0 || t < j.start) continue;
    const lf = Math.log(j.factor);
    if (j.kind === 'shift') {
      s += lf;
    } else if (j.kind === 'glide') {
      const end = j.end ?? j.start;
      s += end > j.start ? lf * smoothstep((t - j.start) / (end - j.start)) : lf;
    } else if (j.kind === 'correction') {
      const end = j.end ?? j.start;
      if (t > end) continue;
      const ramp = Math.min(60_000, (end - j.start) / 10);
      const w = ramp > 0 ? Math.min(1, (t - j.start) / ramp, (end - t) / ramp) : 1;
      s += lf * w;
    }
  }
  return s;
}

/** The exchange price (GBP) of an asset at time t. NaN before launch. */
export function priceAt(a: Asset, t: number, adjs?: Adjustment[]): number {
  const pop = popularity(a, t);
  if (Number.isNaN(pop)) return NaN;
  const mult = ((pop + 3) / 53) ** a.elasticity;
  return a.base * mult * Math.exp(noiseAt(a, t, adjs) + adjustmentLog(adjs, t));
}

/** Relative bid/ask spread for a given popularity (more popular = tighter). */
export function spreadRel(pop: number): number {
  const p = Number.isFinite(pop) ? clamp(pop, 0, 100) : 0;
  return 0.0003 + 0.0025 * (1 - p / 100) ** 2;
}

export interface Quote {
  mid: number;
  bid: number;
  ask: number;
  spread: number;
  pop: number;
}

export function quote(a: Asset, t: number, adjs?: Adjustment[]): Quote {
  const mid = priceAt(a, t, adjs);
  const pop = popularity(a, t);
  const spread = spreadRel(pop);
  return { mid, bid: mid * (1 - spread / 2), ask: mid * (1 + spread / 2), spread, pop };
}

/** Market-impact slippage (fraction) for an order of `notional` GBP. */
export function slippage(a: Asset, mid: number, notional: number): number {
  const depth = Math.max(2_000, mid * a.supply * 0.0004);
  return Math.min(0.05, (notional / depth) * 0.5);
}

export interface Extremes {
  open: number;
  close: number;
  high: number;
  low: number;
  /** time of the high / low */
  tHigh: number;
  tLow: number;
}

/**
 * Highs and lows of the price path over [t0, t1]. With step = TICK_MS this is
 * exact; larger steps give a cheaper approximation for old history.
 */
export function pathExtremes(a: Asset, t0: number, t1: number, adjs: Adjustment[] | undefined, step: number): Extremes | null {
  const s = Math.max(t0, a.launch);
  if (t1 <= s) return null;
  const open = priceAt(a, s, adjs);
  let high = open;
  let low = open;
  let tHigh = s;
  let tLow = s;
  let t = Math.floor(s / step) * step + step;
  for (; t < t1; t += step) {
    const p = priceAt(a, t, adjs);
    if (p > high) {
      high = p;
      tHigh = t;
    }
    if (p < low) {
      low = p;
      tLow = t;
    }
  }
  const close = priceAt(a, t1, adjs);
  if (close > high) {
    high = close;
    tHigh = t1;
  }
  if (close < low) {
    low = close;
    tLow = t1;
  }
  return { open, close, high, low, tHigh, tLow };
}

function candleVolume(a: Asset, startMs: number, stepMs: number, price: number, absRet: number, tfIdx: number): number {
  const mcap = price * a.supply;
  const perDay = 0.03 * mcap;
  const k = Math.floor(startMs / stepMs);
  const noise = 0.55 + 0.9 * u01(a.seed, 601 + tfIdx, k);
  const gbp = perDay * (stepMs / DAY_MS) * noise * (1 + 20 * absRet);
  return gbp / price;
}

const TF_INDEX: Record<Timeframe, number> = { '1m': 0, '5m': 1, '15m': 2, '1h': 3, '4h': 4, '1d': 5, '1w': 6 };

/**
 * Build OHLCV candles ending at `now`. Recent candles (last 48h) are exact; older
 * candles are sampled 24 times each.
 */
export function buildCandles(a: Asset, tf: Timeframe, now: number, adjs: Adjustment[] | undefined, maxCount = 1500): Candle[] {
  const stepMs = tfSeconds(tf) * 1000;
  const minStart = Math.max(a.launch, CHART_EPOCH);
  if (now <= minStart) return [];
  const lastStart = Math.floor(now / stepMs) * stepMs;
  const first = Math.max(Math.floor(minStart / stepMs) * stepMs, lastStart - (maxCount - 1) * stepMs);
  const samples = stepMs >= 86_400_000 ? 12 : 24;
  const coarseStep = Math.max(TICK_MS, Math.floor(stepMs / samples / TICK_MS) * TICK_MS);
  const out: Candle[] = [];
  for (let c = first; c <= lastStart; c += stepMs) {
    // Assets older than the chart epoch start at the first whole candle after it.
    if (c < CHART_EPOCH && a.launch < CHART_EPOCH) continue;
    const t1 = Math.min(c + stepMs, now);
    const exact = c >= now - EXACT_WINDOW_MS || stepMs <= 900_000;
    const ex = pathExtremes(a, Math.max(c, minStart), t1, adjs, exact ? TICK_MS : coarseStep);
    if (!ex) continue;
    const absRet = Math.abs(Math.log(ex.close / ex.open));
    out.push({
      time: Math.floor(c / 1000),
      open: ex.open,
      high: ex.high,
      low: ex.low,
      close: ex.close,
      volume: candleVolume(a, c, stepMs, (ex.open + ex.close) / 2, absRet, TF_INDEX[tf]),
    });
  }
  return out;
}

/** Popularity series aligned to candle times (for the chart overlay). */
export function popularitySeries(a: Asset, times: number[]): { time: number; value: number }[] {
  const out: { time: number; value: number }[] = [];
  for (const time of times) {
    const v = popularity(a, time * 1000);
    if (Number.isFinite(v)) out.push({ time, value: Math.round(v * 100) / 100 });
  }
  return out;
}

export interface TickerStats {
  symbol: string;
  price: number;
  open24: number;
  change24: number;
  high24: number;
  low24: number;
  /** 24h volume in GBP */
  volume24: number;
  mcap: number;
  pop: number;
  change7d: number;
  spark: number[];
}

/** 24h and 7d statistics (sampled every 15 minutes / 4 hours). */
export function tickerStats(a: Asset, now: number, adjs?: Adjustment[], intervals?: Map<number, number>): TickerStats {
  const price = priceAt(a, now, adjs);
  const pop = popularity(a, now);
  const dayAgo = Math.max(now - DAY_MS, a.launch);
  const open24 = priceAt(a, dayAgo, adjs);
  let high = Math.max(price, open24);
  let low = Math.min(price, open24);
  let volume = 0;
  const step = 15 * 60_000;
  let prev = open24;
  for (let t = Math.floor(dayAgo / step) * step + step; t < now; t += step) {
    const p = intervals?.get(t) ?? priceAt(a, t, adjs);
    if (intervals && !intervals.has(t)) intervals.set(t, p);
    if (p > high) high = p;
    if (p < low) low = p;
    volume += 0.03 * p * a.supply * (step / DAY_MS) * (0.55 + 0.9 * u01(a.seed, 640, t / step)) * (1 + 20 * Math.abs(Math.log(p / prev)));
    prev = p;
  }
  if (intervals) for (const key of intervals.keys()) if (key <= dayAgo || key >= now) intervals.delete(key);
  const weekAgo = Math.max(now - 7 * DAY_MS, a.launch);
  const spark: number[] = [];
  const sStep = (now - weekAgo) / 42;
  for (let i = 0; i <= 42; i++) {
    const p = priceAt(a, weekAgo + sStep * i, adjs);
    if (Number.isFinite(p)) spark.push(p);
  }
  const p7 = priceAt(a, weekAgo, adjs);
  return {
    symbol: a.symbol,
    price,
    open24,
    change24: open24 > 0 ? price / open24 - 1 : 0,
    high24: high,
    low24: low,
    volume24: volume,
    mcap: price * a.supply,
    pop,
    change7d: p7 > 0 ? price / p7 - 1 : 0,
    spark,
  };
}

export interface BookLevel {
  price: number;
  qty: number;
}

/** Simulated order book around the current price (changes every second). */
export function orderBook(a: Asset, now: number, adjs: Adjustment[] | undefined, levels = 14) {
  const q = quote(a, now, adjs);
  const sec = Math.floor(now / 1000);
  const depthGBP = Math.max(400, q.mid * a.supply * 0.00002);
  const asks: BookLevel[] = [];
  const bids: BookLevel[] = [];
  let pa = q.ask;
  let pb = q.bid;
  for (let i = 0; i < levels; i++) {
    if (i > 0) {
      pa += q.mid * q.spread * (0.35 + 0.9 * u01(a.seed, 700 + i, sec >> 1));
      pb -= q.mid * q.spread * (0.35 + 0.9 * u01(a.seed, 760 + i, sec >> 1));
    }
    asks.push({ price: pa, qty: (depthGBP * (0.3 + 1.6 * u01(a.seed, 800 + i, sec)) * (1 + i * 0.12)) / pa });
    bids.push({ price: pb, qty: (depthGBP * (0.3 + 1.6 * u01(a.seed, 860 + i, sec)) * (1 + i * 0.12)) / Math.max(pb, 1e-9) });
  }
  return { ...q, asks, bids };
}

export interface MarketTrade {
  t: number;
  price: number;
  qty: number;
  side: 'buy' | 'sell';
}

/** Simulated recent market trades (deterministic per second). */
export function recentTrades(a: Asset, now: number, adjs: Adjustment[] | undefined, count = 40): MarketTrade[] {
  const out: MarketTrade[] = [];
  const pop = popularity(a, now);
  if (!Number.isFinite(pop)) return out;
  const spread = spreadRel(pop);
  const pTrade = 0.25 + 0.6 * (pop / 100);
  const nowSec = Math.floor(now / 1000);
  for (let s = nowSec; s > nowSec - 900 && out.length < count; s--) {
    if (s * 1000 < a.launch) break;
    if (u01(a.seed, 900, s) >= pTrade) continue;
    const n = 1 + Math.floor(u01(a.seed, 901, s) * 3);
    for (let j = 0; j < n && out.length < count; j++) {
      const t = s * 1000 + Math.floor(u01(a.seed, 902 + j, s) * 1000);
      if (t > now) continue;
      const p = priceAt(a, t, adjs);
      const before = priceAt(a, t - TICK_MS, adjs);
      const side: 'buy' | 'sell' = p >= before ? 'buy' : 'sell';
      const gbp = Math.exp(gauss(a.seed, 910 + j, s) * 1.1) * 350 * (0.5 + pop / 50);
      out.push({ t, price: side === 'buy' ? p * (1 + spread / 2) : p * (1 - spread / 2), qty: gbp / p, side });
    }
  }
  return out.sort((x, y) => y.t - x.t);
}

/** Group adjustments by symbol for fast lookup. */
export function adjustmentsBySymbol(adjs: Adjustment[]): Map<string, Adjustment[]> {
  const m = new Map<string, Adjustment[]>();
  for (const a of adjs) {
    const list = m.get(a.symbol) ?? [];
    list.push(a);
    m.set(a.symbol, list);
  }
  return m;
}
