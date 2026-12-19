import type { FirebaseApp } from 'firebase/app';
import {
  collection,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  initializeFirestore,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  setDoc,
  where,
  type DocumentData,
  type Firestore,
} from 'firebase/firestore';
import { AppError } from '@/lib/core/errors';
import type { Leaderboard } from '@/lib/core/leaderboard';
import type { AccountTx, BackupData, Repo } from '@/lib/core/repo';
import type { AuditEntry, OrderDoc, PlatformStats, TradeDoc, UserDoc } from '@/lib/core/types';
import { emptyMarketState, type MarketState } from '@/lib/market/types';

function normaliseMarket(data: DocumentData | undefined): MarketState {
  const base = emptyMarketState();
  const cur = (data ?? {}) as Partial<MarketState>;
  return {
    ...base,
    ...cur,
    settings: { ...base.settings, ...(cur.settings ?? {}) },
    overrides: cur.overrides ?? {},
    listings: cur.listings ?? {},
    adjustments: cur.adjustments ?? [],
  };
}

/**
 * The website's data store: Cloud Firestore through the Firebase web SDK.
 * Every read and write is checked by firestore.rules (owners see only their own
 * account; only admins change the market or other accounts).
 */
export class FirebaseRepo implements Repo {
  readonly kind = 'firebase' as const;
  readonly db: Firestore;

  constructor(app: FirebaseApp) {
    this.db = initializeFirestore(app, { ignoreUndefinedProperties: true });
  }

  async createUser(user: UserDoc): Promise<'ok' | 'email_taken'> {
    const ref = doc(this.db, 'users', user.id);
    return runTransaction(this.db, async (t) => {
      const snap = await t.get(ref);
      if (snap.exists()) return 'email_taken' as const;
      t.set(ref, user);
      return 'ok' as const;
    });
  }

  async getUser(id: string): Promise<UserDoc | null> {
    const snap = await getDoc(doc(this.db, 'users', id));
    return snap.exists() ? (snap.data() as UserDoc) : null;
  }

  async getUserByEmail(email: string): Promise<UserDoc | null> {
    const snap = await getDocs(query(collection(this.db, 'users'), where('email', '==', email), limit(1)));
    return snap.empty ? null : (snap.docs[0].data() as UserDoc);
  }

  async patchUser(id: string, patch: Partial<UserDoc>): Promise<void> {
    await setDoc(doc(this.db, 'users', id), { ...patch, updatedAt: Date.now() }, { merge: true });
  }

  async listUsers(n: number): Promise<UserDoc[]> {
    const snap = await getDocs(query(collection(this.db, 'users'), orderBy('createdAt', 'desc'), limit(n)));
    return snap.docs.map((d) => d.data() as UserDoc);
  }

  async countUsers(): Promise<number> {
    const agg = await getCountFromServer(collection(this.db, 'users'));
    return agg.data().count;
  }

  async listUserOrders(userId: string, n: number): Promise<OrderDoc[]> {
    const snap = await getDocs(query(collection(this.db, 'users', userId, 'orders'), orderBy('createdAt', 'desc'), limit(n)));
    return snap.docs.map((d) => d.data() as OrderDoc);
  }

  async listUserOpenOrders(userId: string): Promise<OrderDoc[]> {
    const snap = await getDocs(query(collection(this.db, 'users', userId, 'orders'), where('status', '==', 'open')));
    return snap.docs.map((d) => d.data() as OrderDoc);
  }

  async listAllOpenOrders(n: number): Promise<OrderDoc[]> {
    const snap = await getDocs(query(collection(this.db, 'openOrders'), limit(n)));
    return snap.docs.map((d) => d.data() as OrderDoc);
  }

  async listUserTrades(userId: string, n: number): Promise<TradeDoc[]> {
    const snap = await getDocs(query(collection(this.db, 'users', userId, 'trades'), orderBy('ts', 'desc'), limit(n)));
    return snap.docs.map((d) => d.data() as TradeDoc);
  }

  async listRecentTrades(n: number): Promise<TradeDoc[]> {
    const snap = await getDocs(query(collection(this.db, 'trades'), orderBy('ts', 'desc'), limit(n)));
    return snap.docs.map((d) => d.data() as TradeDoc);
  }

