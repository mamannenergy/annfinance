'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from '@/lib/client/api';
import { clsx, fmtGBP, fmtPct, isDown, timeAgo } from '@/lib/market/format';
import { useAuth } from './providers/auth';
import { Empty, Panel, Spinner } from './ui';

interface Row {
  rank: number;
  name: string;
  equity: number;
  returnPct: number;
  trades: number;
  top: string | null;
  joined: number;
  resets: number;
}

export function LeaderboardView() {
  const [data, setData] = useState<{ rows: Row[]; traders: number; updatedAt: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { user } = useAuth();
  useEffect(() => {
    const load = () =>
      api<{ rows: Row[]; traders: number; updatedAt: number }>('/api/leaderboard')
        .then(setData)
        .catch((e) => setError(e instanceof Error ? e.message : 'Failed to load'));
    void load();
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, 5 * 60_000);
    return () => clearInterval(id);
  }, []);
  return (
    <div className="mx-auto max-w-[1100px] px-3 py-6 md:px-6">
      <h1 className="text-2xl font-bold">Leaderboard</h1>
      <p className="mt-1 text-sm text-sub">
        Top demo traders ranked by return since their last account reset. Rankings are rebuilt every few hours.{' '}
        {data ? (data.updatedAt ? `${data.traders} traders · updated ${timeAgo(data.updatedAt)}` : 'The first ranking appears after the next scheduled update.') : ''}
      </p>
      <Panel className="mt-4">
        {!data && !error ? (
          <div className="flex items-center justify-center gap-2 py-10 text-sm text-sub">
            <Spinner /> Loading…
          </div>
        ) : error ? (
          <Empty>{error}</Empty>
        ) : data && data.rows.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="border-b border-edge/60 text-xs text-sub">
                  <th className="px-4 py-2.5 text-left font-normal">Rank</th>
                  <th className="px-4 py-2.5 text-left font-normal">Trader</th>
                  <th className="px-4 py-2.5 text-right font-normal">Return</th>
                  <th className="px-4 py-2.5 text-right font-normal">Equity</th>
                  <th className="px-4 py-2.5 text-right font-normal">Trades</th>
                  <th className="px-4 py-2.5 text-left font-normal">Top holding</th>
                  <th className="px-4 py-2.5 text-left font-normal">Joined</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.rank} className={clsx('border-b border-edge/30', user?.name === r.name && 'bg-gold/5')}>
                    <td className="px-4 py-2.5">
                      <span className={clsx('num font-bold', r.rank === 1 ? 'text-gold' : r.rank <= 3 ? 'text-ink' : 'text-sub')}>{r.rank <= 3 ? ['🥇', '🥈', '🥉'][r.rank - 1] : `#${r.rank}`}</span>
                    </td>
                    <td className="px-4 py-2.5 font-medium">{r.name}</td>
                    <td className={clsx('num px-4 py-2.5 text-right font-semibold', isDown(r.returnPct) ? 'text-down' : 'text-up')}>{fmtPct(r.returnPct)}</td>
                    <td className="num px-4 py-2.5 text-right">{fmtGBP(r.equity)}</td>
                    <td className="num px-4 py-2.5 text-right text-sub">{r.trades}</td>
                    <td className="px-4 py-2.5">
                      {r.top ? (
                        <Link href={`/trade/${r.top}`} className="text-gold hover:underline">
                          {r.top}
                        </Link>
                      ) : (
                        <span className="text-faint">Cash</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-xs text-sub">{new Date(r.joined).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty>No traders yet — be the first!</Empty>
        )}
      </Panel>
    </div>
  );
}
