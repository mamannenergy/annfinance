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
}

export function LeaderboardView() {
  const [data, setData] = useState<{ rows: Row[]; traders: number; updatedAt: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { user, setSession } = useAuth();
  const [alias, edit] = useState('');
  const [feedback, notify] = useState('');
  const [saving, save] = useState(false);
  const [reload, retry] = useState(0);
  async function setRanking(value: string) {
    if (!user || saving) return;
    save(true);
    try {
      const result = await api<{ rankingAlias: string }>('/api/account/ranking', { body: { alias: value } });
      setSession({ ...user, rankingAlias: result.rankingAlias });
      edit('');
      notify('Saved. Changes appear after the next ranking update.');
      retry((x) => x + 1);
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Unable to save.');
    } finally {
      save(false);
    }
  }
  useEffect(() => {
    let alive = true;
    const load = () =>
      api<{ rows: Row[]; traders: number; updatedAt: number }>('/api/leaderboard')
        .then((r) => {
          if (alive) {
            setData(r);
            setError(null);
          }
        })
        .catch((e) => alive && setError(e instanceof Error ? e.message : 'Failed to load'));
    void load();
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, 5 * 60_000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [reload]);
  return (
    <div className="mx-auto max-w-[1100px] px-3 py-6 md:px-6">
      <h1 className="text-2xl font-bold">Leaderboard</h1>
      <p className="mt-1 text-sm text-sub">
        Top demo traders ranked by return since their last account reset. Rankings are rebuilt every few hours.{' '}
        {data
          ? data.updatedAt
            ? `${data.traders} traders · updated ${timeAgo(data.updatedAt)}`
            : 'The first ranking appears after the next scheduled update.'
          : ''}
      </p>
      {user && (
        <div className="mt-4 rounded-md bg-panel p-4 text-sm">
          <strong>Public ranking · {user.rankingAlias || 'Private'}</strong>
          <p className="my-2 text-sub">
            Optional. Your alias, simulated return, equity, trade count and top holding will be public until the next rankings update after you leave. Use
            a nickname, never your real name or email.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <input
              aria-label="Public alias"
              className="rounded border border-edge bg-base p-2"
              placeholder="Public alias"
              value={alias}
              maxLength={24}
              onChange={(e) => edit(e.target.value)}
            />
            <button disabled={!alias || saving} className="text-gold disabled:text-sub" onClick={() => void setRanking(alias)}>
              {user.rankingAlias ? 'Update alias' : 'Join public ranking'}
            </button>
            {user.rankingAlias && (
              <button className="text-gold" disabled={saving} onClick={() => void setRanking('')}>
                Leave ranking
              </button>
            )}
          </div>
          <div role="status">{feedback}</div>
        </div>
      )}
      {error && (
        <div role="alert">
          Could not refresh rankings. {data ? 'Showing last update.' : ''}{' '}
          <button className="text-gold" onClick={() => retry((x) => x + 1)}>
            Retry
          </button>
        </div>
      )}
      <Panel className="mt-4">
        {!data && !error ? (
          <div className="flex items-center justify-center gap-2 py-10 text-sm text-sub">
            <Spinner /> Loading…
          </div>
        ) : !data && error ? (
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
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.rank} className="border-b border-edge/30">
                    <td className="px-4 py-2.5">
                      <span className={clsx('num font-bold', r.rank === 1 ? 'text-gold' : r.rank <= 3 ? 'text-ink' : 'text-sub')}>
                        {r.rank <= 3 ? ['🥇', '🥈', '🥉'][r.rank - 1] : `#${r.rank}`}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 font-medium">{r.name}</td>
                    <td className={clsx('num px-4 py-2.5 text-right font-semibold', isDown(r.returnPct) ? 'text-down' : 'text-up')}>
                      {fmtPct(r.returnPct)}
                    </td>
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
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty>
            No public rankings yet.{' '}
            {user
              ? 'Choose a public alias above to take part; you appear after the next ranking update.'
              : 'Sign up, trade with your demo funds, then choose a public alias on this page to take part.'}
          </Empty>
        )}
      </Panel>
    </div>
  );
}
