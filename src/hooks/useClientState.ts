'use client';

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';

/** Wall-clock time that refreshes every `ms` (0 until mounted). */
export function useClock(ms = 30_000): number {
  const [now, setNow] = useState(0);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const id = setInterval(tick, ms);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [ms]);
  return now;
}

const LS_EVENT = 'aix:storage';

function subscribe(cb: () => void): () => void {
  window.addEventListener('storage', cb);
  window.addEventListener(LS_EVENT, cb);
  return () => {
    window.removeEventListener('storage', cb);
    window.removeEventListener(LS_EVENT, cb);
  };
}

/**
 * JSON value persisted in localStorage. Renders `fallback` on the server and
 * during hydration, then the stored value — without a hydration mismatch.
 */
export function useStoredJSON<T extends object>(key: string, fallback: T): [T, (next: T) => void] {
  const raw = useSyncExternalStore(
    subscribe,
    () => {
      try {
        return localStorage.getItem(key);
      } catch {
        return null;
      }
    },
    () => null,
  );
  const value = useMemo<T>(() => {
    if (!raw) return fallback;
    try {
      return { ...fallback, ...(JSON.parse(raw) as Partial<T>) };
    } catch {
      return fallback;
    }
  }, [raw, fallback]);
  const set = useCallback(
    (next: T) => {
      try {
        localStorage.setItem(key, JSON.stringify(next));
      } catch {
        /* storage unavailable (private mode) */
      }
      window.dispatchEvent(new Event(LS_EVENT));
    },
    [key],
  );
  return [value, set];
}
