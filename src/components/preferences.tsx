'use client';
import { useSyncExternalStore, useState } from 'react';
import { useAuth } from './providers/auth';
import { api } from '@/lib/client/api';
import { useToast } from './providers/toast';
function subscribe(fn: () => void) {
  const names = ['storage', 'ann:update', 'popstate', 'hashchange'];
  names.forEach((n) => window.addEventListener(n, fn));
  return () => names.forEach((n) => window.removeEventListener(n, fn));
}
function update() {
  window.dispatchEvent(new Event('ann:update'));
}
export function useClientValue(read: () => string) {
  return useSyncExternalStore(
    subscribe,
    () => {
      try {
        return read();
      } catch {
        return '';
      }
    },
    () => null,
  );
}
export function remember(key: string, value: string) {
  try {
    localStorage.setItem('ann.' + key, value);
    update();
    return true;
  } catch {
    return false;
  }
}
export function query(patch: Record<string, string>) {
  const url = new URL(location.href);
  for (const [k, v] of Object.entries(patch))
    if (v) url.searchParams.set(k, v);
    else url.searchParams.delete(k);
  window.history.replaceState(null, '', url);
  update();
}
export function useWatch() {
  const { user, setSession } = useAuth();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const local = (useClientValue(() => localStorage.getItem('ann.stars') || '') || '').split(',').filter((s) => /^[A-Z0-9]{2,12}$/.test(s));
  const symbols = user?.watchlist ?? local;
  const save = (arr: string[]) => {
    if (arr.length > 100) throw Error('You can save up to 100 models.');
    if (!remember('stars', arr.join(','))) throw Error('Browser storage is unavailable.');
  };
  async function change(symbol?: string) {
    if (busy) return;
    setBusy(true);
    try {
      if (!user) {
        save(!symbol ? [] : local.includes(symbol) ? local.filter((s) => s !== symbol) : [...local, symbol]);
        return;
      }
      let watchlist = user.watchlist;
      for (const s of symbol ? [symbol] : local.filter((s) => !watchlist.includes(s))) {
        if (!watchlist.includes(s) && watchlist.length >= 100) throw Error('Watchlist full. Remove a model first.');
        const result = await api<{ watchlist: string[] }>('/api/account/watchlist', { body: { symbol: s, on: !watchlist.includes(s) } });
        watchlist = result.watchlist;
      }
      setSession({ ...user, watchlist });
      if (!symbol) save([]);
    } catch (e) {
      toast({ kind: 'error', title: e instanceof Error ? e.message : 'Could not update watchlist' });
    } finally {
      setBusy(false);
    }
  }
  return { symbols, local, busy, change };
}
export function Star({ symbol }: { symbol: string }) {
  const { symbols, busy, change } = useWatch();
  const on = symbols.includes(symbol);
  return (
    <button
      type="button"
      className={'min-w-8 shrink-0 text-lg ' + (on ? 'text-gold' : 'text-sub')}
      aria-label={(on ? 'Remove from watchlist ' : 'Add to watchlist ') + symbol}
      aria-pressed={on}
      disabled={busy}
      onClick={(e) => {
        e.stopPropagation();
        void change(symbol);
      }}
    >
      {on ? '★' : '☆'}
    </button>
  );
}
