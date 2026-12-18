export type NewsCategory = 'top' | 'models' | 'business' | 'research' | 'policy' | 'markets' | 'open-source' | 'products' | 'uk';

export const NEWS_CATEGORIES: { id: NewsCategory | 'all'; label: string }[] = [
  { id: 'all', label: 'All news' },
  { id: 'top', label: 'Top stories' },
  { id: 'models', label: 'Models & launches' },
  { id: 'business', label: 'Business & funding' },
  { id: 'markets', label: 'Markets & chips' },
  { id: 'policy', label: 'Policy & safety' },
  { id: 'research', label: 'Research' },
  { id: 'open-source', label: 'Open source' },
  { id: 'products', label: 'Products & apps' },
  { id: 'uk', label: 'UK' },
];

export interface NewsItem {
  id: string;
  title: string;
  link: string;
  source: string;
  feed: string;
  publishedAt: number;
  summary: string;
  image?: string;
  category: NewsCategory;
  /** -1 (bearish) … +1 (bullish) */
  sentiment: number;
  tickers: string[];
}

export interface NewsFeedStatus {
  id: string;
  name: string;
  ok: boolean;
  items: number;
  error?: string;
}
