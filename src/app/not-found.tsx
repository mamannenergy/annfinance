'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
const TradeView = dynamic(() => import('@/components/trade/TradeView').then((m) => m.TradeView));

/**
 * GitHub Pages serves this page for any unknown address. Markets listed by an
 * admin after the last build have no page of their own, so /trade/SYMBOL/ is
 * rendered here in the browser.
 */
export default function NotFound() {
  const [path, setPath] = useState<string | null>(null);
  useEffect(() => {
    const t = setTimeout(() => setPath(window.location.pathname), 0);
    return () => clearTimeout(t);
  }, []);
  if (path === null) return <div className="min-h-[60vh]" />;
  const m = /^\/trade\/([A-Za-z0-9]{2,12})\/?$/.exec(path);
  if (m) return <TradeView symbol={m[1].toUpperCase()} />;
  return (
    <div className="mx-auto max-w-md px-4 py-24 text-center">
      <div className="text-5xl font-bold text-gold">404</div>
      <h1 className="mt-3 text-xl font-semibold">Page not found</h1>
      <p className="mt-2 text-sm text-sub">The page you were looking for doesn&apos;t exist.</p>
      <Link href="/markets/" className="mt-6 inline-block rounded-md bg-gold px-4 py-2 text-sm font-semibold text-black">
        Go to markets
      </Link>
    </div>
  );
}
