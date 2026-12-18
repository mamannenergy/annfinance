import { ApiError } from './errors';

export { ApiError };

/**
 * Calls the site's backend. There is no server: the request is handled in the
 * browser by src/lib/backend, which talks to Firebase (or local storage in
 * development) under the protection of firestore.rules.
 */
export async function api<T = Record<string, unknown>>(path: string, opts: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const { callApi } = await import('@/lib/backend');
  if (opts.signal?.aborted) throw new ApiError(499, 'Request cancelled');
  return callApi<T>(path, { method: opts.method ?? (opts.body !== undefined ? 'POST' : 'GET'), body: opts.body });
}
