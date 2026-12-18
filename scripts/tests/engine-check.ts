import { resolveAssets } from '@/lib/market/assets';
import { priceAt, popularity, buildCandles, tickerStats, pathExtremes, TICK_MS } from '@/lib/market/engine';

const now = Date.UTC(2026, 11, 15, 12, 0, 0);
const assets = resolveAssets();
let bad = 0;
const rows: [string, number, number, number][] = [];
for (const a of assets) {
  const p = priceAt(a, now);
  const pop = popularity(a, now);
  if (!Number.isFinite(p) || p <= 0 || !Number.isFinite(pop)) { bad++; console.log('BAD', a.symbol, p, pop); }
  rows.push([a.symbol, p, pop, p * a.supply]);
}
rows.sort((x, y) => y[3] - x[3]);
console.log('assets', assets.length, 'bad', bad);
console.log('top by mcap:', rows.slice(0, 12).map(r => `${r[0]} £${r[1].toFixed(2)} pop${r[2].toFixed(0)} cap£${(r[3]/1e9).toFixed(2)}B`).join(' | '));
console.log('bottom:', rows.slice(-5).map(r => `${r[0]} £${r[1].toFixed(4)} pop${r[2].toFixed(1)}`).join(' | '));
const minP = Math.min(...rows.map(r => r[1])), maxP = Math.max(...rows.map(r => r[1]));
console.log('price range', minP, maxP);
// consistency: candle extremes vs tick scan
const a = assets.find(x => x.symbol === 'CHATGPT')!;
for (const tf of ['1m','5m','15m','1h','4h','1d','1w'] as const) {
  const t0 = performance.now();
  const c = buildCandles(a, tf, now, undefined, tf === '1d' ? 3000 : tf === '1w' ? 3200 : 600);
  const ms = performance.now() - t0;
  const last = c[c.length - 1];
  console.log(tf, 'candles', c.length, 'ms', ms.toFixed(1), 'last', last && last.close.toFixed(2), 'first', c[0] && new Date(c[0].time*1000).toISOString().slice(0,10));
}
const eliza = assets.find(x => x.symbol === 'ELIZA')!;
const t0 = performance.now(); const ec = buildCandles(eliza, '1w', now, undefined, 3200); console.log('ELIZA 1w', ec.length, (performance.now()-t0).toFixed(1),'ms first', new Date(ec[0].time*1000).toISOString().slice(0,10));
const t1 = performance.now();
for (const x of assets) tickerStats(x, now);
console.log('stats all ms', (performance.now() - t1).toFixed(1));
// exactness check: 1m candle high equals max over 1s scan
const ex = pathExtremes(a, now - 60000, now, undefined, TICK_MS)!;
let hi = -Infinity, lo = Infinity;
for (let t = now - 60000; t <= now; t += 250) { const p = priceAt(a, t); hi = Math.max(hi, p); lo = Math.min(lo, p); }
console.log('tick-exact hi/lo', ex.high.toFixed(6), hi.toFixed(6), ex.low.toFixed(6), lo.toFixed(6));
// daily return distribution
const rets: number[] = [];
for (let d = 1; d < 365; d++) { const p0 = priceAt(a, now - d*86400000), p1 = priceAt(a, now - (d-1)*86400000); rets.push(Math.log(p1/p0)); }
const sd = Math.sqrt(rets.reduce((s,x)=>s+x*x,0)/rets.length);
console.log('CHATGPT daily ret sd', (sd*100).toFixed(2)+'%');
// pop timeline samples
for (const sym of ['GPT4','DSR1','SORA2','FABLE52','GPT63','BARD','DEEPBLUE']) {
  const x = assets.find(y => y.symbol === sym)!;
  const pts = [x.launch, x.launch + 30*864e5, x.launch + 365*864e5, now].map(t => t <= now ? popularity(x, t).toFixed(1) : '-');
  console.log(sym, 'pop launch/+30d/+1y/now', pts.join(' / '), 'price now', priceAt(x, now).toFixed(3));
}
