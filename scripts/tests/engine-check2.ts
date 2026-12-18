import { resolveAssets } from '@/lib/market/assets';
import { buildCandles, popularity } from '@/lib/market/engine';
const now = Date.UTC(2026, 11, 15, 12);
const as = resolveAssets();
const e = as.find((x) => x.symbol === 'ELIZA')!;
const c = buildCandles(e, '1w', now, undefined, 3200);
console.log(c.length, new Date(c[0].time * 1000).toISOString());
let over = 0;
for (const a of as) { const p = popularity(a, now); if (p > a.hype * 1.12) over++; }
console.log('pop>hype*1.12:', over);
