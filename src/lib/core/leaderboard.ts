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
  joined: number;
  resets: number;
}

export interface Leaderboard {
  rows: LeaderboardRow[];
  traders: number;
  updatedAt: number;
}

/** Top 100 active accounts by return since their last reset. Flagged accounts are left out. */
export function computeLeaderboard(users: UserDoc[], m: Market, now = Date.now()): Leaderboard {
  const rows = users
    .filter((u) => u.status === 'active' && !u.flagged)
    .map((u) => {
      const s = accountSnapshot(u, m, now);
      return { name: u.name, equity: s.equity, returnPct: s.returnPct, trades: u.tradeCount ?? 0, top: s.holdings[0]?.symbol ?? null, joined: u.createdAt, resets: u.resets ?? 0 };
    })
    .sort((a, b) => b.returnPct - a.returnPct || b.trades - a.trades)
    .slice(0, 100)
    .map((r, i) => ({ rank: i + 1, ...r }));
  return { rows, traders: users.length, updatedAt: now };
}
