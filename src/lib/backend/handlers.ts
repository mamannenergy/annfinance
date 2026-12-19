import { ZodError } from 'zod';
import { CATALOG } from '@/lib/catalog/data';
import type { CatalogEntry } from '@/lib/catalog/types';
import { AppError } from '@/lib/core/errors';
import { newId } from '@/lib/core/ids';
import { computeLeaderboard, type Leaderboard } from '@/lib/core/leaderboard';
import { audit, getMarket, updateMarket } from '@/lib/core/market';
import { getRepo } from '@/lib/core/repo';
import {
  AdjustmentSchema,
  AlertSchema,
  AssetPatchSchema,
  ListingSchema,
  LoginSchema,
  OrderSchema,
  RegisterSchema,
  SettingsSchema,
  UserActionSchema,
  WatchlistSchema,
  emailSchema,
} from '@/lib/core/schemas';
import { accountSnapshot, adjustCash, cancelOrder, matchAllOrders, matchUserOrders, placeOrder, resetAccount } from '@/lib/core/trading';
import type { UserDoc } from '@/lib/core/types';
import { priceAt } from '@/lib/market/engine';
import type { Adjustment } from '@/lib/market/types';
import { NEWS_SOURCES } from '@/lib/news/sources';
import type { NewsCategory, NewsFeedStatus, NewsItem } from '@/lib/news/types';
import { backendConfig } from './config';
import { statsOf } from './firebase-repo';
import { ensureUserDoc, getAuthAdapter, publicUser, requireAdmin, requireUser } from './session';

export interface Ctx {
  params: Record<string, string>;
  query: URLSearchParams;
  body: unknown;
}
type Handler = (ctx: Ctx) => Promise<unknown>;

interface Route {
  method: string;
  re: RegExp;
  keys: string[];
  handler: Handler;
}

const routes: Route[] = [];

function on(method: string, path: string, handler: Handler): void {
  const keys: string[] = [];
  const re = new RegExp(`^${path.replace(/:(\w+)/g, (_m, k: string) => (keys.push(k), '([^/]+)'))}/?$`);
  routes.push({ method, re, keys, handler });
}

export function findRoute(method: string, pathname: string): { handler: Handler; params: Record<string, string> } | null {
  for (const r of routes) {
    if (r.method !== method) continue;
    const m = r.re.exec(pathname);
    if (!m) continue;
    const params: Record<string, string> = {};
    r.keys.forEach((k, i) => (params[k] = decodeURIComponent(m[i + 1])));
    return { handler: r.handler, params };
  }
  return null;
}

const num = (q: URLSearchParams, k: string, def: number, max: number) => Math.min(max, Math.max(1, Number(q.get(k)) || def));

// ─── Auth ────────────────────────────────────────────────────────────────

on('POST', '/api/auth/register', async ({ body }) => {
  const b = RegisterSchema.parse(body);
  const a = await getAuthAdapter().signUp(b.email, b.password, b.name);
  const u = await ensureUserDoc(a, b.name);
  return { user: publicUser(u) };
});

on('POST', '/api/auth/login', async ({ body }) => {
  const b = LoginSchema.parse(body);
  const auth = getAuthAdapter();
  await auth.signIn(b.email, b.password);
  try {
    const u = await requireUser();
    await getRepo()
      .patchUser(u.id, { lastLoginAt: Date.now() })
      .catch(() => undefined);
    return { user: publicUser(u) };
  } catch (e) {
    await auth.signOut();
    throw e;
  }
});

on('GET', '/api/auth/me', async () => {
  const auth = getAuthAdapter();
  await auth.ready();
  const a = auth.current();
  if (!a) return { user: null };
  const u = await ensureUserDoc(a);
  if (u.status !== 'active') {
    await auth.signOut();
    return { user: null };
  }
  return { user: publicUser(u) };
});

on('POST', '/api/auth/logout', async () => {
  await getAuthAdapter().signOut();
  return {};
});

on('POST', '/api/auth/reset-password', async ({ body }) => {
  const email = emailSchema.parse((body as { email?: unknown })?.email);
  await getAuthAdapter().resetPassword(email);
  return { sent: true };
});

on('POST', '/api/auth/verify', async () => {
  await getAuthAdapter().sendVerification();
  return { sent: true };
});

