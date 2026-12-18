import { assetMap, resolveAssets, type Asset } from '@/lib/market/assets';
import { adjustmentsBySymbol } from '@/lib/market/engine';
import type { Adjustment, MarketState } from '@/lib/market/types';
import { AppError } from './errors';
import { newId } from './ids';
import { getRepo } from './repo';
import type { AuditEntry, UserDoc } from './types';

export interface Market {
  state: MarketState;
  assets: Asset[];
  map: Map<string, Asset>;
  adj: Map<string, Adjustment[]>;
  loadedAt: number;
}

const g = globalThis as unknown as { __aixMarket?: Market };
// Each refresh is one database read. In the browser a live listener keeps this fresh (primeMarket).
const TTL_MS = 10_000;

function build(state: MarketState): Market {
  const assets = resolveAssets(state);
  return { state, assets, map: assetMap(assets), adj: adjustmentsBySymbol(state.adjustments), loadedAt: Date.now() };
}

let live = false;

/** While a live listener feeds primeMarket, the cache is always current and needs no re-reads. */
export function setMarketLive(on: boolean): void {
  live = on;
}

/** Feed a market state that arrived some other way (e.g. a live listener) into the cache. */
export function primeMarket(state: MarketState): Market {
  const cached = g.__aixMarket;
  if (cached && cached.state.version === state.version && cached.state.updatedAt === state.updatedAt) {
    cached.loadedAt = Date.now();
    return cached;
  }
  const m = build(state);
  g.__aixMarket = m;
  return m;
}

/** Market state with resolved assets, cached for a few seconds. */
export async function getMarket(force = false): Promise<Market> {
  const cached = g.__aixMarket;
  if (!force && cached && (live || Date.now() - cached.loadedAt < TTL_MS)) return cached;
  return primeMarket(await getRepo().getMarketState());
}

/** Firestore caps one document at 1 MiB; keep the market document safely below that. */
const MARKET_STATE_MAX_BYTES = 900_000;

export async function updateMarket(fn: (s: MarketState) => void): Promise<Market> {
  await getRepo().updateMarketState((s) => {
    fn(s);
    if (new TextEncoder().encode(JSON.stringify(s)).length > MARKET_STATE_MAX_BYTES) {
      throw new AppError(413, 'Market settings are full. Remove old price adjustments or unused listings, then try again.');
    }
  });
  return getMarket(true);
}

export async function audit(actor: Pick<UserDoc, 'id' | 'email'> | 'system', action: string, target?: string, details?: Record<string, unknown>): Promise<void> {
  const entry: AuditEntry = {
    id: newId('a_'),
    ts: Date.now(),
    actorId: actor === 'system' ? 'system' : actor.id,
    actorEmail: actor === 'system' ? 'system' : actor.email,
    action,
    target,
    details,
  };
  try {
    await getRepo().addAudit(entry);
  } catch (e) {
    console.warn('[audit] could not write entry', action, e instanceof Error ? e.message : e);
  }
}
