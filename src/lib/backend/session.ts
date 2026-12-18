import { AppError } from '@/lib/core/errors';
import { getMarket } from '@/lib/core/market';
import { getRepo } from '@/lib/core/repo';
import { toPublicUser, type PublicUser, type UserDoc } from '@/lib/core/types';
import type { AuthAdapter, AuthUser } from './auth';
import { isAdminEmail } from './config';

let adapter: AuthAdapter | null = null;

export function setAuthAdapter(a: AuthAdapter): void {
  adapter = a;
}

export function getAuthAdapter(): AuthAdapter {
  if (!adapter) throw new Error('Sign-in has not been initialised');
  return adapter;
}

export const DEFAULT_WATCHLIST = ['CHATGPT', 'GPT63', 'FABLE52', 'GEMINI4N', 'CLAUDECODE'];

/** A brand-new demo account, shaped to pass the create rule in firestore.rules. */
export function newUserDoc(a: AuthUser, name: string, startingBalance: number): UserDoc {
  const now = Date.now();
  return {
    id: a.uid,
    email: a.email,
    name,
    role: 'user',
    status: 'active',
    createdAt: now,
    lastLoginAt: now,
    cash: startingBalance,
    reservedCash: 0,
    holdings: {},
    startingBalance,
    resets: 0,
    feesPaid: 0,
    realizedPnl: 0,
    tradeCount: 0,
    volume: 0,
    openOrderCount: 0,
    watchlist: DEFAULT_WATCHLIST,
    alerts: [],
  };
}

/** The signed-in person's account document, created on first use. */
export async function ensureUserDoc(a: AuthUser, name?: string): Promise<UserDoc> {
  const repo = getRepo();
  const existing = await repo.getUser(a.uid);
  if (existing) return existing;
  const m = await getMarket();
  const fallbackName = (name || a.name || a.email.split('@')[0] || 'Trader').replace(/[^\p{L}\p{N} ._'-]/gu, '').slice(0, 32).padEnd(2, '_');
  const doc = newUserDoc(a, fallbackName, m.state.settings.startingBalance);
  await repo.createUser(doc);
  return (await repo.getUser(a.uid)) ?? doc;
}

export function sessionIsAdmin(): boolean {
  const a = adapter?.current();
  return !!a && isAdminEmail(a.email) && (adapter!.kind === 'local' || a.emailVerified);
}

export function publicUser(u: UserDoc): PublicUser {
  const a = adapter?.current();
  return { ...toPublicUser(u, isAdminEmail(u.email)), emailVerified: a?.uid === u.id ? a.emailVerified : true };
}

export async function requireUser(): Promise<UserDoc> {
  const auth = getAuthAdapter();
  await auth.ready();
  const a = auth.current();
  if (!a) throw new AppError(401, 'Please log in to continue');
  const u = await ensureUserDoc(a);
  if (u.status !== 'active') throw new AppError(403, 'This account has been suspended.');
  return u;
}

export async function requireAdmin(): Promise<UserDoc> {
  const u = await requireUser();
  const auth = getAuthAdapter();
  const a = auth.current();
  if (!a || !isAdminEmail(a.email)) throw new AppError(403, 'Admin access required');
  if (auth.kind === 'firebase' && !a.emailVerified) {
    const fresh = await auth.refresh();
    if (!fresh?.emailVerified) throw new AppError(403, 'Confirm your email address first: open the link we emailed you, then reload this page.');
  }
  return u;
}