on('POST', '/api/auth/refresh', async () => {
  const a = await getAuthAdapter().refresh();
  if (!a) return { user: null };
  const u = await getRepo().getUser(a.uid);
  return { user: u ? publicUser(u) : null };
});

// ─── Market & account ───────────────────────────────────────────────────

on('GET', '/api/market/state', async () => {
  const m = await getMarket(true);
  return { serverTime: Date.now(), state: m.state };
});

on('GET', '/api/account', async () => {
  const signedIn = await requireUser();
  const m = await getMarket();
  const repo = getRepo();
  let u = signedIn;
  // Read open orders once per poll and reuse them for matching.
  let openOrders = (u.openOrderCount ?? 0) > 0 ? await repo.listUserOpenOrders(u.id) : [];
  let fills = 0;
  if (openOrders.length) {
    try {
      fills = await matchUserOrders(u.id, { market: m, open: openOrders });
    } catch (e) {
      console.warn('[account] matching failed', e);
    }
  }
  if (fills) {
    u = (await repo.getUser(u.id)) ?? u;
    openOrders = (u.openOrderCount ?? 0) > 0 ? await repo.listUserOpenOrders(u.id) : [];
  }
  openOrders.sort((a, b) => b.createdAt - a.createdAt);
  return { user: publicUser(u), account: accountSnapshot(u, m), openOrders, fills };
});

on('GET', '/api/account/orders', async ({ query }) => {
  const u = await requireUser();
  return { orders: await getRepo().listUserOrders(u.id, num(query, 'limit', 100, 500)) };
});

on('GET', '/api/account/trades', async ({ query }) => {
  const u = await requireUser();
  return { trades: await getRepo().listUserTrades(u.id, num(query, 'limit', 200, 2000)) };
});

on('POST', '/api/account/reset', async () => {
  const u = await requireUser();
  const m = await getMarket();
  await resetAccount(u.id, m.state.settings.startingBalance);
  const fresh = await getRepo().getUser(u.id);
  return { account: fresh ? accountSnapshot(fresh, m) : null };
});

on('POST', '/api/account/ranking', async ({ body }) => {
  const u = await requireUser();
  const alias = (body as { alias?: unknown })?.alias;
  if (typeof alias !== 'string' || (alias !== '' && !/^[A-Za-z0-9_-]{2,24}$/.test(alias)))
    throw new AppError(400, 'Choose 2–24 letters, digits, underscores or hyphens.');
  await getRepo().patchUser(u.id, { rankingAlias: alias });
  return { rankingAlias: alias };
});

on('POST', '/api/account/watchlist', async ({ body }) => {
  const u = await requireUser();
  const { symbol, on: add } = WatchlistSchema.parse(body);
  const set = new Set(u.watchlist ?? []);
  if (add) set.add(symbol);
  else set.delete(symbol);
  const watchlist = [...set].slice(0, 100);
  await getRepo().patchUser(u.id, { watchlist });
  return { watchlist };
});

on('POST', '/api/account/alerts', async ({ body }) => {
  const u = await requireUser();
  const b = AlertSchema.parse(body);
  let alerts = [...(u.alerts ?? [])];
  if (b.action === 'add') {
    if (alerts.filter((a) => !a.triggeredAt).length >= 30) throw new AppError(400, 'You can have at most 30 active alerts');
    alerts.unshift({ id: newId('al_'), symbol: b.symbol, condition: b.condition, price: b.price, createdAt: Date.now() });
  } else if (b.action === 'remove') {
    alerts = alerts.filter((a) => a.id !== b.id);
  } else {
    alerts = alerts.map((a) => (a.id === b.id && !a.triggeredAt ? { ...a, triggeredAt: Date.now() } : a));
  }
  alerts = alerts.slice(0, 60);
  await getRepo().patchUser(u.id, { alerts });
  return { alerts };
});

const orderTimes: number[] = [];

