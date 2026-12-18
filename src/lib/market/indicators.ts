import type { Candle } from './types';

export interface Point {
  time: number;
  value: number;
}

export function sma(c: Candle[], period: number): Point[] {
  const out: Point[] = [];
  let sum = 0;
  for (let i = 0; i < c.length; i++) {
    sum += c[i].close;
    if (i >= period) sum -= c[i - period].close;
    if (i >= period - 1) out.push({ time: c[i].time, value: sum / period });
  }
  return out;
}

export function ema(c: Candle[], period: number): Point[] {
  return emaValues(c.map((x) => x.close), period).flatMap((v, i) => (v === null ? [] : [{ time: c[i].time, value: v }]));
}

function emaValues(values: number[], period: number): (number | null)[] {
  const k = 2 / (period + 1);
  const out: (number | null)[] = [];
  let prev: number | null = null;
  let seed = 0;
  for (let i = 0; i < values.length; i++) {
    if (i < period - 1) {
      seed += values[i];
      out.push(null);
      continue;
    }
    if (prev === null) {
      seed += values[i];
      prev = seed / period;
    } else {
      prev = values[i] * k + prev * (1 - k);
    }
    out.push(prev);
  }
  return out;
}

export function bollinger(c: Candle[], period = 20, mult = 2): { upper: Point[]; middle: Point[]; lower: Point[] } {
  const upper: Point[] = [];
  const middle: Point[] = [];
  const lower: Point[] = [];
  for (let i = period - 1; i < c.length; i++) {
    let sum = 0;
    for (let j = i - period + 1; j <= i; j++) sum += c[j].close;
    const mean = sum / period;
    let v = 0;
    for (let j = i - period + 1; j <= i; j++) v += (c[j].close - mean) ** 2;
    const sd = Math.sqrt(v / period);
    middle.push({ time: c[i].time, value: mean });
    upper.push({ time: c[i].time, value: mean + mult * sd });
    lower.push({ time: c[i].time, value: mean - mult * sd });
  }
  return { upper, middle, lower };
}

/** Wilder's RSI. */
export function rsi(c: Candle[], period = 14): Point[] {
  const out: Point[] = [];
  if (c.length <= period) return out;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i++) {
    const d = c[i].close - c[i - 1].close;
    if (d >= 0) gain += d;
    else loss -= d;
  }
  gain /= period;
  loss /= period;
  out.push({ time: c[period].time, value: loss === 0 ? 100 : 100 - 100 / (1 + gain / loss) });
  for (let i = period + 1; i < c.length; i++) {
    const d = c[i].close - c[i - 1].close;
    gain = (gain * (period - 1) + Math.max(d, 0)) / period;
    loss = (loss * (period - 1) + Math.max(-d, 0)) / period;
    out.push({ time: c[i].time, value: loss === 0 ? 100 : 100 - 100 / (1 + gain / loss) });
  }
  return out;
}

export function macd(c: Candle[], fast = 12, slow = 26, signal = 9): { macd: Point[]; signal: Point[]; hist: Point[] } {
  const closes = c.map((x) => x.close);
  const ef = emaValues(closes, fast);
  const es = emaValues(closes, slow);
  const line: { time: number; value: number }[] = [];
  for (let i = 0; i < c.length; i++) {
    const a = ef[i];
    const b = es[i];
    if (a !== null && b !== null) line.push({ time: c[i].time, value: a - b });
  }
  const sig = emaValues(line.map((x) => x.value), signal);
  const signalPts: Point[] = [];
  const hist: Point[] = [];
  for (let i = 0; i < line.length; i++) {
    const s = sig[i];
    if (s === null) continue;
    signalPts.push({ time: line[i].time, value: s });
    hist.push({ time: line[i].time, value: line[i].value - s });
  }
  return { macd: line, signal: signalPts, hist };
}

/** Volume-weighted average price, reset at each UTC day. */
export function vwap(c: Candle[]): Point[] {
  const out: Point[] = [];
  let day = -1;
  let pv = 0;
  let vol = 0;
  for (const x of c) {
    const d = Math.floor(x.time / 86400);
    if (d !== day) {
      day = d;
      pv = 0;
      vol = 0;
    }
    const typical = (x.high + x.low + x.close) / 3;
    pv += typical * x.volume;
    vol += x.volume;
    out.push({ time: x.time, value: vol > 0 ? pv / vol : typical });
  }
  return out;
}

export function heikinAshi(c: Candle[]): Candle[] {
  const out: Candle[] = [];
  for (let i = 0; i < c.length; i++) {
    const x = c[i];
    const close = (x.open + x.high + x.low + x.close) / 4;
    const open = i === 0 ? (x.open + x.close) / 2 : (out[i - 1].open + out[i - 1].close) / 2;
    out.push({ time: x.time, open, close, high: Math.max(x.high, open, close), low: Math.min(x.low, open, close), volume: x.volume });
  }
  return out;
}
