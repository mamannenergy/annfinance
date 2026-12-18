import type { DocumentReference, Firestore } from '@google-cloud/firestore';
import { AppError } from '@/lib/core/errors';
import type { AccountTx, BackupData, Repo } from '@/lib/core/repo';
import type { AuditEntry, OrderDoc, PlatformStats, TradeDoc, UserDoc } from '@/lib/core/types';
import { emptyMarketState, type MarketState } from '@/lib/market/types';
import { env } from '../env';

/*
 * Server-side access with the service account (GitHub Actions jobs). It bypasses
 * the security rules, so only trusted scripts use it. The website itself talks
 * to the same documents through the Firebase web SDK (src/lib/backend).
 *
 * Firestore layout (all queries use single-field indexes, which Firestore
 * creates automatically — no composite indexes need to be deployed):
 *
 *   users/{uid}                       account, balances and holdings
 *   users/{uid}/orders/{orderId}      the user's orders
 *   users/{uid}/trades/{tradeId}      the user's fills
 *   emails/{email}                    { uid } — guarantees unique e-mail addresses
 *   openOrders/{orderId}              mirror of every open order (for matching)
 *   trades/{tradeId}                  global trade tape
 *   market/state                      settings, admin adjustments, listings
 *   platform/stats                    commission revenue, volume, trade count
 *   audit/{id}                        admin and system audit log
 */
export class FirestoreRepo implements Repo {
  readonly kind = 'firestore' as const;
  private dbPromise: Promise<Firestore> | null = null;

  private db(): Promise<Firestore> {
    if (!this.dbPromise) {
      this.dbPromise = (async () => {
        const creds = env.gcp;
        if (!creds) throw new Error('Google Cloud credentials are not configured');
        const { Firestore } = await import('@google-cloud/firestore');
        return new Firestore({
          projectId: env.gcpProjectId,
          databaseId: env.firestoreDatabaseId,
          credentials: { client_email: creds.clientEmail, private_key: creds.privateKey },
          ignoreUndefinedProperties: true,
        });
      })();
      this.dbPromise.catch(() => {
        this.dbPromise = null;
      });
    }
    return this.dbPromise;
  }

  async createUser(user: UserDoc): Promise<'ok' | 'email_taken'> {
    const db = await this.db();
    const emailRef = db.collection('emails').doc(user.email);
    const userRef = db.collection('users').doc(user.id);
    return db.runTransaction(async (tx) => {
      const existing = await tx.get(emailRef);
      if (existing.exists) return 'email_taken' as const;
      tx.set(emailRef, { uid: user.id, createdAt: user.createdAt });
      tx.set(userRef, user);
      return 'ok' as const;
    });
  }

  async getUser(id: string): Promise<UserDoc | null> {
    const db = await this.db();
    const snap = await db.collection('users').doc(id).get();
    return snap.exists ? (snap.data() as UserDoc) : null;
  }

  async getUserByEmail(email: string): Promise<UserDoc | null> {
    const db = await this.db();
    const snap = await db.collection('emails').doc(email).get();
    if (!snap.exists) return null;
    const uid = (snap.data() as { uid: string }).uid;
    return this.getUser(uid);
  }

  async patchUser(id: string, patch: Partial<UserDoc>): Promise<void> {
    const db = await this.db();
    await db.collection('users').doc(id).set(patch, { merge: true });
  }

  async listUsers(limit: number): Promise<UserDoc[]> {
    const db = await this.db();
    const snap = await db.collection('users').orderBy('createdAt', 'desc').limit(limit).get();
    return snap.docs.map((d) => d.data() as UserDoc);
  }

  async countUsers(): Promise<number> {
    const db = await this.db();
    const agg = await db.collection('users').count().get();
    return agg.data().count;
  }

  async listUserOrders(userId: string, limit: number): Promise<OrderDoc[]> {
    const db = await this.db();
    const snap = await db.collection('users').doc(userId).collection('orders').orderBy('createdAt', 'desc').limit(limit).get();
    return snap.docs.map((d) => d.data() as OrderDoc);
  }

  async listUserOpenOrders(userId: string): Promise<OrderDoc[]> {
    const db = await this.db();
    const snap = await db.collection('users').doc(userId).collection('orders').where('status', '==', 'open').get();
    return snap.docs.map((d) => d.data() as OrderDoc);
  }

  async listAllOpenOrders(limit: number): Promise<OrderDoc[]> {
    const db = await this.db();
    const snap = await db.collection('openOrders').limit(limit).get();
    return snap.docs.map((d) => d.data() as OrderDoc);
  }

  async listUserTrades(userId: string, limit: number): Promise<TradeDoc[]> {
    const db = await this.db();
    const snap = await db.collection('users').doc(userId).collection('trades').orderBy('ts', 'desc').limit(limit).get();
    return snap.docs.map((d) => d.data() as TradeDoc);
  }

  async listRecentTrades(limit: number): Promise<TradeDoc[]> {
    const db = await this.db();
    const snap = await db.collection('trades').orderBy('ts', 'desc').limit(limit).get();
    return snap.docs.map((d) => d.data() as TradeDoc);
  }

