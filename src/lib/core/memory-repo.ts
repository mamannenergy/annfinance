import { emptyMarketState, type MarketState } from '@/lib/market/types';
import { AppError } from './errors';
import type { AccountTx, BackupData, Repo } from './repo';
import type { AuditEntry, OrderDoc, PlatformStats, TradeDoc, UserDoc } from './types';

export interface LocalData {
  users: Record<string, UserDoc>;
  emails: Record<string, string>;
  orders: Record<string, Record<string, OrderDoc>>;
  openOrders: Record<string, OrderDoc>;
  trades: TradeDoc[];
  userTrades: Record<string, TradeDoc[]>;
  market: MarketState;
  audit: AuditEntry[];
  platform: PlatformStats;
}

export function emptyData(): LocalData {
  return {
    users: {},
    emails: {},
    orders: {},
    openOrders: {},
    trades: [],
    userTrades: {},
    market: emptyMarketState(),
    audit: [],
    platform: { feesCollected: 0, volume: 0, tradeCount: 0 },
  };
}

/** Where a MemoryRepo keeps its data between page loads or runs (optional). */
export interface Persistence {
  load(): Promise<Partial<LocalData> | null>;
  save(data: LocalData): Promise<void>;
}

const clone = <T>(x: T): T => structuredClone(x);

/**
 * A complete store kept in memory, optionally persisted (browser localStorage,
 * or a file in tests). Used when Firebase isn't configured and by the tests.
 */
