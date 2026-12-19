import type { Market } from './market';
import { accountSnapshot } from './trading';
import type { UserDoc } from './types';

export interface LeaderboardRow {
  rank: number;
  name: string;
  equity: number;
  returnPct: number;
  trades: number;
  top: string | null;
}

export interface Leaderboard {
  format?: number;
  rows: LeaderboardRow[];
  traders: number;
  updatedAt: number;
}

/** Top 100 active accounts by return since their last reset. Flagged accounts are left out. */
export function computeLeaderboard(users: UserDoc[], m: Market, now = Date.now()): Leaderboard {
  const eligible = users.filter(
    (u) => u.status === 'active' && !u.flagged && typeof u.rankingAlias === 'string' && /^[A-Za-z0-9_-]{2,24}$/.test(u.rankingAlias),
  );
  const rows = eligible
    .map((u) => {
      const s = accountSnapshot(u, m, now);
      return { name: u.rankingAlias!, equity: s.equity, returnPct: s.returnPct, trades: u.tradeCount ?? 0, top: s.holdings[0]?.symbol ?? null };
    })
    .sort((a, b) => b.returnPct - a.returnPct || b.trades - a.trades)
    .slice(0, 100)
    .map((r, i) => ({ rank: i + 1, ...r }));
  return { format: 2, rows, traders: eligible.length, updatedAt: now };
}
