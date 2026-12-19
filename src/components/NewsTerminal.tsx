'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { clsx, timeAgo } from '@/lib/market/format';
import { NEWS_CATEGORIES, type NewsCategory } from '@/lib/news/types';
import { useClock } from '@/hooks/useClientState';
import { NewsCard, useNews } from './NewsList';
import { useMarket } from './providers/market';
import { AssetIcon, Empty, Panel, Spinner } from './ui';

export function NewsTerminal() {
  const { data, loading, error } = useNews({ limit: 300 }, 3 * 60_000);
  const { map } = useMarket();
  const [cat, setCat] = useState<NewsCategory | 'all'>('all');
  const [limit, more] = useState(30);
  const [q, setQ] = useState('');
  const [source, setSource] = useState('all');
  const [mood, setMood] = useState<'all' | 'bull' | 'bear'>('all');
  const [ticker, setTicker] = useState('');
  const items = useMemo(() => data?.items ?? [], [data]);
  const now = useClock();

  const filtered = items.filter((it) => {
    if (cat !== 'all' && it.category !== cat) return false;
    if (source !== 'all' && it.source !== source) return false;
    if (mood === 'bull' && it.sentiment < 0.2) return false;
    if (mood === 'bear' && it.sentiment > -0.2) return false;
    if (ticker && !it.tickers.includes(ticker)) return false;
    const s = q.trim().toLowerCase();
    return !s || it.title.toLowerCase().includes(s) || it.summary.toLowerCase().includes(s);
  });

  const catCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const it of items) m.set(it.category, (m.get(it.category) ?? 0) + 1);
    return m;
  }, [items]);
  const sources = useMemo(() => {
    const m = new Map<string, number>();
    for (const it of items) m.set(it.source, (m.get(it.source) ?? 0) + 1);
    return [...m].sort((a, b) => b[1] - a[1]);
  }, [items]);
  const trending = useMemo(() => {
    const m = new Map<string, { n: number; s: number }>();
    for (const it of items) {
      if (now - it.publishedAt > 3 * 86_400_000) continue;
      for (const t of it.tickers) {
        const c = m.get(t) ?? { n: 0, s: 0 };
        c.n++;
        c.s += it.sentiment;
        m.set(t, c);
      }
    }
    return [...m].sort((a, b) => b[1].n - a[1].n).slice(0, 12);
  }, [items, now]);
  const day = items.filter((it) => now - it.publishedAt < 86_400_000);
  const mean = day.length ? day.reduce((s, it) => s + it.sentiment, 0) / day.length : 0;
  const bull = day.filter((it) => it.sentiment >= 0.2).length;
  const bear = day.filter((it) => it.sentiment <= -0.2).length;

  return (
    <div className="mx-auto max-w-[1600px] px-3 py-6 md:px-6">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">AI news terminal</h1>
          <p className="mt-1 text-sm text-sub">
            Live headlines from Google News, top journals, AI labs and arXiv, tagged to tickers and scored for sentiment.
            {data?.fetchedAt && now ? (
              <span className="text-faint">
                {' '}
                Updated {timeAgo(data.fetchedAt, now)}. {now - data.fetchedAt > 7200000 ? 'Feed may be out of date.' : ''}
              </span>
            ) : null}
          </p>
        </div>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label="Search headlines"
          placeholder="Search headlines"
          className="w-72 rounded border border-edge bg-panel px-3 py-2 text-sm outline-none focus:border-gold"
        />
      </div>
      <div className="grid gap-3 lg:grid-cols-[220px_minmax(0,1fr)_300px]">
        <aside className="space-y-3">
          <Panel title="Categories">
            <ul className="py-1">
              {NEWS_CATEGORIES.map((c) => (
                <li key={c.id}>
                  <button
                    onClick={() => setCat(c.id)}
                    className={clsx(
                      'flex w-full items-center justify-between px-3 py-1.5 text-sm',
                      cat === c.id ? 'bg-hover text-gold' : 'text-ink hover:bg-raised',
                    )}
                  >
                    <span>{c.label}</span>
                    <span className="text-xs text-faint">{c.id === 'all' ? items.length : (catCounts.get(c.id) ?? 0)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </Panel>
          <Panel title="Sentiment">
            <div className="flex gap-1 p-2">
              {(['all', 'bull', 'bear'] as const).map((m) => (
                <button
                  key={m}
                  onClick={() => setMood(m)}
                  className={clsx('flex-1 rounded py-1 text-xs', mood === m ? 'bg-hover text-ink' : 'text-sub hover:text-ink')}
                >
                  {m === 'all' ? 'All' : m === 'bull' ? 'Bullish' : 'Bearish'}
                </button>
              ))}
            </div>
          </Panel>
          <Panel title="Sources" bodyClass="max-h-[340px] overflow-y-auto">
            <ul className="py-1 text-sm">
              <li>
                <button
                  onClick={() => setSource('all')}
                  className={clsx('w-full px-3 py-1 text-left', source === 'all' ? 'text-gold' : 'text-ink hover:bg-raised')}
                >
                  All sources
                </button>
              </li>
              {sources.map(([s, n]) => (
                <li key={s}>
                  <button
                    onClick={() => setSource(s)}
                    className={clsx('flex w-full justify-between px-3 py-1 text-left', source === s ? 'text-gold' : 'text-ink hover:bg-raised')}
                  >
                    <span className="truncate">{s}</span>
                    <span className="text-xs text-faint">{n}</span>
                  </button>
                </li>
              ))}
            </ul>
          </Panel>
        </aside>
        <Panel
          title={
            <span>
              {NEWS_CATEGORIES.find((c) => c.id === cat)?.label}
              {ticker ? (
                <button onClick={() => setTicker('')} className="ml-2 rounded bg-gold/15 px-1.5 py-0.5 text-[11px] text-gold">
                  {ticker} ✕
                </button>
              ) : null}
            </span>
          }
          right={<span className="text-xs text-sub">{filtered.length} stories</span>}
        >
          {loading && !data ? (
            <div className="flex items-center justify-center gap-2 py-16 text-sm text-sub">
              <Spinner /> Fetching the latest stories…
            </div>
          ) : error ? (
            <Empty>News is unavailable right now ({error}).</Empty>
          ) : filtered.length ? (
            <>
              {filtered.slice(0, limit).map((it) => (
                <NewsCard key={it.id} item={it} now={now} />
              ))}
              {filtered.length > limit && (
                <button className="p-4 text-gold" onClick={() => more(limit + 30)}>
                  Load more stories
                </button>
              )}
            </>
          ) : (
            <Empty>
              {items.length
                ? 'No stories match these filters.'
                : data?.feeds.length && !data.feeds.some((f) => f.ok)
                  ? 'The news sources could not be reached at the last update. Stories will appear after the next hourly refresh.'
                  : 'No stories yet.'}
            </Empty>
          )}
        </Panel>
        <aside className="space-y-3">
          <Panel title="Market mood (24h)">
            <div className="p-4">
              <div className={clsx('num text-3xl font-bold', mean > 0.05 ? 'text-up' : mean < -0.05 ? 'text-down' : 'text-ink')}>
                {mean > 0.05 ? 'Bullish' : mean < -0.05 ? 'Bearish' : 'Neutral'}
              </div>
              <div className="mt-3 flex h-2 overflow-hidden rounded bg-hover">
                <div className="bg-up" style={{ width: `${day.length ? (bull / day.length) * 100 : 0}%` }} />
                <div className="bg-down" style={{ width: `${day.length ? (bear / day.length) * 100 : 0}%` }} />
              </div>
              <div className="mt-2 flex justify-between text-xs text-sub">
                <span className="text-up">{bull} bullish</span>
                <span>{day.length - bull - bear} neutral</span>
                <span className="text-down">{bear} bearish</span>
              </div>
            </div>
          </Panel>
          <Panel title="Trending in the news (3 days)">
            {trending.length ? (
              <ul className="py-1">
                {trending.map(([sym, v]) => {
                  const a = map.get(sym);
                  return (
                    <li key={sym} className="flex items-center gap-2 px-3 py-1.5 text-sm hover:bg-raised">
                      {a ? <AssetIcon symbol={sym} org={a.org} size={20} /> : null}
                      <button onClick={() => setTicker(sym)} className="font-medium hover:text-gold">
                        {sym}
                      </button>
                      <span className="truncate text-xs text-sub">{a?.name}</span>
                      <span className="ml-auto text-xs text-faint">{v.n}×</span>
                      <Link href={`/trade/${sym}`} className="text-xs text-gold hover:underline">
                        Trade
                      </Link>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <Empty>No tagged stories yet.</Empty>
            )}
          </Panel>
          {data?.feeds?.length ? (
            <Panel title="Feed status">
              <div className="p-3 text-xs text-sub">
                {data.feeds.filter((f) => f.ok).length} of {data.feeds.length} feeds responding.
              </div>
            </Panel>
          ) : null}
        </aside>
      </div>
    </div>
  );
}
