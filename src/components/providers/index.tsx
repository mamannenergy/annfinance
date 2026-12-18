'use client';

import { AuthProvider } from './auth';
import { MarketProvider } from './market';
import { ToastProvider } from './toast';

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ToastProvider>
      <MarketProvider>
        <AuthProvider>{children}</AuthProvider>
      </MarketProvider>
    </ToastProvider>
  );
}