on('POST', '/api/orders', async ({ body }) => {
  const u = await requireUser();
  const now = Date.now();
  while (orderTimes.length && now - orderTimes[0] > 60_000) orderTimes.shift();
  if (orderTimes.length >= 40) throw new AppError(429, 'Too many orders in a minute. Please slow down.');
  orderTimes.push(now);
  const b = OrderSchema.parse(body);
  const result = await placeOrder(u.id, b);
  // The transaction is committed. A delayed account read must never look like a failed order.
  const account = await Promise.all([getMarket(), getRepo().getUser(u.id)])
    .then(([market, fresh]) => (fresh ? accountSnapshot(fresh, market) : null))
    .catch(() => null);
  return { ...result, account };
});

on('DELETE', '/api/orders/:id', async ({ params }) => {
  const u = await requireUser();
  return { order: await cancelOrder(u.id, params.id) };
});

// ─── News (built hourly by GitHub Actions into /data/news.json) ─────────

interface NewsFile {
  items: NewsItem[];
  feeds: NewsFeedStatus[];
  fetchedAt: number;
}
let newsCache: { at: number; data: NewsFile } | null = null;

export async function loadNews(force = false): Promise<NewsFile> {
  if (!force && newsCache && Date.now() - newsCache.at < 5 * 60_000) return newsCache.data;
  try {
    const r = await fetch('/data/news.json', { cache: 'no-cache' });
    if (!r.ok) throw new Error(String(r.status));
    const data = (await r.json()) as NewsFile;
    newsCache = { at: Date.now(), data };
    return data;
  } catch {
    return newsCache?.data ?? { items: [], feeds: [], fetchedAt: 0 };
  }
}

on('GET', '/api/news', async ({ query }) => {
  const category = query.get('category') as NewsCategory | 'all' | null;
  const symbol = query.get('symbol')?.toUpperCase();
  const q = query.get('q')?.trim().toLowerCase();
  const limit = num(query, 'limit', 80, 300);
  const [m, news] = await Promise.all([getMarket(), loadNews()]);
  const disabled = new Set(m.state.settings.disabledNewsSources ?? []);
  let items = news.items.filter((x) => !disabled.has(x.feed));
  if (category && category !== 'all') items = items.filter((x) => x.category === category);
  if (symbol) items = items.filter((x) => x.tickers.includes(symbol));
  if (q) items = items.filter((x) => x.title.toLowerCase().includes(q) || x.summary.toLowerCase().includes(q) || x.source.toLowerCase().includes(q));
  return { items: items.slice(0, limit), total: items.length, fetchedAt: news.fetchedAt, feeds: news.feeds.filter((f) => !disabled.has(f.id)) };
});

// ─── Leaderboard (computed nightly by GitHub Actions; live in local mode) ──

on('GET', '/api/leaderboard', async () => {
  const repo = getRepo();
  if (repo.kind === 'firebase') {
    const lb = await (repo as unknown as { getLeaderboard(): Promise<Leaderboard | null> }).getLeaderboard();
    return lb?.format === 2 ? lb : { rows: [], traders: 0, updatedAt: 0 };
  }
  const [m, users] = await Promise.all([getMarket(), repo.listUsers(2000)]);
  return computeLeaderboard(users, m);
});

// ─── Admin ──────────────────────────────────────────────────────────────

const actor = (u: UserDoc) => ({ id: u.id, email: u.email });
const MAX_ADMIN_ADJUSTMENTS = 1500;

on('GET', '/api/admin/overview', async () => {
  await requireAdmin();
  const repo = getRepo();
  const [m, users, open, recent, log, news] = await Promise.all([
    getMarket(true),
    repo.listUsers(5000),
    repo.listAllOpenOrders(5000),
    repo.listRecentTrades(25),
    repo.listAudit(500),
    loadNews(),
  ]);
  const lastJob = log.find((a) => a.action.startsWith('jobs.'));
  return {
    users: users.length,
    platform: statsOf(users),
    flagged: users.filter((u) => u.flagged).length,
    openOrders: open.length,
    recentTrades: recent,
    assets: m.assets.length,
    listed: m.assets.filter((a) => !a.hidden).length,
    halted: m.assets.filter((a) => a.halted).map((a) => a.symbol),
    adjustments: m.state.adjustments.length,
    settings: m.state.settings,
    stateVersion: m.state.version,
    system: {
      storage: repo.kind,
      firebaseProject: backendConfig.firebase?.projectId ?? null,
      adminEmails: backendConfig.adminEmails.length,
      lastJobAt: lastJob?.ts ?? null,
      lastJob: lastJob ? { action: lastJob.action, details: lastJob.details ?? {} } : null,
      newsFetchedAt: news.fetchedAt || null,
      newsFeedsOk: news.feeds.filter((f) => f.ok).length,
      newsFeeds: news.feeds.length,
    },
  };
});

