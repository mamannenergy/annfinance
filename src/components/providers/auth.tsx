'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api } from '@/lib/client/api';
import type { AccountSnapshot, OrderDoc, PublicUser } from '@/lib/core/types';

/** Resting orders are matched when the account is polled; placing or cancelling an order refreshes at once. */
const ACCOUNT_POLL_MS = 12_000;

type AuthMode = 'login' | 'register';

interface AuthValue {
  user: PublicUser | null;
  loading: boolean;
  account: AccountSnapshot | null;
  openOrders: OrderDoc[];
  /** Increments whenever the account changes (orders, fills, reset). */
  accountVersion: number;
  refreshAccount: () => Promise<unknown>;
  setSession: (u: PublicUser | null) => void;
  logout: () => Promise<void>;
  authMode: AuthMode | null;
  openAuth: (mode: AuthMode) => void;
  closeAuth: () => void;
}

const AuthCtx = createContext<AuthValue | null>(null);

interface AccountResponse {
  user: PublicUser;
  account: AccountSnapshot;
  openOrders: OrderDoc[];
  fills: number;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<PublicUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [account, setAccount] = useState<AccountSnapshot | null>(null);
  const [openOrders, setOpenOrders] = useState<OrderDoc[]>([]);
  const [accountVersion, setAccountVersion] = useState(0);
  const [authMode, setAuthMode] = useState<AuthMode | null>(null);

  useEffect(() => {
    let stop: (() => void) | null = null;
    let cancelled = false;
    const load = () =>
      api<{ user: PublicUser | null }>('/api/auth/me')
        .then((r) => setUser(r.user))
        .catch(() => setUser(null))
        .finally(() => setLoading(false));
    load();
    // Follow sign-ins and sign-outs that happen in another tab.
    import('@/lib/backend')
      .then(({ watchAuth }) =>
        watchAuth((a) => {
          setUser((cur) => {
            if ((a?.uid ?? null) !== (cur?.id ?? null)) load();
            return cur;
          });
        }),
      )
      .then((unsub) => {
        if (cancelled) unsub();
        else stop = unsub;
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      stop?.();
    };
  }, []);

  const applyAccount = useCallback((r: AccountResponse) => {
    setUser(r.user);
    setAccount(r.account);
    setOpenOrders(r.openOrders);
    setAccountVersion((v) => v + 1);
    if (r.fills > 0) window.dispatchEvent(new CustomEvent('aix:fills', { detail: r.fills }));
  }, []);
  const onAccountError = useCallback((e: unknown) => {
    if ((e as { status?: number }).status === 401) {
      setUser(null);
      setAccount(null);
      setOpenOrders([]);
    }
  }, []);
  const refreshAccount = useCallback(
    () => api<AccountResponse>('/api/account').then(applyAccount).catch(onAccountError),
    [applyAccount, onAccountError],
  );

  const userId = user?.id;
  useEffect(() => {
    if (!userId) return;
    let last = 0;
    const load = () => {
      last = Date.now();
      api<AccountResponse>('/api/account').then(applyAccount).catch(onAccountError);
    };
    load();
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') load();
    }, ACCOUNT_POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible' && Date.now() - last > 5_000) load();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [userId, applyAccount, onAccountError]);

  const setSession = useCallback((u: PublicUser | null) => {
    setUser(u);
    if (!u) {
      setAccount(null);
      setOpenOrders([]);
    }
  }, []);

  const logout = useCallback(async () => {
    try {
      await api('/api/auth/logout', { method: 'POST', body: {} });
    } finally {
      setSession(null);
    }
  }, [setSession]);

  const value = useMemo<AuthValue>(
    () => ({
      user,
      loading,
      account,
      openOrders,
      accountVersion,
      refreshAccount,
      setSession,
      logout,
      authMode,
      openAuth: (m) => setAuthMode(m),
      closeAuth: () => setAuthMode(null),
    }),
    [user, loading, account, openOrders, accountVersion, refreshAccount, setSession, logout, authMode],
  );
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}

export function useAuth(): AuthValue {
  const v = useContext(AuthCtx);
  if (!v) throw new Error('useAuth must be used inside AuthProvider');
  return v;
}
