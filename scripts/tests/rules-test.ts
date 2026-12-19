/**
 * Security-rules tests for Cloud Firestore.
 *
 * They run the site's own data code (FirebaseRepo and the trading engine) against
 * the Firestore emulator with firestore.rules loaded, as a visitor, two traders,
 * an admin and someone using the admin's e-mail without verifying it, and they
 * try the writes a cheat would make. Every honest action must be allowed and
 * every cheat refused.
 *
 *   npm run test:rules
 *
 * (Starts the emulator through the Firebase CLI; needs Java 21 or newer.)
 */
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { collection, connectFirestoreEmulator, deleteDoc, doc, getDoc, getDocs, setDoc, setLogLevel, updateDoc, type Firestore } from 'firebase/firestore';
import site from '@/config/site.json';
import { FirebaseRepo } from '@/lib/backend/firebase-repo';
import { newUserDoc } from '@/lib/backend/session';
import { getMarket, updateMarket } from '@/lib/core/market';
import { setRepo } from '@/lib/core/repo';
import { adjustCash, cancelOrder, matchUserOrders, placeOrder, resetAccount } from '@/lib/core/trading';
import type { OrderDoc, UserDoc } from '@/lib/core/types';
import { quote } from '@/lib/market/engine';

const PROJECT = process.env.GCLOUD_PROJECT || 'demo-annfinance';
const EMULATOR = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';
const HOST = EMULATOR.slice(0, EMULATOR.lastIndexOf(':')).replace(/^\[|\]$/g, '');
const PORT = Number(EMULATOR.slice(EMULATOR.lastIndexOf(':') + 1));
const SYM = 'CHATGPT';
const ADMIN_EMAIL = site.adminEmails[0];

let passed = 0;
let failed = 0;

function errText(e: unknown): string {
  const code = (e as { code?: string })?.code;
  const msg = e instanceof Error ? e.message : String(e);
  return code ? `${code}: ${msg.split('\n')[0]}` : msg.split('\n')[0];
}

async function allowed(label: string, fn: () => Promise<unknown>): Promise<void> {
  try {
    await fn();
    passed++;
    console.log('PASS', label);
  } catch (e) {
    failed++;
    console.log('FAIL', label, '→', errText(e));
  }
}

async function denied(label: string, fn: () => Promise<unknown>): Promise<void> {
  try {
    await fn();
    failed++;
    console.log('FAIL', label, '→ it was allowed');
  } catch (e) {
    if ((e as { code?: string })?.code === 'permission-denied') {
      passed++;
      console.log('PASS', label);
    } else {
      failed++;
      console.log('FAIL', label, '→ refused for another reason:', errText(e));
    }
  }
}

