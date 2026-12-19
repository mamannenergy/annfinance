'use client';
import Link from 'next/link';
import { useStoredJSON, useClock } from '@/hooks/useClientState';
import { useWatch } from './preferences';
import { useMarket, useStats } from './providers/market';
import { fmtPct, fmtPrice, timeAgo } from '@/lib/market/format';
import { useNews } from './NewsList';
import { useAuth } from './providers/auth';

export function WatchReview() {
  const { symbols } = useWatch();
  const { user } = useAuth();
  const { map } = useMarket();
  const list = symbols.filter((s) => map.has(s) && !map.get(s)?.hidden).slice(0, 4);
  if (!list.length) return null;
  return <Review key={user?.id ?? 'guest'} symbols={list} storageKey={'ann.review.' + (user?.id ?? 'guest')} />;
}
type Note = { symbol: string; direction: 'up' | 'down'; time: number; price: number; rate: number };
function Review({ symbols, storageKey }: { symbols: string[]; storageKey: string }) {
  const stats = useStats();
  const now = useClock();
  const { state } = useMarket();
  const [saved, save] = useStoredJSON<{ note?: Note; at?: number; prices?: Record<string, number> }>(storageKey, {});
  const { data } = useNews({ symbol: symbols[0], limit: 1 });
  const story = data?.items[0];
  const first = stats.get(symbols[0]);
  const note = saved.note;
  const current = stats.get(note?.symbol || '');
  if (!first || !now) return null;
  function finish() {
    const prices = Object.fromEntries(symbols.map((s) => [s, stats.get(s)?.price || 0]));
    save({ ...saved, at: Date.now(), prices });
  }
  return (
    <section className="my-5 rounded-lg border border-edge bg-panel p-4 text-sm">
      <div className="flex flex-wrap justify-between gap-2">
        <h2 className="font-semibold">My AI watchlist</h2>
        <Link href="/markets/?cat=fav" className="text-gold">
          View all →
        </Link>
      </div>
      <p className="my-2 text-xs text-sub">
        {saved.at ? 'Since your review ' + timeAgo(saved.at, now) + ' on this device. Unsaved models show 24 hours.' : 'Simulated change over 24 hours'} ·
        Review saved on this device only
      </p>
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        {symbols.map((s) => {
          const item = stats.get(s);
          if (!item) return null;
          const past = saved.prices?.[s];
          const move = past ? item.price / past - 1 : item.change24;
          return (
            <Link key={s} href={'/trade/?symbol=' + s} className="flex flex-wrap justify-between gap-2 rounded bg-raised p-3">
              <strong>{s}</strong> £{fmtPrice(item.price)} <span className={move < 0 ? 'text-down' : 'text-up'}>{fmtPct(move)}</span>
            </Link>
          );
        })}
      </div>
      {story && (
        <p className="my-3 text-xs text-sub">
          Related coverage · {story.source} · {timeAgo(story.publishedAt, now)} ·{' '}
          <a href={story.link} target="_blank" rel="noopener noreferrer" className="text-ink hover:underline">
            {story.title}
          </a>
        </p>
      )}
      <details className="mt-3">
        <summary className="cursor-pointer text-gold">Weekly learning exercise</summary>
        {note ? (
          <div className="my-3">
            You expected {note.symbol} to move {note.direction} from £{fmtPrice(note.price)}.{' '}
            {current && (
              <>
                Since then {fmtPct(current.price / note.price - 1)} before fees and approximately{' '}
                {fmtPct((current.price * (1 - note.rate)) / (note.price * (1 + note.rate)) - 1)} after two simulated fees at the saved rate, excluding
                spread and slippage. {now - note.time >= 604800000 ? 'A week has passed. Review your reasoning.' : 'Revisit after a week to compare.'}
              </>
            )}{' '}
            <button className="text-gold" onClick={() => save({ ...saved, note: undefined })}>
              Clear prediction
            </button>
          </div>
        ) : (
          <p>
            How might {symbols[0]} change over a week? No order will be placed.{' '}
            {(['up', 'down'] as const).map((direction) => (
              <button
                key={direction}
                className="m-1 rounded bg-hover px-3 py-2 capitalize"
                onClick={() =>
                  save({ ...saved, note: { direction, time: Date.now(), symbol: symbols[0], price: first.price, rate: state.settings.feeRate } })
                }
              >
                {direction}
              </button>
            ))}
          </p>
        )}
      </details>
      <div className="mt-3 flex flex-wrap gap-4 text-xs">
        <button className="text-gold" onClick={finish}>
          Done for today
        </button>
        <button className="text-sub" onClick={() => save({})}>
          Clear local review
        </button>
      </div>
    </section>
  );
}