on('GET', '/api/admin/adjustments', async () => {
  await requireAdmin();
  const m = await getMarket(true);
  return { adjustments: [...m.state.adjustments].sort((a, b) => b.createdAt - a.createdAt) };
});

on('POST', '/api/admin/adjustments', async ({ body }) => {
  const admin = await requireAdmin();
  const b = AdjustmentSchema.parse(body);
  const m = await getMarket(true);
  const a = m.map.get(b.symbol);
  if (!a) throw new AppError(404, `Unknown symbol ${b.symbol}`);
  const now = Date.now();
  if (now < a.launch) throw new AppError(409, 'This asset is not listed yet');
  if (m.state.adjustments.filter((x) => x.by !== 'news-engine').length >= MAX_ADMIN_ADJUSTMENTS) {
    throw new AppError(400, 'Adjustment limit reached. Remove old adjustments first.');
  }
  const current = priceAt(a, now, m.adj.get(a.symbol));
  // The market document is public, so the internal note stays in the (admin-only) audit log.
  const base = { id: newId('adj_'), symbol: a.symbol, by: 'admin', createdAt: now, publicNote: b.publicNote?.trim() || undefined };
  let adj: Adjustment;
  if (b.kind === 'shift') {
    adj = { ...base, kind: 'shift', start: now, factor: b.targetPrice / current, fromPrice: current, toPrice: b.targetPrice };
  } else if (b.kind === 'glide') {
    adj = {
      ...base,
      kind: 'glide',
      start: now,
      end: now + b.durationMinutes * 60_000,
      factor: b.targetPrice / current,
      fromPrice: current,
      toPrice: b.targetPrice,
    };
  } else if (b.kind === 'correction') {
    if (b.to <= b.from) throw new AppError(400, 'The correction end must be after its start');
    if (b.from < a.launch) throw new AppError(400, 'The correction cannot start before the asset launched');
    if (b.to > now + 30 * 86_400_000) throw new AppError(400, 'The correction cannot end more than 30 days in the future');
    adj = { ...base, kind: 'correction', start: b.from, end: b.to, factor: 1 + b.percent / 100 };
  } else {
    adj = { ...base, kind: 'volatility', start: now, end: b.durationMinutes ? now + b.durationMinutes * 60_000 : undefined, vol: b.multiplier };
  }
  if (adj.factor !== undefined && (!Number.isFinite(adj.factor) || adj.factor < 0.01 || adj.factor > 100)) {
    throw new AppError(400, 'That change is too large (limit: 100× up or down in one step)');
  }
  const next = await updateMarket((s) => {
    s.adjustments.push(adj);
  });
  const after = priceAt(a, now + 1, next.adj.get(a.symbol));
  await audit(actor(admin), `market.${adj.kind}`, a.symbol, {
    adjustmentId: adj.id,
    from: current,
    to: adj.toPrice,
    factor: adj.factor,
    vol: adj.vol,
    start: adj.start,
    end: adj.end,
    note: b.note,
    publicNote: adj.publicNote,
  });
  return { adjustment: adj, priceBefore: current, priceAfter: after };
});

on('DELETE', '/api/admin/adjustments/:id', async ({ params }) => {
  const admin = await requireAdmin();
  const m = await getMarket(true);
  const adj = m.state.adjustments.find((x) => x.id === params.id);
  if (!adj) throw new AppError(404, 'Adjustment not found');
  await updateMarket((s) => {
    s.adjustments = s.adjustments.filter((x) => x.id !== params.id);
  });
  await audit(actor(admin), 'market.adjustment.remove', adj.symbol, { adjustmentId: params.id, kind: adj.kind, factor: adj.factor, vol: adj.vol });
  return { removed: params.id };
});

