import { primeMarket, setMarketLive } from '@/lib/core/market';
import { getRepo, setRepo } from '@/lib/core/repo';
import type { MarketState } from '@/lib/market/types';
import { ApiError } from '@/lib/client/errors';
import type { AuthUser } from './auth';
import { backendConfig } from './config';
import { findRoute, toStatusError } from './handlers';
import { getAuthAdapter, setAuthAdapter } from './session';

let initP: Promise<void> | null = null;

/** Connect to Firebase (or local storage) once per page. */
export function initBackend(): Promise<void> {
  if (!initP) {
    initP = (async () => {
      if (backendConfig.mode === 'firebase' && backendConfig.firebase) {
        const [{ initializeApp, getApps }, { FirebaseRepo }, { FirebaseAuthAdapter }] = await Promise.all([
          import('firebase/app'),
          import('./firebase-repo'),
          import('./auth-firebase'),
        ]);
        const app = getApps()[0] ?? initializeApp(backendConfig.firebase);
        const key = process.env.NEXT_PUBLIC_APP_CHECK_SITE_KEY?.trim();
        if (key) {
          const { initializeAppCheck, ReCaptchaEnterpriseProvider } = await import('firebase/app-check');
          initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(key), isTokenAutoRefreshEnabled: true });
        }
        setRepo(new FirebaseRepo(app));
        setAuthAdapter(new FirebaseAuthAdapter(app));
      } else {
        const [{ createBrowserLocalRepo }, { LocalAuthAdapter }] = await Promise.all([import('./local-repo'), import('./auth')]);
        setRepo(createBrowserLocalRepo());
        setAuthAdapter(new LocalAuthAdapter());
      }
      await getAuthAdapter().ready();
    })();
    initP.catch(() => {
      initP = null;
    });
  }
  return initP;
}

/** In-browser equivalent of the old HTTP API: same paths, same responses. */
export async function callApi<T>(path: string, opts: { method: string; body?: unknown }): Promise<T> {
  try {
    await initBackend();
  } catch (e) {
    console.error('[backend] could not start', e);
    throw new ApiError(503, 'Could not connect to the database. Check your connection and reload the page.');
  }
  const url = new URL(path, 'https://site.invalid');
  const route = findRoute(opts.method.toUpperCase(), url.pathname);
  if (!route) throw new ApiError(404, `Unknown endpoint ${opts.method} ${url.pathname}`);
  try {
    // Hand the handler a private copy, as a network request would.
    const body = opts.body === undefined ? undefined : structuredClone(opts.body);
    return (await route.handler({ params: route.params, query: url.searchParams, body })) as T;
  } catch (e) {
    const { status, message } = toStatusError(e);
    throw new ApiError(status, message);
  }
}

/** Live market state: a Firestore listener with Firebase, a slow poll in local mode. */
export async function watchMarket(cb: (s: MarketState) => void, onError?: (e: Error) => void): Promise<() => void> {
  await initBackend();
  const repo = getRepo() as ReturnType<typeof getRepo> & { watchMarket?: (cb: (s: MarketState) => void, onError?: (e: Error) => void) => () => void };
  if (repo.watchMarket) {
    const unsub = repo.watchMarket(
      (s) => {
        primeMarket(s);
        setMarketLive(true);
        cb(s);
      },
      (e) => {
        setMarketLive(false);
        onError?.(e);
      },
    );
    return () => {
      setMarketLive(false);
      unsub();
    };
  }
  const id = setInterval(() => {
    if (document.visibilityState === 'visible') {
      repo
        .getMarketState()
        .then((s) => {
          primeMarket(s);
          cb(s);
        })
        .catch((e: Error) => onError?.(e));
    }
  }, 30_000);
  return () => clearInterval(id);
}

/** Sign-in and sign-out, including from another tab. */
export async function watchAuth(cb: (u: AuthUser | null) => void): Promise<() => void> {
  await initBackend();
  return getAuthAdapter().onChange(cb);
}

export { backendConfig };