function check(cond: boolean, what: string): void {
  if (!cond) throw new Error(what);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const apps: FirebaseApp[] = [];

/** A browser session: its own Firebase app, signed in with the given token (or not at all). */
function session(name: string, token?: { uid: string; email: string; verified: boolean }): { repo: FirebaseRepo; db: Firestore } {
  const app = initializeApp({ projectId: PROJECT, apiKey: 'test-api-key', appId: `test-${name}` }, name);
  apps.push(app);
  const repo = new FirebaseRepo(app);
  connectFirestoreEmulator(
    repo.db,
    HOST,
    PORT,
    token ? { mockUserToken: { sub: token.uid, email: token.email, email_verified: token.verified } } : undefined,
  );
  return { repo, db: repo.db };
}

async function clearDatabase(): Promise<void> {
  const res = await fetch(`http://${EMULATOR}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' });
  if (!res.ok) throw new Error(`Could not clear the emulator (${res.status})`);
}

async function main(): Promise<void> {
  setLogLevel('silent');
  await clearDatabase();

  const visitor = session('visitor');
  const admin = session('admin', { uid: 'admin-uid', email: ADMIN_EMAIL, verified: true });
  const pretender = session('pretender', { uid: 'pretender-uid', email: ADMIN_EMAIL, verified: false });
  const alice = session('alice', { uid: 'alice', email: 'alice@example.com', verified: false });
  const bob = session('bob', { uid: 'bob', email: 'bob@example.com', verified: true });

  // ── Visitors ─────────────────────────────────────────────────────────
  await allowed('visitor reads the market (prices are public)', () => getDoc(doc(visitor.db, 'market', 'state')));
  await allowed('visitor reads the leaderboard', () => getDoc(doc(visitor.db, 'leaderboard', 'current')));
  await denied('visitor cannot change the market', () => setDoc(doc(visitor.db, 'market', 'state'), { settings: { feeRate: 0 } }));
  await denied('visitor cannot list accounts', () => getDocs(collection(visitor.db, 'users')));

  // ── Sign-up ──────────────────────────────────────────────────────────
  const aliceDoc = newUserDoc({ uid: 'alice', email: 'alice@example.com', emailVerified: false }, 'Alice', 1000);
  const bobDoc = newUserDoc({ uid: 'bob', email: 'bob@example.com', emailVerified: true }, 'Bob', 1000);
  await denied('visitor cannot create an account', () => setDoc(doc(visitor.db, 'users', 'alice'), aliceDoc));
  await allowed('trader opens their own £1,000 demo account', async () => check((await alice.repo.createUser(aliceDoc)) === 'ok', 'not created'));
  await denied('cannot open an account with extra money', () => setDoc(doc(bob.db, 'users', 'bob'), { ...bobDoc, cash: 5000, startingBalance: 5000 }));
  await denied('cannot open an account as an admin', () => setDoc(doc(bob.db, 'users', 'bob'), { ...bobDoc, role: 'admin' }));
  await denied("cannot open an account under someone else's e-mail", () => setDoc(doc(bob.db, 'users', 'bob'), { ...bobDoc, email: 'alice@example.com' }));
  await denied('cannot create an account for another person', () => setDoc(doc(bob.db, 'users', 'carol'), { ...bobDoc, id: 'carol' }));
  await allowed('second trader signs up', async () => check((await bob.repo.createUser(bobDoc)) === 'ok', 'not created'));

  // ── Privacy ──────────────────────────────────────────────────────────
  await denied("trader cannot read another trader's account", () => getDoc(doc(bob.db, 'users', 'alice')));
  await denied("trader cannot read another trader's orders", () => getDocs(collection(bob.db, 'users', 'alice', 'orders')));
  await denied('trader cannot list accounts', () => getDocs(collection(bob.db, 'users')));
  await denied('trader cannot read the exchange-wide open orders', () => getDocs(collection(bob.db, 'openOrders')));
  await denied('trader cannot read the exchange-wide trades', () => getDocs(collection(bob.db, 'trades')));
  await denied('trader cannot read the audit log', () => getDocs(collection(bob.db, 'audit')));

  // ── Honest trading (the site's own code) ─────────────────────────────
  setRepo(alice.repo);
  await getMarket(true);
  await allowed('market buy fills at once with commission', async () => {
    const r = await placeOrder('alice', { symbol: SYM, side: 'buy', type: 'market', quoteQty: 100 });
    check(r.filled, 'not filled');
    const u = (await alice.repo.getUser('alice'))!;
    check(u.cash < 1000 && u.feesPaid > 0 && u.tradeCount === 1, `unexpected account: cash ${u.cash}, fees ${u.feesPaid}`);
  });
  await allowed('market sell of part of the holding', async () => {
    const u = (await alice.repo.getUser('alice'))!;
    const qty = Math.floor((u.holdings[SYM]?.qty ?? 0) * 0.4 * 1e6) / 1e6;
    check((await placeOrder('alice', { symbol: SYM, side: 'sell', type: 'market', qty })).filled, 'not filled');
  });

  const m = await getMarket(true);
  const q = quote(m.map.get(SYM)!, Date.now(), m.adj.get(SYM));
  let restingBuy = '';
  await allowed('resting limit buy reserves cash and is copied to openOrders', async () => {
    const r = await placeOrder('alice', { symbol: SYM, side: 'buy', type: 'limit', price: q.bid * 0.9, quoteQty: 50 });
    check(!r.filled && r.order.status === 'open', 'should rest');
    restingBuy = r.order.id;
  });
  await allowed('cancelling it returns the reserved cash', () => cancelOrder('alice', restingBuy));
  await allowed('resting limit sell', async () => {
    const u = (await alice.repo.getUser('alice'))!;
    const qty = Math.floor((u.holdings[SYM]?.qty ?? 0) * 0.5 * 1e6) / 1e6;
    check(!(await placeOrder('alice', { symbol: SYM, side: 'sell', type: 'limit', price: q.ask * 1.5, qty })).filled, 'should rest');
  });
  let stopId = '';
  await allowed('stop-limit buy', async () => {
    const r = await placeOrder('alice', { symbol: SYM, side: 'buy', type: 'stop_limit', stopPrice: q.mid * 1.1, price: q.mid * 1.12, quoteQty: 30 });
    stopId = r.order.id;
  });
  await allowed('order progress update (trigger)', () =>
    alice.repo.transact('alice', async (tx) => {
      const o = await tx.getOrder(stopId);
      check(!!o, 'stop order missing');
      o!.triggered = true;
      o!.lastCheckedAt = Date.now();
      tx.putOrder(o!);
    }),
  );

  // A resting buy fills when the price falls through it (order, copy, both trade records, account).
  let fillId = '';
  await allowed('another resting buy', async () => {
    const r = await placeOrder('alice', { symbol: SYM, side: 'buy', type: 'limit', price: q.bid * 0.95, quoteQty: 40 });
    fillId = r.order.id;
  });
  setRepo(admin.repo);
  await allowed('admin marks the price down 50%', () =>
    updateMarket((s) => {
      s.adjustments.push({ id: 'adj_test_drop', symbol: SYM, kind: 'shift', start: Date.now() - 5_000, factor: 0.5, by: 'admin', createdAt: Date.now() });
    }),
  );
  setRepo(alice.repo);
  await getMarket(true);
  await sleep(1100);
  await allowed('resting orders fill when the price crosses', async () => {
    const n = await matchUserOrders('alice', { minIntervalMs: 0 });
    check(n >= 1, `expected a fill, got ${n}`);
    const o = (await alice.repo.listUserOrders('alice', 50)).find((x) => x.id === fillId);
    check(o?.status === 'filled', `order is ${o?.status}`);
  });
  await allowed('opt in with alias', () => alice.repo.patchUser('alice', { rankingAlias: 'Test_user' }));
  await denied('invalid public alias', () => updateDoc(doc(alice.db, 'users', 'alice'), { rankingAlias: 'bad@example.com' }));
  await allowed('opt out', () => alice.repo.patchUser('alice', { rankingAlias: '' }));
  await allowed('edit the watchlist', () => alice.repo.patchUser('alice', { watchlist: ['CHATGPT', 'GPT63'] }));
  await allowed('reset the demo account (cancels orders, restores £1,000)', async () => {
    await resetAccount('alice', 1000);
    const u = (await alice.repo.getUser('alice'))!;
    check(u.cash === 1000 && u.openOrderCount === 0 && Object.keys(u.holdings).length === 0, 'not reset');
  });

  // ── Cheating ─────────────────────────────────────────────────────────
  const me = doc(alice.db, 'users', 'alice');
  const u: UserDoc = (await alice.repo.getUser('alice'))!;
  await denied('cannot add money without a trade', () => updateDoc(me, { cash: u.cash + 1_000_000 }));
  await denied('cannot record volume without paying commission', () => updateDoc(me, { volume: u.volume + 10_000, tradeCount: u.tradeCount + 1 }));
  await denied('cannot become an admin', () => updateDoc(me, { role: 'admin' }));
  await denied('cannot change their e-mail', () => updateDoc(me, { email: 'someone@example.com' }));
  await denied('cannot lower their trade count', () => updateDoc(me, { tradeCount: 0 }));
  await denied('cannot reset to more than the starting balance', () =>
    updateDoc(me, { resets: u.resets + 1, cash: 5000, startingBalance: 5000, reservedCash: 0, holdings: {}, openOrderCount: 0 }),
  );
  await denied('cannot use a giant display name', () => updateDoc(me, { name: 'x'.repeat(500) }));
  await denied('cannot delete their account', () => deleteDoc(me));
  await denied('cannot change the market', () => setDoc(doc(alice.db, 'market', 'state'), { settings: { feeRate: 0 } }, { merge: true }));
  await denied('cannot write the leaderboard', () => setDoc(doc(alice.db, 'leaderboard', 'current'), { rows: [] }));
  await denied('cannot write the audit log', () => setDoc(doc(alice.db, 'audit', 'a_fake'), { id: 'a_fake' }));
  const fakeTrade = {
    id: 't_fake',
    orderId: 'o_fake',
    userId: 'alice',
    symbol: SYM,
    side: 'buy',
    qty: 1,
    price: 10,
    gross: 10,
    fee: 0.01,
    ts: Date.now(),
    liquidity: 'taker',
  };
  await denied('cannot record a trade without commission', () => setDoc(doc(alice.db, 'users', 'alice', 'trades', 't_fake'), { ...fakeTrade, fee: 0 }));
  await denied('cannot record a trade whose total does not add up', () =>
    setDoc(doc(alice.db, 'users', 'alice', 'trades', 't_fake'), { ...fakeTrade, gross: 1 }),
  );
  await denied('cannot record a trade for someone else', () => setDoc(doc(alice.db, 'trades', 't_fake'), { ...fakeTrade, userId: 'bob' }));
  const fakeOrder = { id: 'o_fake', userId: 'bob', symbol: SYM, side: 'buy', type: 'market', qty: 1, status: 'open', createdAt: Date.now() };
  await denied('cannot place an order for someone else', () => setDoc(doc(alice.db, 'users', 'bob', 'orders', 'o_fake'), fakeOrder));
  await denied('cannot add to the exchange copy for someone else', () => setDoc(doc(alice.db, 'openOrders', 'o_fake'), fakeOrder));
  const filled = (await alice.repo.listUserOrders('alice', 50)).find((o: OrderDoc) => o.status === 'filled');
  await denied('cannot reopen a filled order', async () => {
    check(!!filled, 'no filled order to test');
    await updateDoc(doc(alice.db, 'users', 'alice', 'orders', filled!.id), { status: 'open' });
  });

  // ── Admin ────────────────────────────────────────────────────────────
  await denied('the admin e-mail without verification has no admin rights', () =>
    setDoc(doc(pretender.db, 'market', 'state'), { settings: { feeRate: 0 } }, { merge: true }),
  );
  await denied('…and cannot read accounts', () => getDocs(collection(pretender.db, 'users')));
  setRepo(admin.repo);
  await allowed('admin changes the commission to 0.2%', () =>
    updateMarket((s) => {
      s.settings.feeRate = 0.002;
    }),
  );
  await allowed('admin lists accounts', async () => check((await admin.repo.listUsers(100)).length === 2, 'expected 2 accounts'));
  await allowed('admin sees all open orders', () => admin.repo.listAllOpenOrders(100));
  await allowed('admin reads recent trades', async () => check((await admin.repo.listRecentTrades(50)).length > 0, 'no trades'));
  await allowed('admin credits £250 of demo funds', () => adjustCash('alice', 250));
  await allowed('admin writes and reads the audit log', async () => {
    await admin.repo.addAudit({ id: 'a_test', ts: Date.now(), actorId: 'admin-uid', actorEmail: ADMIN_EMAIL, action: 'test' });
    check((await admin.repo.listAudit(10)).length > 0, 'audit empty');
  });
  await allowed('admin flags an account', () => admin.repo.patchUser('alice', { flagged: true, flaggedReason: 'test' }));
  await denied('a flagged trader cannot clear the flag', () => updateDoc(me, { flagged: false }));

  // The new commission applies to everyone straight away.
  setRepo(bob.repo);
  await getMarket(true);
  await allowed('trade at the new 0.2% commission', async () =>
    check((await placeOrder('bob', { symbol: SYM, side: 'buy', type: 'market', quoteQty: 20 })).filled, 'not filled'),
  );
  await denied('a trade charging the old 0.1% is refused', () =>
    setDoc(doc(bob.db, 'users', 'bob', 'trades', 't_old'), { ...fakeTrade, id: 't_old', userId: 'bob', fee: 0.01 }),
  );

  // Suspension.
  setRepo(admin.repo);
  await allowed('admin suspends an account', () => admin.repo.patchUser('bob', { status: 'suspended' }));
  await denied('a suspended trader cannot change their account', () => updateDoc(doc(bob.db, 'users', 'bob'), { watchlist: [] }));
  await denied('a suspended trader cannot reactivate themselves', () => updateDoc(doc(bob.db, 'users', 'bob'), { status: 'active' }));
  await denied('a suspended trader cannot place orders', () =>
    setDoc(doc(bob.db, 'users', 'bob', 'orders', 'o_s'), { ...fakeOrder, id: 'o_s', userId: 'bob' }),
  );

  console.log(`\n${passed} passed, ${failed} failed`);
}

main()
  .catch((e) => {
    failed++;
    console.error('Test run crashed:', e);
  })
  .finally(async () => {
    await Promise.allSettled(apps.map((a) => deleteApp(a)));
    process.exit(failed ? 1 : 0);
  });
