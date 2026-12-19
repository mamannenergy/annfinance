/**
 * End-to-end test of the in-browser backend (local mode) running in Node:
 * accounts, orders, commission, reservations, matching, admin tools, reset,
 * leaderboard, backups and the nightly balance audit.
 *
 *   npm test
 */
import assert from 'node:assert/strict';

// Minimal browser environment for the local stores.
const store = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
    key: (i: number) => [...store.keys()][i] ?? null,
    get length() {
      return store.size;
    },
  },
});
process.env.NEXT_PUBLIC_ADMIN_EMAILS = 'admin@aixchange.test';
process.env.NEXT_PUBLIC_DATA_MODE = 'local';

let fails = 0;
let passes = 0;
function check(cond: unknown, msg: string) {
  if (cond) passes++;
  else fails++;
  console.log(`${cond ? 'PASS' : 'FAIL'} ${msg}`);
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

async function main() {
  const { callApi } = await import('@/lib/backend');
  const { ApiError } = await import('@/lib/client/errors');
  const { getMarket } = await import('@/lib/core/market');
  const { getRepo } = await import('@/lib/core/repo');
  const { quote } = await import('@/lib/market/engine');
  const { auditAccount, adminCashSince, auditSince } = await import('@/lib/core/account-audit');

  const call = async (path: string, method = 'GET', body?: unknown): Promise<{ status: number; data: Any }> => {
    try {
      return { status: 200, data: await callApi<Any>(path, { method, body }) };
    } catch (e) {
      if (e instanceof ApiError) return { status: e.status, data: { error: e.message } };
      throw e;
    }
  };
  const post = (p: string, b: unknown = {}) => call(p, 'POST', b);
  const price = async (sym: string) => {
    const m = await getMarket(true);
    return quote(m.map.get(sym)!, Date.now(), m.adj.get(sym)).mid;
  };

  // ── Registration & sign-in ──────────────────────────────────────────────
  let r = await post('/api/auth/register', { name: 'Ana', email: 'bad', password: 'abc', acceptTerms: true });
  check(r.status === 400, `register invalid email -> 400 (${r.data.error})`);
  r = await post('/api/auth/register', { name: 'Ana', email: 'ana@example.com', password: 'short', acceptTerms: true });
  check(r.status === 400, `weak password -> 400 (${r.data.error})`);
  r = await post('/api/auth/register', { name: 'Ana', email: 'ana@example.com', password: 'password123' });
  check(r.status === 400, `terms required -> 400 (${r.data.error})`);
  r = await post('/api/auth/register', { name: 'Ana Trader', email: 'Ana@Example.com', password: 'password123', acceptTerms: true });
  check(r.status === 200 && r.data.user.email === 'ana@example.com', 'register ok, email normalised');
  check(r.data.user.role === 'user', 'regular user is not admin');
  r = await post('/api/auth/register', { name: 'Ana2', email: 'ana@example.com', password: 'password123', acceptTerms: true });
  check(r.status === 409, 'duplicate email -> 409');
  r = await call('/api/auth/me');
  check(r.data.user?.name === 'Ana Trader', 'me returns the signed-in user');
  let acc = (await call('/api/account')).data;
  check(Math.abs(acc.account.cash - 1000) < 1e-9, `starting cash £1000 (${acc.account.cash})`);

  // ── Market orders & commission ──────────────────────────────────────────
  r = await post('/api/orders', { symbol: 'CHATGPT', side: 'buy', type: 'market', quoteQty: 100 });
  check(r.status === 200 && r.data.filled, 'market buy £100 filled');
  const o = r.data.order;
  const gross = o.qty * o.avgPrice;
  check(Math.abs(o.fee - Math.round(gross * 0.001 * 1e8) / 1e8) < 1e-6, `fee is 0.1% of gross (fee ${o.fee.toFixed(6)})`);
  check(
    Math.abs(r.data.account.cash - (1000 - gross - o.fee)) < 1e-6 && r.data.account.cash >= 900 - 1e-6,
    `cash debited incl. fee -> ${r.data.account.cash.toFixed(6)}`,
  );
  check(Math.abs(r.data.account.holdings.find((h: Any) => h.symbol === 'CHATGPT').qty - o.qty) < 1e-12, 'holding matches the fill');
  r = await post('/api/orders', { symbol: 'CHATGPT', side: 'sell', type: 'market', qty: Math.round((o.qty / 2) * 1e8) / 1e8 });
  check(r.status === 200 && r.data.filled && r.data.account.feesPaid > o.fee, 'market sell half; fees accumulate');
  r = await post('/api/orders', { symbol: 'CHATGPT', side: 'sell', type: 'market', qty: o.qty });
  check(r.status === 400, `oversell rejected (${r.data.error})`);
  r = await post('/api/orders', { symbol: 'GPT63', side: 'buy', type: 'market', quoteQty: 5000 });
  check(r.status === 400, `insufficient funds rejected (${r.data.error})`);
  r = await post('/api/orders', { symbol: 'GPT63', side: 'buy', type: 'market', quoteQty: 0.5 });
  check(r.status === 400, `minimum order rejected (${r.data.error})`);
  r = await post('/api/orders', { symbol: 'NOPE', side: 'buy', type: 'market', quoteQty: 5 });
  check(r.status === 404, 'unknown symbol -> 404');

  // ── Limit orders: reservation, cancel, marketable limit, stop-limit ────
  let p = await price('GPT63');
  r = await post('/api/orders', { symbol: 'GPT63', side: 'buy', type: 'limit', price: Math.round(p * 0.8 * 100) / 100, qty: 0.5 });
  check(r.status === 200 && r.data.order.status === 'open', 'limit buy below market rests');
  const res = r.data.order.reservedCash;
  check(Math.abs(r.data.account.reservedCash - res) < 1e-6 && res > 0, `£${res.toFixed(4)} reserved incl. fee`);
  const oid = r.data.order.id;
  const cashBefore = r.data.account.cash;
  r = await call(`/api/orders/${oid}`, 'DELETE');
  check(r.status === 200 && r.data.order.status === 'cancelled', 'cancel ok');
  acc = (await call('/api/account')).data;
  check(Math.abs(acc.account.cash - (cashBefore + res)) < 1e-6 && acc.account.reservedCash < 1e-9, 'reservation released on cancel');
  r = await call(`/api/orders/${oid}`, 'DELETE');
  check(r.status === 409, 'double cancel -> 409');
  r = await post('/api/orders', { symbol: 'GPT63', side: 'buy', type: 'limit', price: Math.round(p * 1.05 * 100) / 100, qty: 0.1 });
  check(r.data.filled && r.data.order.avgPrice <= Math.round(p * 1.05 * 100) / 100 + 1e-9, 'marketable limit fills at or better than the limit');
  r = await post('/api/orders', { symbol: 'GPT63', side: 'buy', type: 'stop_limit', price: p * 0.9, stopPrice: p * 0.9, qty: 0.1 });
  check(r.status === 400, `buy stop below price rejected (${r.data.error})`);
  r = await post('/api/orders', {
    symbol: 'GPT63',
    side: 'buy',
    type: 'stop_limit',
    price: Math.round(p * 1.3 * 100) / 100,
    stopPrice: Math.round(p * 1.25 * 100) / 100,
    qty: 0.1,
  });
  check(r.status === 200 && r.data.order.status === 'open', 'stop-limit buy rests');

  // ── Watchlist & alerts ─────────────────────────────────────────────────
  r = await post('/api/account/watchlist', { symbol: 'DSV41', on: true });
  check(r.data.watchlist.includes('DSV41'), 'watchlist add');
  r = await post('/api/account/alerts', { action: 'add', symbol: 'GPT63', condition: 'above', price: p * 1.1 });
  check(r.data.alerts.length === 1, 'alert add');
  r = await call('/api/admin/overview');
  check(r.status === 403, 'non-admin -> 403 on admin route');

  // ── Admin ──────────────────────────────────────────────────────────────
  await post('/api/auth/logout');
  r = await call('/api/account');
  check(r.status === 401, 'signed out -> 401');
  r = await post('/api/auth/register', { name: 'Admin', email: 'admin@aixchange.test', password: 'adminpass123', acceptTerms: true });
  check(r.data.user.role === 'admin', 'admin e-mail gets admin role');
  const ov = (await call('/api/admin/overview')).data;
  check(ov.users === 2 && ov.platform.feesCollected > 0, `admin overview: users=${ov.users}, commission £${ov.platform.feesCollected?.toFixed(6)}`);
  await post('/api/auth/logout');
  await post('/api/auth/login', { email: 'ana@example.com', password: 'password123' });
  p = await price('CLAUDECODE');
  const lim = Math.round(p * 0.97 * 100) / 100;
  r = await post('/api/orders', { symbol: 'CLAUDECODE', side: 'buy', type: 'limit', price: lim, qty: 0.2 });
  const lo = r.data.order;
  check(lo.status === 'open', 'limit buy 3% below rests');
  await post('/api/auth/logout');
  await post('/api/auth/login', { email: 'admin@aixchange.test', password: 'adminpass123' });
  r = await post('/api/admin/adjustments', {
    kind: 'shift',
    symbol: 'CLAUDECODE',
    targetPrice: Math.round(p * 0.9 * 100) / 100,
    note: 'internal',
    publicNote: 'Price correction test',
  });
  check(
    r.status === 200 && Math.abs(r.data.priceAfter / (p * 0.9) - 1) < 0.02,
    `admin shift applied (${r.data.priceBefore?.toFixed(2)} -> ${r.data.priceAfter?.toFixed(2)})`,
  );
  const st = (await call('/api/market/state')).data.state;
  check(
    st.adjustments.some((x: Any) => x.symbol === 'CLAUDECODE') && st.adjustments.every((x: Any) => !x.note),
    'internal note kept out of the public market document',
  );
  await post('/api/auth/logout');
  await post('/api/auth/login', { email: 'ana@example.com', password: 'password123' });
  await sleep(11_000);
  acc = (await call('/api/account')).data;
  check(acc.fills >= 1, `resting limit order filled by matching (fills=${acc.fills})`);
  const filled = (await call('/api/account/orders')).data.orders.find((x: Any) => x.id === lo.id);
  check(filled.status === 'filled' && Math.abs(filled.avgPrice - lim) < 1e-9, `filled at the limit price ${filled.avgPrice}`);
  const trades = (await call('/api/account/trades')).data.trades;
  check(
    trades.some((t: Any) => t.orderId === lo.id && t.liquidity === 'maker'),
    'maker trade recorded',
  );

  await post('/api/auth/logout');
  await post('/api/auth/login', { email: 'admin@aixchange.test', password: 'adminpass123' });
  r = await post('/api/admin/adjustments', { kind: 'glide', symbol: 'GPT63', targetPrice: 999, durationMinutes: 60 });
  check(r.status === 200, 'glide created');
  const gid = r.data.adjustment.id;
  const now = Date.now();
  r = await post('/api/admin/adjustments', { kind: 'correction', symbol: 'GPT63', from: now - 3_600_000, to: now - 1_800_000, percent: -5 });
  check(r.status === 200, 'historical correction created');
  r = await post('/api/admin/adjustments', { kind: 'volatility', symbol: 'GPT63', multiplier: 2.5, durationMinutes: 120 });
  check(r.status === 200, 'volatility change created');
  r = await post('/api/admin/adjustments', { kind: 'shift', symbol: 'GPT63', targetPrice: 1e9 });
  check(r.status === 400, `oversized shift rejected (${r.data.error})`);
  r = await call(`/api/admin/adjustments/${gid}`, 'DELETE');
  check(r.status === 200, 'adjustment removed');
  r = await call('/api/admin/assets', 'PATCH', { symbol: 'GPT63', patch: { halted: true } });
  check(r.status === 200, 'halt GPT63');
  r = await post('/api/orders', { symbol: 'GPT63', side: 'buy', type: 'market', quoteQty: 5 });
  check(r.status === 409, `halted market rejects orders (${r.data.error})`);
  await call('/api/admin/assets', 'PATCH', { symbol: 'GPT63', patch: { halted: false } });
  const listing = {
    symbol: 'TESTAI',
    name: 'Test AI',
    org: 'Test Lab',
    released: '2026-12-01',
    category: 'llm',
    kind: 'model',
    desc: 'Test listing',
    hype: 40,
  };
  r = await post('/api/admin/assets', listing);
  check(r.status === 200, 'new listing created');
  r = await post('/api/admin/assets', listing);
  check(r.status === 409, 'duplicate listing -> 409');
  check((await price('TESTAI')) > 0, 'new listing has a price');
  r = await call('/api/admin/settings', 'PATCH', { feeRate: 0.002, announcement: { text: 'Maintenance tonight', level: 'info', active: true } });
  check(r.data.settings.feeRate === 0.002, 'fee rate updated to 0.2%');
  r = await post('/api/orders', { symbol: 'DSV41', side: 'buy', type: 'market', quoteQty: 50 });
  check(Math.abs(r.data.order.fee - Math.round(r.data.order.qty * r.data.order.avgPrice * 0.002 * 1e8) / 1e8) < 1e-6, 'new fee rate applied');
  await call('/api/admin/settings', 'PATCH', { feeRate: 0.001 });

  const users = (await call('/api/admin/users')).data.users;
  const anaId = users.find((x: Any) => x.email === 'ana@example.com').id;
  r = await call(`/api/admin/users/${anaId}`, 'PATCH', { action: 'credit', amount: 250 });
  check(r.status === 200, 'credit user £250');
  r = await call(`/api/admin/users/${anaId}`, 'PATCH', { action: 'makeAdmin' });
  check(r.status === 400, 'admin rights are not granted from the console');
  r = await call(`/api/admin/users/${anaId}`, 'PATCH', { action: 'suspend' });
  check(r.status === 200, 'suspend user');
  const meId = (await call('/api/auth/me')).data.user.id;
  r = await call(`/api/admin/users/${meId}`, 'PATCH', { action: 'suspend' });
  check(r.status === 400, 'admin cannot suspend self');
  const ao = (await call('/api/admin/orders')).data;
  check(Array.isArray(ao.openOrders) && ao.trades.length > 0, `admin orders: open=${ao.openOrders.length}, trades=${ao.trades.length}`);
  const au = (await call('/api/admin/audit')).data.entries;
  check(
    au.some((e: Any) => e.action === 'market.shift' && e.details?.note === 'internal'),
    'audit log keeps the internal note',
  );
  const backup = (await call('/api/admin/backups/export')).data;
  check(backup.users.length === 2 && backup.trades.length >= 4, `backup export: ${backup.users.length} users, ${backup.trades.length} trades`);

  await post('/api/auth/logout');
  r = await post('/api/auth/login', { email: 'ana@example.com', password: 'password123' });
  check(r.status === 403, `suspended user cannot sign in (${r.data.error})`);
  await post('/api/auth/login', { email: 'admin@aixchange.test', password: 'adminpass123' });
  await call(`/api/admin/users/${anaId}`, 'PATCH', { action: 'activate' });
  await post('/api/auth/logout');
  r = await post('/api/auth/login', { email: 'ana@example.com', password: 'password123' });
  check(r.status === 200, 'login after reactivation');
  r = await post('/api/auth/login', { email: 'ana@example.com', password: 'wrongpass1' });
  check(r.status === 401, 'wrong password -> 401');
  await post('/api/auth/login', { email: 'ana@example.com', password: 'password123' });

  // ── Nightly audit: honest account passes, tampered one fails ──────────
  const repo = getRepo();
  const m = await getMarket(true);
  const log = await repo.listAudit(5000);
  let ana = (await repo.getUser(anaId))!;
  const anaTrades = await repo.listUserTrades(anaId, 10_000);
  const anaOpen = await repo.listUserOpenOrders(anaId);
  const credit = adminCashSince(log, anaId, auditSince(ana));
  check(credit === 250, 'audit sees the £250 admin credit');
  const honest = auditAccount(ana, anaTrades, anaOpen, credit, m);
  check(honest.ok, `honest account passes the balance audit (${honest.reason ?? `${honest.trades} trades`})`);
  const tampered = auditAccount({ ...ana, cash: ana.cash + 500 }, anaTrades, anaOpen, credit, m);
  check(!tampered.ok, `edited balance is caught (${tampered.reason})`);
  const fake = auditAccount(
    ana,
    [...anaTrades, { ...anaTrades[0], id: 't_fake', price: anaTrades[0].price * 0.5, gross: anaTrades[0].gross * 0.5 }],
    anaOpen,
    credit,
    m,
  );
  check(!fake.ok, `fake cheap fill is caught (${fake.reason})`);

  // ── Exhaustion & reset ──────────────────────────────────────────────────
  acc = (await call('/api/account')).data;
  for (const oo of acc.openOrders) await call(`/api/orders/${oo.id}`, 'DELETE');
  acc = (await call('/api/account')).data;
  r = await post('/api/orders', { symbol: 'CHATGPT', side: 'buy', type: 'market', quoteQty: acc.account.cash });
  check(r.status === 200 && r.data.account.cash < 1, `spend all cash (left £${r.data.account?.cash?.toFixed(6)})`);
  r = await post('/api/account/reset');
  check(r.data.account.cash === 1000 && r.data.account.holdings.length === 0 && r.data.account.reservedCash === 0, 'reset restores £1000');
  ana = (await repo.getUser(anaId))!;
  const afterReset = auditAccount(ana, await repo.listUserTrades(anaId, 10_000), [], adminCashSince(log, anaId, auditSince(ana)), m);
  check(afterReset.ok, `audit after reset passes (${afterReset.reason ?? 'ok'})`);

  const { tickerStats } = await import('@/lib/market/engine');
  const sample = m.map.get('CHATGPT')!;
  const prices = new Map<number, number>();
  for (const t of [now, now + 10000, now + 1000000, now + 86400000]) {
    assert.deepEqual(tickerStats(sample, t, undefined, prices), tickerStats(sample, t));
    assert.ok(prices.size <= 96);
  }
  check(true, 'cached and uncached model statistics agree across time windows');
  const { budgetUnits, r8 } = await import('@/lib/core/preview');
  for (const cash of [0, 0.0001, 0.5, 25, 50, 75, 100, 120, 999.99999999])
    for (const price of [0.00001, 0.31, 10, 578.007])
      for (const rate of [0, 0.001, 0.0025]) {
        const qty = budgetUnits(cash, price, rate);
        const gross = r8(qty * price);
        assert.ok(r8(gross + r8(gross * rate)) <= cash && r8(qty * price * (1 + rate)) <= cash);
      }
  check(true, 'fee-inclusive fill and reserve caps across 108 cases');
  const high = await post('/api/orders', { symbol: 'CHATGPT', side: 'buy', type: 'market', quoteQty: 1200 });
  check(high.status === 400, 'refuse over-budget requests');
  const stale = await post('/api/orders', { symbol: 'CHATGPT', side: 'buy', type: 'market', quoteQty: 25, reviewedFee: 1 });
  check(stale.status === 409, 'review required after fee change');
  // ── Leaderboard & news ──────────────────────────────────────────────────
  check((await call('/api/leaderboard')).data.rows.length === 0, 'private by default');
  await post('/api/account/ranking', { alias: 'Demo_Trader' });
  const lb = (await call('/api/leaderboard')).data;
  check(lb.rows.length >= 1 && lb.updatedAt > 0, `leaderboard rows=${lb.rows.length}`);
  check(lb.rows[0]?.name === 'Demo_Trader' && !('joined' in lb.rows[0]), 'alias only, no join timestamp');
  await post('/api/account/ranking', { alias: '' });
  check((await call('/api/leaderboard')).data.rows.length === 0, 'ranking removal');
  const news = await call('/api/news?limit=5');
  check(news.status === 200 && Array.isArray(news.data.items), 'news endpoint answers without the news file');
  await post('/api/auth/logout');
  check((await call('/api/auth/me')).data.user === null, 'logout clears the session');
  r = await call('/api/nope');
  check(r.status === 404, 'unknown endpoint -> 404');

  console.log(`\n${passes} passed, ${fails} failed`);
  assert.equal(fails, 0);
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
