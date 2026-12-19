export type Role = 'user' | 'admin';
export type UserStatus = 'active' | 'suspended';

export interface Holding {
  /** Units available to sell. */
  qty: number;
  /** Units locked in open sell orders. */
  reserved: number;
  /** Average cost per unit, including buy commission. */
  avgCost: number;
  realizedPnl: number;
}

export interface PriceAlert {
  id: string;
  symbol: string;
  condition: 'above' | 'below';
  price: number;
  createdAt: number;
  triggeredAt?: number;
}

export interface UserDoc {
  id: string;
  email: string;
  name: string;
  /** Legacy (server version) only; Firebase Authentication holds credentials now. */
  passwordHash?: string;
  /** Informational; admin rights come from the admin e-mail list. */
  role: Role;
  status: UserStatus;
  createdAt: number;
  lastLoginAt?: number;
  /** Available demo cash (GBP). */
  cash: number;
  /** Cash locked in open buy orders (GBP). */
  reservedCash: number;
  holdings: Record<string, Holding>;
  startingBalance: number;
  resets: number;
  resetAt?: number;
  feesPaid: number;
  realizedPnl: number;
  tradeCount: number;
  volume: number;
  openOrderCount: number;
  rankingAlias?: string;
  watchlist: string[];
  alerts: PriceAlert[];
  tokenVersion?: number;
  failedLogins?: number;
  lockUntil?: number;
  /** Set by the nightly audit when the balance doesn't match the trade history. */
  flagged?: boolean;
  flaggedReason?: string;
  updatedAt?: number;
}

export type OrderSide = 'buy' | 'sell';
export type OrderType = 'market' | 'limit' | 'stop_limit';
export type OrderStatus = 'open' | 'filled' | 'cancelled' | 'rejected';

export interface OrderDoc {
  id: string;
  userId: string;
  symbol: string;
  side: OrderSide;
  type: OrderType;
  qty: number;
  /** Limit price */
  price?: number;
  stopPrice?: number;
  triggered?: boolean;
  status: OrderStatus;
  createdAt: number;
  updatedAt: number;
  lastCheckedAt: number;
  /** Cash reserved for an open buy order (incl. commission). */
  reservedCash?: number;
  filledQty: number;
  avgPrice?: number;
  fee?: number;
  filledAt?: number;
  cancelReason?: string;
}

export interface TradeDoc {
  id: string;
  orderId: string;
  userId: string;
  symbol: string;
  side: OrderSide;
  qty: number;
  price: number;
  gross: number;
  fee: number;
  ts: number;
  liquidity: 'maker' | 'taker';
  realizedPnl?: number;
}

export interface AuditEntry {
  id: string;
  ts: number;
  actorId: string;
  actorEmail: string;
  action: string;
  target?: string;
  details?: Record<string, unknown>;
}

export interface PlatformStats {
  feesCollected: number;
  volume: number;
  tradeCount: number;
}

/** User fields that are safe to send to the browser. */
export interface PublicUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  status: UserStatus;
  createdAt: number;
  rankingAlias?: string;
  watchlist: string[];
  alerts: PriceAlert[];
  resets: number;
  resetAt?: number;
  /** False until the address is confirmed (Firebase); admins must be verified. */
  emailVerified?: boolean;
}

export function toPublicUser(u: UserDoc, isAdmin = u.role === 'admin'): PublicUser {
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    role: isAdmin ? 'admin' : 'user',
    status: u.status,
    createdAt: u.createdAt,
    rankingAlias: u.rankingAlias ?? '',
    watchlist: u.watchlist ?? [],
    alerts: u.alerts ?? [],
    resets: u.resets ?? 0,
    resetAt: u.resetAt,
  };
}

export interface HoldingView {
  symbol: string;
  name: string;
  qty: number;
  reserved: number;
  avgCost: number;
  price: number;
  value: number;
  cost: number;
  unrealized: number;
  unrealizedPct: number;
  realizedPnl: number;
}

export interface AccountSnapshot {
  cash: number;
  reservedCash: number;
  holdingsValue: number;
  equity: number;
  startingBalance: number;
  returnPct: number;
  pnl: number;
  unrealizedPnl: number;
  realizedPnl: number;
  feesPaid: number;
  tradeCount: number;
  openOrderCount: number;
  feeRate: number;
  minOrder: number;
  /** True when the demo balance can no longer fund a trade. */
  exhausted: boolean;
  holdings: HoldingView[];
}