  async transact<T>(userId: string, fn: (tx: AccountTx) => Promise<T>): Promise<T> {
    const db = await this.db();
    const { FieldValue } = await import('@google-cloud/firestore');
    const userRef = db.collection('users').doc(userId);
    return db.runTransaction(async (t) => {
      const snap = await t.get(userRef);
      if (!snap.exists) throw new AppError(404, 'User not found');
      const orders = new Map<string, OrderDoc>();
      const trades: TradeDoc[] = [];
      let revenue = 0;
      const tx: AccountTx = {
        user: snap.data() as UserDoc,
        getOrder: async (id) => {
          const s = await t.get(userRef.collection('orders').doc(id));
          return s.exists ? (s.data() as OrderDoc) : null;
        },
        putOrder: (o) => {
          orders.set(o.id, o);
        },
        addTrade: (tr) => {
          trades.push(tr);
        },
        addRevenue: (x) => {
          revenue += x;
        },
      };
      // All reads happen inside fn; writes are applied afterwards, as Firestore requires.
      const result = await fn(tx);
      t.set(userRef, tx.user);
      for (const o of orders.values()) {
        t.set(userRef.collection('orders').doc(o.id), o);
        const mirror: DocumentReference = db.collection('openOrders').doc(o.id);
        if (o.status === 'open') t.set(mirror, o);
        else t.delete(mirror);
      }
      for (const tr of trades) {
        t.set(userRef.collection('trades').doc(tr.id), tr);
        t.set(db.collection('trades').doc(tr.id), tr);
      }
      if (revenue !== 0 || trades.length) {
        t.set(
          db.collection('platform').doc('stats'),
          {
            feesCollected: FieldValue.increment(revenue),
            volume: FieldValue.increment(trades.reduce((s, x) => s + x.gross, 0)),
            tradeCount: FieldValue.increment(trades.length),
          },
          { merge: true },
        );
      }
      return result;
    });
  }

  async getMarketState(): Promise<MarketState> {
    const db = await this.db();
    const snap = await db.collection('market').doc('state').get();
    if (!snap.exists) return emptyMarketState();
    const base = emptyMarketState();
    const data = snap.data() as Partial<MarketState>;
    return {
      ...base,
      ...data,
      settings: { ...base.settings, ...(data.settings ?? {}) },
      overrides: data.overrides ?? {},
      listings: data.listings ?? {},
      adjustments: data.adjustments ?? [],
    };
  }

  async updateMarketState(fn: (s: MarketState) => void): Promise<MarketState> {
    const db = await this.db();
    const ref = db.collection('market').doc('state');
    return db.runTransaction(async (t) => {
      const snap = await t.get(ref);
      const base = emptyMarketState();
      const cur = snap.exists ? (snap.data() as Partial<MarketState>) : {};
      const next: MarketState = {
        ...base,
        ...cur,
        settings: { ...base.settings, ...(cur.settings ?? {}) },
        overrides: cur.overrides ?? {},
        listings: cur.listings ?? {},
        adjustments: cur.adjustments ?? [],
      };
      fn(next);
      next.version = (cur.version ?? 0) + 1;
      next.updatedAt = Date.now();
      t.set(ref, next);
      return next;
    });
  }

  async addAudit(entry: AuditEntry): Promise<void> {
    const db = await this.db();
    await db.collection('audit').doc(entry.id).set(entry);
  }

  async listAudit(limit: number): Promise<AuditEntry[]> {
    const db = await this.db();
    const snap = await db.collection('audit').orderBy('ts', 'desc').limit(limit).get();
    return snap.docs.map((d) => d.data() as AuditEntry);
  }

  async getPlatformStats(): Promise<PlatformStats> {
    const db = await this.db();
    const snap = await db.collection('platform').doc('stats').get();
    const d = (snap.exists ? snap.data() : {}) as Partial<PlatformStats>;
    return { feesCollected: d.feesCollected ?? 0, volume: d.volume ?? 0, tradeCount: d.tradeCount ?? 0 };
  }

  async exportAll(): Promise<BackupData> {
    const db = await this.db();
    const usersSnap = await db.collection('users').get();
    const users = usersSnap.docs.map((d) => d.data() as UserDoc);
    const orders: OrderDoc[] = [];
    const trades: TradeDoc[] = [];
    // Read sub-collections in small batches to stay within quotas.
    for (let i = 0; i < users.length; i += 20) {
      const batch = users.slice(i, i + 20);
      const parts = await Promise.all(
        batch.map(async (u) => {
          const ref = db.collection('users').doc(u.id);
          const [o, t] = await Promise.all([ref.collection('orders').get(), ref.collection('trades').get()]);
          return { o: o.docs.map((d) => d.data() as OrderDoc), t: t.docs.map((d) => d.data() as TradeDoc) };
        }),
      );
      for (const p of parts) {
        orders.push(...p.o);
        trades.push(...p.t);
      }
    }
    const [market, audit, platform] = await Promise.all([this.getMarketState(), this.listAudit(5000), this.getPlatformStats()]);
    return { version: 1, exportedAt: Date.now(), storage: 'firestore', users, orders, trades, market, audit, platform };
  }

  /** Write any document (jobs only: e.g. the public leaderboard). */
  async putDoc(collectionName: string, id: string, data: object, merge = false): Promise<void> {
    const db = await this.db();
    await db.collection(collectionName).doc(id).set(data, { merge });
  }

  async getDoc<T>(collectionName: string, id: string): Promise<T | null> {
    const db = await this.db();
    const snap = await db.collection(collectionName).doc(id).get();
    return snap.exists ? (snap.data() as T) : null;
  }

  async ping(): Promise<void> {
    const db = await this.db();
    await db.collection('market').doc('state').get();
  }
}
