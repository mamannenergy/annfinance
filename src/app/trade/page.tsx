'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { useMarket } from '@/components/providers/market';
import dynamic from 'next/dynamic';
const TradeView = dynamic(() => import('@/components/trade/TradeView').then((m) => m.TradeView));
import { useClientValue } from '@/components/preferences';

export default function TradeIndex() {
  const router = useRouter();
  const { ready, assets } = useMarket();
  const symbol = useClientValue(() => new URLSearchParams(location.search).get('symbol')?.toUpperCase() || localStorage.getItem('ann.last') || 'CHATGPT');
  const asset = assets.find((a) => a.symbol === symbol);
  useEffect(() => {
    if (ready && symbol !== null && !asset?.custom) router.replace(asset ? '/trade/' + asset.symbol + '/' : '/markets/');
  }, [ready, symbol, asset, router]);
  if (ready && asset?.custom) return <TradeView symbol={asset.symbol} />;
  return (
    <div className="mx-auto max-w-md px-4 py-24 text-center text-sm text-sub">
      Opening the trading terminal…{' '}
      <Link href="/trade/CHATGPT/" className="text-gold hover:underline">
        Continue
      </Link>
    </div>
  );
}
