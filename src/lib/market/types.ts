import type { CatalogEntry, Category } from '@/lib/catalog/types';

export type AdjustmentKind = 'shift' | 'glide' | 'correction' | 'volatility';

/**
 * An admin price control. Adjustments multiply the modelled price (or scale its
 * volatility) from `start` onwards, so every client and the server recompute the
 * same corrected chart.
 */
export interface Adjustment {
  id: string;
  symbol: string;
  kind: AdjustmentKind;
  /** ms epoch */
  start: number;
  /** ms epoch (glide end, correction end, optional volatility end) */
  end?: number;
  /** Multiplicative price factor for shift / glide / correction. */
  factor?: number;
  /** Volatility multiplier for kind = volatility. */
  vol?: number;
  note?: string;
  /** Shown to traders as a market notice when set. */
  publicNote?: string;
  by: string;
  createdAt: number;
  /** Price before / target price, kept for the audit trail. */
  fromPrice?: number;
  toPrice?: number;
}

export interface AssetOverride {
  name?: string;
  desc?: string;
  category?: Category;
  base?: number;
  vol?: number;
  elasticity?: number;
  hype?: number;
  halted?: boolean;
  hidden?: boolean;
}

export interface Announcement {
  text: string;
  level: 'info' | 'warn';
  active: boolean;
}

export interface Settings {
  /** Commission per trade, as a fraction (0.001 = 0.1%). */
  feeRate: number;
  /** Demo funds (GBP) given to every new account and on reset. */
  startingBalance: number;
  minOrderGBP: number;
  tradingHalted: boolean;
  newsImpact: boolean;
  announcement: Announcement;
  /** News feed ids switched off by an admin. */
  disabledNewsSources: string[];
}

export const DEFAULT_SETTINGS: Settings = {
  feeRate: 0.001,
  startingBalance: 1000,
  minOrderGBP: 1,
  tradingHalted: false,
  newsImpact: true,
  announcement: { text: '', level: 'info', active: false },
  disabledNewsSources: [],
};

export interface MarketState {
  settings: Settings;
  overrides: Record<string, AssetOverride>;
  listings: Record<string, CatalogEntry>;
  adjustments: Adjustment[];
  version: number;
  updatedAt: number;
}

export function emptyMarketState(): MarketState {
  return {
    settings: { ...DEFAULT_SETTINGS, announcement: { ...DEFAULT_SETTINGS.announcement }, disabledNewsSources: [] },
    overrides: {},
    listings: {},
    adjustments: [],
    version: 1,
    updatedAt: 0,
  };
}

export interface Candle {
  /** seconds since epoch (UTC) */
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  /** volume in units of the asset */
  volume: number;
}

export type Timeframe = '1m' | '5m' | '15m' | '1h' | '4h' | '1d' | '1w';

export const TIMEFRAMES: { id: Timeframe; label: string; seconds: number }[] = [
  { id: '1m', label: '1m', seconds: 60 },
  { id: '5m', label: '5m', seconds: 300 },
  { id: '15m', label: '15m', seconds: 900 },
  { id: '1h', label: '1H', seconds: 3600 },
  { id: '4h', label: '4H', seconds: 14400 },
  { id: '1d', label: '1D', seconds: 86400 },
  { id: '1w', label: '1W', seconds: 604800 },
];

export function tfSeconds(tf: Timeframe): number {
  return TIMEFRAMES.find((t) => t.id === tf)?.seconds ?? 3600;
}