  async transact<T>(userId: string, fn: (tx: AccountTx) => Promise<T>): Promise<T> {
    const userRef = doc(this.db, 'users', userId);
    return runTransaction(this.db, async (t) => {
      const snap = await t.get(userRef);
      if (!snap.exists()) throw new AppError(404, 'User not found');
      const orders = new Map<string, OrderDoc>();
      const trades: TradeDoc[] = [];
      // Orders whose stored copy is open: their entry in openOrders exists and may be removed.
      const wasOpen = new Set<string>();
      const tx: AccountTx = {
        user: snap.data() as UserDoc,
        getOrder: async (id) => {
          const s = await t.get(doc(this.db, 'users', userId, 'orders', id));
          if (!s.exists()) return null;
          const o = s.data() as OrderDoc;
          if (o.status === 'open') wasOpen.add(id);
          return o;
        },
        putOrder: (o) => {
          orders.set(o.id, structuredClone(o));
        },
        addTrade: (tr) => {
          trades.push(structuredClone(tr));
        },
        // Platform totals are computed by the admin console and the nightly job instead.
        addRevenue: () => undefined,
      };
      // All reads happen inside fn; writes are applied afterwards, as Firestore requires.
      const result = await fn(tx);
      tx.user.updatedAt = Date.now();
      t.set(userRef, tx.user);
      for (const o of orders.values()) {
        t.set(doc(this.db, 'users', userId, 'orders', o.id), o);
        const mirror = doc(this.db, 'openOrders', o.id);
        if (o.status === 'open') t.set(mirror, o);
        else if (wasOpen.has(o.id)) t.delete(mirror);
      }
      for (const tr of trades) {
        t.set(doc(this.db, 'users', userId, 'trades', tr.id), tr);
        t.set(doc(this.db, 'trades', tr.id), tr);
      }
      return result;
    });
  }

  async getMarketState(): Promise<MarketState> {
    const snap = await getDoc(doc(this.db, 'market', 'state'));
    if (snap.metadata.fromCache) throw new Error('Market state is offline');
    return normaliseMarket(snap.exists() ? snap.data() : undefined);
  }

  async updateMarketState(fn: (s: MarketState) => void): Promise<MarketState> {
    const ref = doc(this.db, 'market', 'state');
    return runTransaction(this.db, async (t) => {
      const snap = await t.get(ref);
      const cur = snap.exists() ? (snap.data() as Partial<MarketState>) : {};
      const next = normaliseMarket(cur);
      fn(next);
      next.version = (cur.version ?? 0) + 1;
      next.updatedAt = Date.now();
      t.set(ref, next);
      return next;
    });
  }

  /** Live updates to prices, settings and listings (one read per change). */
  watchMarket(cb: (s: MarketState) => void, onError?: (e: Error) => void): () => void {
    return onSnapshot(
      doc(this.db, 'market', 'state'),
      { includeMetadataChanges: true },
      (snap) => {
        if (snap.metadata.fromCache) onError?.(new Error('Waiting for current data'));
        else cb(normaliseMarket(snap.exists() ? snap.data() : undefined));
      },
      (e) => onError?.(e),
    );
  }

  /** Written nightly by the GitHub Actions job (users can't read each other's accounts). */
  async getLeaderboard(): Promise<Leaderboard | null> {
    const snap = await getDoc(doc(this.db, 'leaderboard', 'current'));
    return snap.exists() ? (snap.data() as Leaderboard) : null;
  }

  async addAudit(entry: AuditEntry): Promise<void> {
    await setDoc(doc(this.db, 'audit', entry.id), entry);
  }

  async listAudit(n: number): Promise<AuditEntry[]> {
    const snap = await getDocs(query(collection(this.db, 'audit'), orderBy('ts', 'desc'), limit(n)));
    return snap.docs.map((d) => d.data() as AuditEntry);
  }

  async getPlatformStats(): Promise<PlatformStats> {
    const users = await this.listUsers(5000);
    return statsOf(users);
  }

  async exportAll(): Promise<BackupData> {
    const users = await this.listUsers(20_000);
    const orders: OrderDoc[] = [];
    const trades: TradeDoc[] = [];
    for (let i = 0; i < users.length; i += 10) {
      const parts = await Promise.all(
        users.slice(i, i + 10).map(async (u) => {
          const [o, t] = await Promise.all([getDocs(collection(this.db, 'users', u.id, 'orders')), getDocs(collection(this.db, 'users', u.id, 'trades'))]);
          return { o: o.docs.map((d) => d.data() as OrderDoc), t: t.docs.map((d) => d.data() as TradeDoc) };
        }),
      );
      for (const p of parts) {
        orders.push(...p.o);
        trades.push(...p.t);
      }
    }
    const [market, audit] = await Promise.all([this.getMarketState(), this.listAudit(5000)]);
    return { version: 1, exportedAt: Date.now(), storage: 'firestore', users, orders, trades, market, audit, platform: statsOf(users) };
  }

  async ping(): Promise<void> {
    await getDoc(doc(this.db, 'market', 'state'));
  }
}

export function statsOf(users: UserDoc[]): PlatformStats {
  let feesCollected = 0;
  let volume = 0;
  let tradeCount = 0;
  for (const u of users) {
    feesCollected += u.feesPaid ?? 0;
    volume += u.volume ?? 0;
    tradeCount += u.tradeCount ?? 0;
  }
  return { feesCollected, volume, tradeCount };
}
