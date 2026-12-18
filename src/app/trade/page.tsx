'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

export default function TradeIndex() {
  const router = useRouter();
  useEffect(() => {
    router.replace('/trade/CHATGPT/');
  }, [router]);
  return (
    <div className="mx-auto max-w-md px-4 py-24 text-center text-sm text-sub">
      Opening the trading terminal… <Link href="/trade/CHATGPT/" className="text-gold hover:underline">Continue</Link>
    </div>
  );
}
