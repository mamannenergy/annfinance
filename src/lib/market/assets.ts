import { CATALOG } from '@/lib/catalog/data';
import type { CatalogEntry, Category } from '@/lib/catalog/types';
import { hashString, u01 } from './noise';
import type { MarketState } from './types';

export const DAY_MS = 86_400_000;
export const HOUR_MS = 3_600_000;
export const MIN_MS = 60_000;

/** Parse YYYY, YYYY-MM or YYYY-MM-DD into a UTC timestamp (ms). */
export function parseDate(s: string): number {
  const m = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?$/.exec(s.trim());
  if (!m) throw new Error(`Invalid date: ${s}`);
  const y = Number(m[1]);
  const mo = m[2] ? Number(m[2]) - 1 : 0;
  const d = m[3] ? Number(m[3]) : 1;
  return Date.UTC(y, mo, d);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Human label that keeps the precision of the stored date. */
export function releaseLabel(s: string): string {
  const parts = s.split('-');
  if (parts.length === 1) return parts[0];
  const mon = MONTHS[Number(parts[1]) - 1];
  if (parts.length === 2) return `${mon} ${parts[0]}`;
  return `${Number(parts[2])} ${mon} ${parts[0]}`;
}

export interface KeyPoint {
  t: number;
  v: number;
}

/** A catalog entry with every derived field the price engine needs. */
export interface Asset extends CatalogEntry {
  launch: number;
  retiredAt?: number;
  successorAt?: number;
  keyPts?: KeyPoint[];
  seed: number;
  base: number;
  vol: number;
  elasticity: number;
  supply: number;
  plateau: number;
  peakDays: number;
  halfLife: number;
  halted: boolean;
  hidden: boolean;
}

const CATEGORY_VOL: Record<Category, number> = {
  llm: 0.036,
  image: 0.042,
  video: 0.048,
  audio: 0.045,
  code: 0.04,
  agent: 0.05,
  assistant: 0.03,
  science: 0.03,
  robotics: 0.038,
  framework: 0.024,
  research: 0.026,
  legacy: 0.02,
};

function round(n: number, dp: number): number {
  const f = 10 ** dp;
  return Math.round(n * f) / f;
}

function deriveBase(entry: CatalogEntry, seed: number): number {
  if (entry.base && entry.base > 0) return entry.base;
  const u = u01(seed, 7, 1);
  // Popular assets trade at higher nominal prices, like blue chips.
  const lo = entry.hype >= 60 ? 0.6 : entry.hype >= 35 ? 0 : -0.8;
  const hi = entry.hype >= 60 ? 2.5 : entry.hype >= 35 ? 2.0 : 1.3;
  const p = 10 ** (lo + (hi - lo) * u);
  return p >= 10 ? round(p, 2) : round(p, 4);
}

export function resolveEntry(entry: CatalogEntry, state?: MarketState): Asset {
  const o = state?.overrides[entry.symbol] ?? {};
  const merged: CatalogEntry = {
    ...entry,
    ...(o.name ? { name: o.name } : {}),
    ...(o.desc ? { desc: o.desc } : {}),
    ...(o.category ? { category: o.category } : {}),
    ...(o.hype ? { hype: o.hype } : {}),
  };
  const seed = hashString(entry.symbol);
  const base = o.base && o.base > 0 ? o.base : deriveBase(entry, seed);
  const vol = o.vol && o.vol > 0 ? o.vol : entry.vol ?? CATEGORY_VOL[merged.category] * (0.8 + 0.4 * u01(seed, 9, 2));
  const elasticity = o.elasticity && o.elasticity > 0 ? o.elasticity : entry.elasticity ?? 1.1;
  const hype = merged.hype;
  // Market cap at popularity 50 scales with the square of peak attention.
  const cap50 = 1.2e9 * (Math.max(hype, 5) / 50) ** 2;
  return {
    ...merged,
    launch: parseDate(entry.released),
    retiredAt: entry.retired ? parseDate(entry.retired) : undefined,
    keyPts: entry.keys?.map(([d, v]) => ({ t: parseDate(d), v })).sort((a, b) => a.t - b.t),
    seed,
    base,
    vol,
    elasticity,
    supply: Math.round(cap50 / base),
    plateau: entry.plateau ?? hype * 0.3,
    peakDays: entry.peakDays ?? 21,
    halfLife: entry.halfLife ?? 150,
    halted: !!o.halted,
    hidden: !!o.hidden,
  };
}

/** Merge the built-in catalog, admin listings and overrides into tradable assets. */
export function resolveAssets(state?: MarketState): Asset[] {
  const entries: CatalogEntry[] = [...CATALOG];
  if (state) {
    for (const l of Object.values(state.listings)) {
      if (!entries.some((e) => e.symbol === l.symbol)) entries.push({ ...l, custom: true });
    }
  }
  const assets = entries.map((e) => resolveEntry(e, state));
  // A newer model in the same family supersedes the previous one.
  const fam = new Map<string, Asset[]>();
  for (const a of assets) {
    if (!a.family) continue;
    const list = fam.get(a.family) ?? [];
    list.push(a);
    fam.set(a.family, list);
  }
  for (const list of fam.values()) {
    list.sort((a, b) => a.launch - b.launch);
    for (let i = 0; i < list.length - 1; i++) {
      const next = list.slice(i + 1).find((x) => x.launch > list[i].launch);
      if (next) list[i].successorAt = next.launch;
    }
  }
  return assets.sort((a, b) => a.launch - b.launch);
}

export function assetMap(assets: Asset[]): Map<string, Asset> {
  return new Map(assets.map((a) => [a.symbol, a]));
}