on('PATCH', '/api/admin/assets', async ({ body }) => {
  const admin = await requireAdmin();
  const { symbol, patch } = AssetPatchSchema.parse(body);
  const m = await getMarket(true);
  if (!m.map.has(symbol)) throw new AppError(404, `Unknown symbol ${symbol}`);
  await updateMarket((s) => {
    const next = { ...(s.overrides[symbol] ?? {}), ...patch };
    for (const k of Object.keys(next) as (keyof typeof next)[]) if (next[k] === undefined) delete next[k];
    s.overrides[symbol] = next;
  });
  await audit(actor(admin), 'asset.update', symbol, patch);
  return { symbol, patch };
});

on('POST', '/api/admin/assets', async ({ body }) => {
  const admin = await requireAdmin();
  const b = ListingSchema.parse(body);
  const m = await getMarket(true);
  if (m.map.has(b.symbol) || CATALOG.some((c) => c.symbol === b.symbol)) throw new AppError(409, `Symbol ${b.symbol} already exists`);
  const entry: CatalogEntry = { ...b, custom: true };
  await updateMarket((s) => {
    s.listings[b.symbol] = entry;
  });
  await audit(actor(admin), 'asset.list', b.symbol, { name: b.name, org: b.org, released: b.released });
  return { listing: entry };
});

on('GET', '/api/admin/users', async ({ query }) => {
  await requireAdmin();
  const q = query.get('q')?.trim().toLowerCase() ?? '';
  const [m, users] = await Promise.all([getMarket(), getRepo().listUsers(5000)]);
  const now = Date.now();
  const rows = users
    .filter((u) => !q || u.email.includes(q) || u.name.toLowerCase().includes(q) || u.id === q)
    .slice(0, 500)
    .map((u) => {
      const s = accountSnapshot(u, m, now);
      return {
        id: u.id,
        email: u.email,
        name: u.name,
        role: publicUser(u).role,
        status: u.status,
        createdAt: u.createdAt,
        lastLoginAt: u.lastLoginAt ?? null,
        cash: u.cash,
        equity: s.equity,
        returnPct: s.returnPct,
        trades: u.tradeCount ?? 0,
        feesPaid: u.feesPaid ?? 0,
        openOrders: u.openOrderCount ?? 0,
        resets: u.resets ?? 0,
        flagged: !!u.flagged,
      };
    });
  return { users: rows, total: users.length };
});

on('GET', '/api/admin/users/:id', async ({ params }) => {
  await requireAdmin();
  const repo = getRepo();
  const u = await repo.getUser(params.id);
  if (!u) throw new AppError(404, 'User not found');
  const [m, open, orders, trades] = await Promise.all([
    getMarket(),
    repo.listUserOpenOrders(u.id),
    repo.listUserOrders(u.id, 100),
    repo.listUserTrades(u.id, 100),
  ]);
  return {
    user: {
      ...publicUser(u),
      lastLoginAt: u.lastLoginAt ?? null,
      tradeCount: u.tradeCount ?? 0,
      volume: u.volume ?? 0,
      feesPaid: u.feesPaid ?? 0,
      flagged: !!u.flagged,
      flaggedReason: u.flaggedReason ?? null,
    },
    account: accountSnapshot(u, m),
    openOrders: open,
    orders,
    trades,
  };
});

on('PATCH', '/api/admin/users/:id', async ({ params, body }) => {
  const admin = await requireAdmin();
  const b = UserActionSchema.parse(body);
  const repo = getRepo();
  const u = await repo.getUser(params.id);
  if (!u) throw new AppError(404, 'User not found');
  const self = u.id === admin.id;
  switch (b.action) {
    case 'credit':
      await adjustCash(u.id, b.amount);
      break;
    case 'debit':
      await adjustCash(u.id, -b.amount);
      break;
    case 'reset': {
      const m = await getMarket();
      await resetAccount(u.id, m.state.settings.startingBalance);
      await repo.patchUser(u.id, { flagged: false, flaggedReason: '' });
      break;
    }
    case 'suspend':
      if (self) throw new AppError(400, 'You cannot suspend your own account');
      await repo.patchUser(u.id, { status: 'suspended' });
      break;
    case 'activate':
      await repo.patchUser(u.id, { status: 'active' });
      break;
    default:
      throw new AppError(400, 'Admin rights are set by the admin e-mail list in src/config/site.json and firestore.rules.');
  }
  await audit(actor(admin), `user.${b.action}`, u.id, {
    email: u.email,
    ...('amount' in b ? { amount: b.amount } : {}),
    ...('note' in b && b.note ? { note: b.note } : {}),
  });
  const fresh = await repo.getUser(u.id);
  const m = await getMarket();
  return { user: fresh ? publicUser(fresh) : null, account: fresh ? accountSnapshot(fresh, m) : null };
});

