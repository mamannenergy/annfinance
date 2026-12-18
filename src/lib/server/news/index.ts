import { createHash } from 'node:crypto';
import { buildAliasRules, categoryOf, sentimentOf, tagTickers } from '@/lib/news/classify';
import type { NewsFeedStatus, NewsItem } from '@/lib/news/types';
import { parseFeed } from './parse';
import { getMarket } from '@/lib/core/market';
import { NEWS_SOURCES, type NewsSource } from '@/lib/news/sources';
import { SITE_NAME } from '@/lib/site';

const TTL_MS = 10 * 60_000;
const MAX_AGE_MS = 14 * 86_400_000;
const PER_FEED = 30;
const UA = `Mozilla/5.0 (compatible; ${SITE_NAME.replace(/[^A-Za-z0-9]/g, '')}NewsBot/1.0; RSS reader)`;

interface NewsCache {
  items: NewsItem[];
  feeds: NewsFeedStatus[];
  fetchedAt: number;
}

const g = globalThis as unknown as { __aixNews?: NewsCache; __aixNewsLoading?: Promise<NewsCache> };

async function fetchText(url: string, timeoutMs: number): Promise<string> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      cache: 'no-store',
      headers: { 'User-Agent': UA, Accept: 'application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.8, */*;q=0.5' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = await res.text();
    if (body.length > 5_000_000) throw new Error('Feed too large');
    return body;
  } finally {
    clearTimeout(timer);
  }
}

function idOf(link: string, title: string): string {
  return createHash('sha1').update(`${link}|${title}`).digest('hex').slice(0, 16);
}

function normTitle(t: string): string {
  return t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 90);
}

async function loadFeed(src: NewsSource, rules: ReturnType<typeof buildAliasRules>, now: number): Promise<{ items: NewsItem[]; status: NewsFeedStatus }> {
  try {
    const xml = await fetchText(src.url, 8000);
    const raw = parseFeed(xml)
      .filter((x) => Number.isFinite(x.publishedAt) && now - x.publishedAt < MAX_AGE_MS && x.publishedAt < now + 3_600_000)
      .sort((a, b) => b.publishedAt - a.publishedAt)
      .slice(0, PER_FEED);
    const items = raw.map((r): NewsItem => {
      let title = r.title;
      let source = src.kind === 'google' ? r.source || 'Google News' : src.name;
      if (src.kind === 'google' && r.source && title.endsWith(` - ${r.source}`)) {
        title = title.slice(0, -(r.source.length + 3));
      }
      let summary = r.summary;
      if (src.kind === 'google' || normTitle(summary).startsWith(normTitle(title).slice(0, 40))) summary = '';
      if (summary.length > 280) summary = `${summary.slice(0, 277).trimEnd()}…`;
      if (src.id.startsWith('arxiv')) {
        summary = summary.replace(/^arXiv:\S+\s+Announce Type:\s*\S+\s*Abstract:\s*/i, '');
        if (summary.length > 280) summary = `${summary.slice(0, 277).trimEnd()}…`;
        source = 'arXiv';
      }
      const text = `${title} ${summary}`;
      return {
        id: idOf(r.link, title),
        title,
        link: r.link,
        source,
        feed: src.id,
        publishedAt: r.publishedAt,
        summary,
        image: r.image,
        category: categoryOf(title, summary, src.category),
        sentiment: sentimentOf(title, summary),
        tickers: tagTickers(text, rules),
      };
    });
    return { items, status: { id: src.id, name: src.name, ok: true, items: items.length } };
  } catch (e) {
    const msg = e instanceof Error ? (e.name === 'AbortError' ? 'Timed out' : e.message) : 'Failed';
    return { items: [], status: { id: src.id, name: src.name, ok: false, items: 0, error: msg } };
  }
}

async function refresh(disabled: string[]): Promise<NewsCache> {
  const m = await getMarket();
  const rules = buildAliasRules(m.assets);
  const now = Date.now();
  const sources = NEWS_SOURCES.filter((s) => !disabled.includes(s.id));
  const results = await Promise.all(sources.map((s) => loadFeed(s, rules, now)));
  const byTitle = new Map<string, NewsItem>();
  for (const r of results) {
    for (const it of r.items) {
      const key = normTitle(it.title);
      const prev = byTitle.get(key);
      // Prefer the publisher's own link over a Google News redirect.
      if (!prev || (prev.feed.startsWith('gn-') && !it.feed.startsWith('gn-'))) byTitle.set(key, it);
    }
  }
  const items = [...byTitle.values()].sort((a, b) => b.publishedAt - a.publishedAt).slice(0, 800);
  const cache: NewsCache = { items, feeds: results.map((r) => r.status), fetchedAt: now };
  // Keep the previous cache if every feed failed (e.g. a network blip).
  if (!items.length && g.__aixNews?.items.length) return g.__aixNews;
  g.__aixNews = cache;
  return cache;
}

/** Aggregated news, cached for ten minutes per server instance. */
export async function getNews(opts: { force?: boolean; disabled?: string[] } = {}): Promise<NewsCache> {
  const c = g.__aixNews;
  if (!opts.force && c && Date.now() - c.fetchedAt < TTL_MS) return c;
  if (!g.__aixNewsLoading) {
    g.__aixNewsLoading = refresh(opts.disabled ?? []).finally(() => {
      g.__aixNewsLoading = undefined;
    });
  }
  return g.__aixNewsLoading;
}

/** Per-asset mention count and average sentiment over the last day. */
export function newsSignals(items: NewsItem[], since: number): Map<string, { mentions: number; sentiment: number }> {
  const m = new Map<string, { mentions: number; total: number }>();
  for (const it of items) {
    if (it.publishedAt < since) continue;
    for (const s of it.tickers) {
      const cur = m.get(s) ?? { mentions: 0, total: 0 };
      cur.mentions++;
      cur.total += it.sentiment;
      m.set(s, cur);
    }
  }
  return new Map([...m].map(([k, v]) => [k, { mentions: v.mentions, sentiment: v.total / v.mentions }]));
}