export class MemoryRepo implements Repo {
  readonly kind = 'local' as const;
  private data: LocalData | null = null;
  private loading: Promise<LocalData> | null = null;
  private chain: Promise<unknown> = Promise.resolve();
  private saveTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly persistence: Persistence | null = null) {}

  private async load(): Promise<LocalData> {
    if (this.data) return this.data;
    if (!this.loading) {
      this.loading = (async () => {
        let parsed: Partial<LocalData> | null = null;
        try {
          parsed = (await this.persistence?.load()) ?? null;
        } catch {
          parsed = null;
        }
        this.data = parsed ? { ...emptyData(), ...parsed, market: { ...emptyMarketState(), ...(parsed.market ?? {}) } } : emptyData();
        return this.data;
      })();
    }
    return this.loading;
  }

  private scheduleSave(): void {
    if (!this.persistence || this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      void this.flush();
    }, 50);
  }

  async flush(): Promise<void> {
    if (!this.data || !this.persistence) return;
    try {
      await this.persistence.save(this.data);
    } catch (e) {
      console.error('[local store] could not save', e);
    }
  }

  /** Serialise mutations so concurrent requests cannot interleave. */
  private exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.chain.then(fn, fn);
    this.chain = run.catch(() => undefined);
    return run;
  }

  async createUser(user: UserDoc): Promise<'ok' | 'email_taken'> {
    return this.exclusive(async () => {
      const d = await this.load();
      if (d.emails[user.email]) return 'email_taken';
      d.emails[user.email] = user.id;
      d.users[user.id] = clone(user);
      this.scheduleSave();
      return 'ok';
    });
  }

  async getUser(id: string): Promise<UserDoc | null> {
    const d = await this.load();
    return d.users[id] ? clone(d.users[id]) : null;
  }

  async getUserByEmail(email: string): Promise<UserDoc | null> {
    const d = await this.load();
    const id = d.emails[email];
    return id && d.users[id] ? clone(d.users[id]) : null;
  }

  async patchUser(id: string, patch: Partial<UserDoc>): Promise<void> {
    return this.exclusive(async () => {
      const d = await this.load();
      if (!d.users[id]) return;
      d.users[id] = { ...d.users[id], ...clone(patch) };
      this.scheduleSave();
    });
  }

  async listUsers(limit: number): Promise<UserDoc[]> {
    const d = await this.load();
    return Object.values(d.users)
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, limit)
      .map(clone);
  }

  async countUsers(): Promise<number> {
    const d = await this.load();
    return Object.keys(d.users).length;
  }

  async listUserOrders(userId: string, limit: number): Promise<OrderDoc[]> {
    const d = await this.load();
    return Object.values(d.orders[userId] ?? {})
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, limit)
      .map(clone);
  }

  async listUserOpenOrders(userId: string): Promise<OrderDoc[]> {
    const d = await this.load();
    return Object.values(d.orders[userId] ?? {})
      .filter((o) => o.status === 'open')
      .map(clone);
  }

  async listAllOpenOrders(limit: number): Promise<OrderDoc[]> {
    const d = await this.load();
    return Object.values(d.openOrders).slice(0, limit).map(clone);
  }

  async listUserTrades(userId: string, limit: number): Promise<TradeDoc[]> {
    const d = await this.load();
    return (d.userTrades[userId] ?? []).slice(0, limit).map(clone);
  }

  async listRecentTrades(limit: number): Promise<TradeDoc[]> {
    const d = await this.load();
    return d.trades.slice(0, limit).map(clone);
  }

  async transact<T>(userId: string, fn: (tx: AccountTx) => Promise<T>): Promise<T> {
    return this.exclusive(async () => {
      const d = await this.load();
      const current = d.users[userId];
      if (!current) throw new AppError(404, 'User not found');
      const user = clone(current);
      const orders = new Map<string, OrderDoc>();
      const trades: TradeDoc[] = [];
      let revenue = 0;
      const tx: AccountTx = {
        user,
        getOrder: async (id) => {
          const o = d.orders[userId]?.[id];
          return o ? clone(o) : null;
        },
        putOrder: (o) => {
          orders.set(o.id, clone(o));
        },
        addTrade: (t) => {
          trades.push(clone(t));
        },
        addRevenue: (x) => {
          revenue += x;
        },
      };
      const result = await fn(tx);
      // Commit (only reached if fn did not throw).
      d.users[userId] = tx.user;
      const userOrders = (d.orders[userId] ??= {});
      for (const o of orders.values()) {
        userOrders[o.id] = o;
        if (o.status === 'open') d.openOrders[o.id] = o;
        else delete d.openOrders[o.id];
      }
      if (trades.length) {
        const sorted = [...trades].sort((a, b) => b.ts - a.ts);
        d.userTrades[userId] = [...sorted, ...(d.userTrades[userId] ?? [])].slice(0, 2000);
        d.trades = [...sorted, ...d.trades].slice(0, 5000);
        d.platform.tradeCount += trades.length;
        d.platform.volume += trades.reduce((s, t) => s + t.gross, 0);
      }
      d.platform.feesCollected += revenue;
      this.scheduleSave();
      return result;
    });
  }

  async getMarketState(): Promise<MarketState> {
    const d = await this.load();
    return clone(d.market);
  }

  async updateMarketState(fn: (s: MarketState) => void): Promise<MarketState> {
    return this.exclusive(async () => {
      const d = await this.load();
      const next = clone(d.market);
      fn(next);
      next.version = (d.market.version ?? 0) + 1;
      next.updatedAt = Date.now();
      d.market = next;
      this.scheduleSave();
      return clone(next);
    });
  }

  async addAudit(entry: AuditEntry): Promise<void> {
    return this.exclusive(async () => {
      const d = await this.load();
      d.audit = [clone(entry), ...d.audit].slice(0, 5000);
      this.scheduleSave();
    });
  }

  async listAudit(limit: number): Promise<AuditEntry[]> {
    const d = await this.load();
    return d.audit.slice(0, limit).map(clone);
  }

  async getPlatformStats(): Promise<PlatformStats> {
    const d = await this.load();
    return clone(d.platform);
  }

  async exportAll(): Promise<BackupData> {
    const d = await this.load();
    return {
      version: 1,
      exportedAt: Date.now(),
      storage: 'local',
      users: Object.values(d.users).map(clone),
      orders: Object.values(d.orders).flatMap((m) => Object.values(m)).map(clone),
      trades: Object.values(d.userTrades).flat().map(clone),
      market: clone(d.market),
      audit: d.audit.map(clone),
      platform: clone(d.platform),
    };
  }

  async ping(): Promise<void> {
    await this.load();
  }
}
