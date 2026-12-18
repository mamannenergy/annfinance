import type { MarketState } from '@/lib/market/types';
import type { AuditEntry, OrderDoc, PlatformStats, TradeDoc, UserDoc } from './types';

/** Staged writes for one atomic account update. */
export interface AccountTx {
  user: UserDoc;
  /** Read one of the user's orders inside the transaction. */
  getOrder(orderId: string): Promise<OrderDoc | null>;
  putOrder(order: OrderDoc): void;
  addTrade(trade: TradeDoc): void;
  addRevenue(fees: number): void;
}

export interface BackupData {
  version: 1;
  exportedAt: number;
  storage: string;
  users: UserDoc[];
  orders: OrderDoc[];
  trades: TradeDoc[];
  market: MarketState;
  audit: AuditEntry[];
  platform: PlatformStats;
}

export interface Repo {
  /** firestore = Google Cloud SDK (jobs), firebase = browser SDK, local = this device only. */
  readonly kind: 'firestore' | 'firebase' | 'local';

  createUser(user: UserDoc): Promise<'ok' | 'email_taken'>;
  getUser(id: string): Promise<UserDoc | null>;
  getUserByEmail(email: string): Promise<UserDoc | null>;
  patchUser(id: string, patch: Partial<UserDoc>): Promise<void>;
  listUsers(limit: number): Promise<UserDoc[]>;
  countUsers(): Promise<number>;

  listUserOrders(userId: string, limit: number): Promise<OrderDoc[]>;
  listUserOpenOrders(userId: string): Promise<OrderDoc[]>;
  listAllOpenOrders(limit: number): Promise<OrderDoc[]>;
  listUserTrades(userId: string, limit: number): Promise<TradeDoc[]>;
  listRecentTrades(limit: number): Promise<TradeDoc[]>;

  /** Atomically read-modify-write a user's account, orders and trades. */
  transact<T>(userId: string, fn: (tx: AccountTx) => Promise<T>): Promise<T>;

  getMarketState(): Promise<MarketState>;
  /** Atomically update the shared market state (settings, adjustments, listings). */
  updateMarketState(fn: (s: MarketState) => void): Promise<MarketState>;

  addAudit(entry: AuditEntry): Promise<void>;
  listAudit(limit: number): Promise<AuditEntry[]>;

  getPlatformStats(): Promise<PlatformStats>;

  exportAll(): Promise<BackupData>;
  /** Quick connectivity check. */
  ping(): Promise<void>;
}

let current: Repo | null = null;

/** Choose the data store (the browser backend or a job script does this once at start-up). */
export function setRepo(repo: Repo): void {
  current = repo;
}

export function getRepo(): Repo {
  if (!current) throw new Error('The data store has not been initialised');
  return current;
}