on('GET', '/api/admin/orders', async () => {
  await requireAdmin();
  const repo = getRepo();
  const [open, trades, users] = await Promise.all([repo.listAllOpenOrders(1000), repo.listRecentTrades(300), repo.listUsers(5000)]);
  const names: Record<string, { email: string; name: string }> = {};
  for (const u of users) names[u.id] = { email: u.email, name: u.name };
  open.sort((a, b) => b.createdAt - a.createdAt);
  return { openOrders: open, trades, users: names };
});

on('DELETE', '/api/admin/orders/:id', async ({ params, query }) => {
  const admin = await requireAdmin();
  const uid = query.get('uid');
  if (!uid) throw new AppError(400, 'uid is required');
  const order = await cancelOrder(uid, params.id, 'Cancelled by exchange admin');
  await audit(actor(admin), 'order.cancel', params.id, { userId: uid, symbol: order.symbol, side: order.side, qty: order.qty });
  return { order };
});

on('GET', '/api/admin/settings', async () => {
  await requireAdmin();
  const m = await getMarket(true);
  return { settings: m.state.settings, newsSources: NEWS_SOURCES.map(({ id, name, category, kind }) => ({ id, name, category, kind })) };
});

on('PATCH', '/api/admin/settings', async ({ body }) => {
  const admin = await requireAdmin();
  const patch = SettingsSchema.parse(body);
  const next = await updateMarket((s) => {
    s.settings = { ...s.settings, ...patch, announcement: patch.announcement ?? s.settings.announcement };
  });
  await audit(actor(admin), 'settings.update', undefined, patch);
  return { settings: next.state.settings };
});

on('GET', '/api/admin/audit', async ({ query }) => {
  await requireAdmin();
  return { entries: await getRepo().listAudit(num(query, 'limit', 300, 1000)) };
});

on('POST', '/api/admin/match', async () => {
  const admin = await requireAdmin();
  const result = await matchAllOrders();
  await audit(actor(admin), 'orders.match', undefined, result);
  return result;
});

on('POST', '/api/admin/news', async () => {
  await requireAdmin();
  const news = await loadNews(true);
  return { fetchedAt: news.fetchedAt, items: news.items.length, feeds: news.feeds };
});

on('GET', '/api/admin/backups', async () => {
  await requireAdmin();
  return { configured: false, backups: [] };
});

on('GET', '/api/admin/backups/export', async () => {
  const admin = await requireAdmin();
  const data = await getRepo().exportAll();
  await audit(actor(admin), 'backup.download', undefined, { users: data.users.length, orders: data.orders.length, trades: data.trades.length });
  return data;
});

/** Turn any failure into a status + message the interface can show. */
export function toStatusError(e: unknown): { status: number; message: string } {
  if (e instanceof AppError) return { status: e.status, message: e.message };
  if (e instanceof ZodError) {
    const issue = e.issues[0];
    const field = issue?.path?.join('.');
    return { status: 400, message: field ? `${field}: ${issue.message}` : (issue?.message ?? 'Invalid input') };
  }
  const code = (e as { code?: string })?.code ?? '';
  switch (code) {
    case 'permission-denied':
      return { status: 403, message: 'You don’t have permission to do that.' };
    case 'unauthenticated':
      return { status: 401, message: 'Please log in to continue' };
    case 'unavailable':
    case 'deadline-exceeded':
      return { status: 503, message: 'Can’t reach the database right now. Check your connection and try again.' };
    case 'resource-exhausted':
      return { status: 429, message: 'The site has reached today’s free database limit. Please try again later.' };
    case 'aborted':
      return { status: 409, message: 'Something changed at the same moment. Please try again.' };
    case 'not-found':
      return { status: 404, message: 'Not found' };
  }
  console.error('[backend]', e);
  return { status: 500, message: 'Something went wrong. Please try again.' };
}
