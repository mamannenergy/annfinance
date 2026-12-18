/**
 * Builds public/data/news.json from the RSS/Atom feeds (run before every site build
 * and hourly by GitHub Actions). Never fails the build: if every feed is down it
 * keeps the previous file, or writes an empty one.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { getMarket } from '@/lib/core/market';
import { getNews } from '@/lib/server/news';
import { initJobRepo } from './init';

const OUT = path.join(process.cwd(), 'public', 'data', 'news.json');

async function main() {
  let disabled: string[] = [];
  try {
    initJobRepo({ required: false });
    disabled = (await getMarket()).state.settings.disabledNewsSources ?? [];
  } catch (e) {
    console.warn('Could not read market settings; using every news source.', e instanceof Error ? e.message : e);
  }
  const news = await getNews({ force: true, disabled });
  const ok = news.feeds.filter((f) => f.ok).length;
  mkdirSync(path.dirname(OUT), { recursive: true });
  if (!news.items.length) {
    try {
      const prev = JSON.parse(readFileSync(OUT, 'utf8')) as { items?: unknown[] };
      if (prev.items?.length) {
        console.log(`No feeds responded (${ok}/${news.feeds.length}); keeping the previous news.json.`);
        return;
      }
    } catch {
      // no previous file
    }
  }
  writeFileSync(OUT, JSON.stringify({ items: news.items, feeds: news.feeds, fetchedAt: news.fetchedAt }));
  console.log(`news.json: ${news.items.length} stories from ${ok}/${news.feeds.length} sources`);
}

main().catch((e) => {
  console.error('News build failed (site will build without fresh news):', e);
  try {
    mkdirSync(path.dirname(OUT), { recursive: true });
    readFileSync(OUT);
  } catch {
    writeFileSync(OUT, JSON.stringify({ items: [], feeds: [], fetchedAt: 0 }));
  }
});
