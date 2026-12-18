import type { Metadata } from 'next';
import { CATALOG } from '@/lib/catalog/data';
import { TradeView } from '@/components/trade/TradeView';

type Props = { params: Promise<{ symbol: string }> };

// One page per catalogue market; admin-created listings open through the 404 fallback (src/app/not-found.tsx).
export const dynamicParams = false;

export function generateStaticParams() {
  return CATALOG.map((c) => ({ symbol: c.symbol }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { symbol } = await params;
  const s = decodeURIComponent(symbol).toUpperCase();
  const entry = CATALOG.find((c) => c.symbol === s);
  return { title: entry ? `${s}/GBP · ${entry.name}` : `${s}/GBP` };
}

export default async function TradePage({ params }: Props) {
  const { symbol } = await params;
  return <TradeView symbol={decodeURIComponent(symbol).toUpperCase()} />;
}
