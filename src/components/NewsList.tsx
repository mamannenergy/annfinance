'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from '@/lib/client/api';
import { clsx, timeAgo } from '@/lib/market/format';
import type { NewsFeedStatus, NewsItem } from '@/lib/news/types';
import { useClock } from '@/hooks/useClientState';
import { Badge, Empty, Spinner } from './ui';

export interface NewsResponse {
  items: NewsItem[];
  total: number;
  fetchedAt: number;
  feeds: NewsFeedStatus[];
}

export function useNews(params: Record<string, string | number | undefined>, refreshMs = 5 * 60_000) {
  const [data, setData] = useState<NewsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const key = JSON.stringify(params);
  useEffect(() => {
    let alive = true;
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') qs.set(k, String(v));
    const load = async () => {
      try {
        const r = await api<NewsResponse>(`/api/news?${qs.toString()}`);
        if (alive) {
          setData(r);
          setError(null);
        }
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : 'Could not load news');
      } finally {
        if (alive) setLoading(false);
      }
    };
    void load();
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, refreshMs);
    return () => {
      alive = false;
      clearInterval(id);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, refreshMs]);
  return { data, loading, error };
}

export function SentimentBadge({ value }: { value: number }) {
  if (value >= 0.2) return <Badge tone="up">Bullish</Badge>;
  if (value <= -0.2) return <Badge tone="down">Bearish</Badge>;
  return <Badge>Neutral</Badge>;
}

export function NewsCard({ item, compact, now }: { item: NewsItem; compact?: boolean; now: number }) {
  const fresh = now > 0 && now - item.publishedAt < 3_600_000;
  return (
    <article className={clsx('group flex gap-3 border-b border-edge/50 px-3 py-3 last:border-b-0 hover:bg-raised/60', compact && 'py-2.5')}>
      {!compact && item.image?.startsWith('https://') ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={item.image}
          onError={(e) => {
            e.currentTarget.style.display = 'none';
          }}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          className="hidden h-16 w-24 shrink-0 rounded object-cover sm:block"
        />
      ) : null}
      <div className="min-w-0 flex-1">
        <div className="mb-1 flex flex-wrap items-center gap-1.5 text-[11px] text-sub">
          {fresh ? <Badge tone="gold">New</Badge> : null}
          <span className="font-medium text-ink/80">{item.source}</span>
          <span>·</span>
          <time dateTime={new Date(item.publishedAt).toISOString()}>{now ? timeAgo(item.publishedAt, now) : ''}</time>
          <SentimentBadge value={item.sentiment} />
        </div>
        <a
          href={item.link}
          target="_blank"
          rel="noopener noreferrer nofollow"
          className={clsx('block font-medium leading-snug text-ink group-hover:text-gold', compact ? 'text-[13px]' : 'text-sm')}
        >
          {item.title}
        </a>
        {!compact && item.summary ? <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-sub">{item.summary}</p> : null}
        {item.tickers.length ? (
          <div className="mt-1.5 flex flex-wrap gap-1">
            {item.tickers.map((t) => (
              <Link key={t} href={`/trade/${t}`} className="rounded bg-hover px-1.5 py-0.5 text-[10px] font-semibold text-gold hover:bg-gold/20">
                {t}
              </Link>
            ))}
          </div>
        ) : null}
      </div>
    </article>
  );
}

export function NewsList({
  params,
  compact,
  limit,
  emptyHint,
}: {
  params: Record<string, string | number | undefined>;
  compact?: boolean;
  limit?: number;
  emptyHint?: string;
}) {
  const { data, loading, error } = useNews({ ...params, limit: limit ?? params.limit });
  const now = useClock();
  if (loading && !data) {
    return (
      <div className="flex items-center justify-center gap-2 py-8 text-sm text-sub">
        <Spinner /> Loading news…
      </div>
    );
  }
  if (error) return <Empty>News is unavailable right now ({error}).</Empty>;
  const items = data?.items ?? [];
  if (!items.length) {
    const feedsOk = data?.feeds.filter((f) => f.ok).length ?? 0;
    return (
      <Empty>
        {feedsOk === 0 && data?.feeds.length
          ? 'News sources could not be reached at the last update. They will appear after the next hourly refresh.'
          : (emptyHint ?? 'No stories yet.')}
      </Empty>
    );
  }
  return (
    <div>
      {items.map((it) => (
        <NewsCard key={it.id} item={it} compact={compact} now={now} />
      ))}
    </div>
  );
}
