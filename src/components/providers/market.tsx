'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '@/lib/client/api';
import { assetMap, resolveAssets, type Asset } from '@/lib/market/assets';
import { adjustmentsBySymbol, priceAt, tickerStats, type TickerStats } from '@/lib/market/engine';
import { emptyMarketState, type Adjustment, type MarketState } from '@/lib/market/types';

interface MarketValue {
  ready: boolean;
  error: string | null;
  state: MarketState;
  /** Listed assets (hidden ones removed). */
  assets: Asset[];
  map: Map<string, Asset>;
  adj: Map<string, Adjustment[]>;
  /** Current exchange time (ms). */
  serverNow: () => number;
  refresh: () => Promise<void>;
}

const MarketCtx = createContext<MarketValue | null>(null);
const ClockCtx = createContext<number>(0);
const StatsCtx = createContext<Map<string, TickerStats>>(new Map());

const STATS_MS = 10_000;

async function fetchState() {
  const t0 = Date.now();
  const r = await api<{ serverTime: number; state: MarketState }>('/api/market/state');
  return { ...r, t0, t1: Date.now() };
}

export function MarketProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<MarketState>(() => emptyMarketState());
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const offsetRef = useRef(0);
  const [now, setNow] = useState(0);
  const [stats, setStats] = useState<Map<string, TickerStats>>(new Map());

  const serverNow = useCallback(() => Date.now() + offsetRef.current, []);

  const applyState = useCallback((r: { serverTime: number; state: MarketState; t0: number; t1: number }) => {
    offsetRef.current = r.serverTime - (r.t0 + r.t1) / 2;
    setState((prev) => (prev.version === r.state.version && prev.updatedAt === r.state.updatedAt ? prev : r.state));
    setReady(true);
    setError(navigator.onLine ? null : 'Offline');
  }, []);
  const onError = useCallback((e: unknown) => {
    setError(e instanceof Error ? e.message : 'Could not load market data');
    // Fall back to the built-in catalog so prices still render offline.
    setReady(true);
  }, []);
  const refresh = useCallback(() => fetchState().then(applyState).catch(onError), [applyState, onError]);

  useEffect(() => {
    let stop: (() => void) | null = null;
    let cancelled = false;
    const offline = () => onError(new Error('Offline'));
    const reconnect = () => void refresh();
    window.addEventListener('offline', offline);
    window.addEventListener('online', reconnect);
    fetchState().then(applyState).catch(onError);
    // Admin price changes, listings and settings arrive live (a Firestore listener; a slow poll in local mode).
    import('@/lib/backend')
      .then(({ watchMarket }) =>
        watchMarket((state) => {
          const t = Date.now();
          applyState({ serverTime: t, state, t0: t, t1: t });
        }, onError),
      )
      .then((unsub) => {
        if (cancelled) unsub();
        else stop = unsub;
      })
      .catch(onError);
    return () => {
      cancelled = true;
      window.removeEventListener('offline', offline);
      window.removeEventListener('online', reconnect);
      stop?.();
    };
  }, [applyState, onError, refresh]);

  useEffect(() => {
    const tick = () => {
      if (!document.hidden) setNow(serverNow());
    };
    document.addEventListener('visibilitychange', tick);
    const first = setTimeout(tick, 0);
    const id = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [serverNow]);

  const allAssets = useMemo(() => resolveAssets(state), [state]);
  const assets = useMemo(() => allAssets.filter((a) => !a.hidden), [allAssets]);
  const map = useMemo(() => assetMap(allAssets), [allAssets]);
  const adj = useMemo(() => adjustmentsBySymbol(state.adjustments), [state.adjustments]);

  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    // Each new asset or adjustment snapshot starts a fresh cache.
    const cache = new Map(assets.map((a) => [a.symbol, new Map<number, number>()]));
    const compute = () => {
      if (document.hidden) return;
      const t = serverNow();
      const m = new Map<string, TickerStats>();
      for (const a of assets) if (t >= a.launch) m.set(a.symbol, tickerStats(a, t, adj.get(a.symbol), cache.get(a.symbol)));
      if (!cancelled) setStats(m);
    };
    const first = setTimeout(compute, 30);
    const id = setInterval(compute, STATS_MS);
    document.addEventListener('visibilitychange', compute);
    return () => {
      cancelled = true;
      clearTimeout(first);
      clearInterval(id);
      document.removeEventListener('visibilitychange', compute);
    };
  }, [ready, assets, adj, serverNow]);

  const value = useMemo<MarketValue>(
    () => ({ ready, error, state, assets, map, adj, serverNow, refresh }),
    [ready, error, state, assets, map, adj, serverNow, refresh],
  );

  return (
    <MarketCtx.Provider value={value}>
      <StatsCtx.Provider value={stats}>
        <ClockCtx.Provider value={now}>{children}</ClockCtx.Provider>
      </StatsCtx.Provider>
    </MarketCtx.Provider>
  );
}

export function useMarket(): MarketValue {
  const v = useContext(MarketCtx);
  if (!v) throw new Error('useMarket must be used inside MarketProvider');
  return v;
}

/** Re-renders every second with the synced exchange time. 0 before mount. */
export function useNow(): number {
  return useContext(ClockCtx);
}

export function useStats(): Map<string, TickerStats> {
  return useContext(StatsCtx);
}

/** Live price for one asset (updates every second). */
export function useLivePrice(symbol: string | undefined): number {
  const { map, adj } = useMarket();
  const now = useNow();
  if (!symbol || !now) return NaN;
  const a = map.get(symbol);
  return a ? priceAt(a, now, adj.get(symbol)) : NaN;
}

/** Live price + 24h change computed against the cached 24h open. */
export function useTicker(symbol: string | undefined): { price: number; change24: number; stats?: TickerStats } {
  const price = useLivePrice(symbol);
  const stats = useStats().get(symbol ?? '');
  const change24 = stats && stats.open24 > 0 && Number.isFinite(price) ? price / stats.open24 - 1 : (stats?.change24 ?? NaN);
  return { price, change24, stats };
}
