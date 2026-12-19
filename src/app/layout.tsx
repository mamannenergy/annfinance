import type { Metadata, Viewport } from 'next';
import { AuthDialog } from '@/components/AuthForm';
import { AlertsWatcher, AnnouncementBar, CommandPalette, Footer, TickerTape } from '@/components/Chrome';
import { Header } from '@/components/Header';
import { Providers } from '@/components/providers';
import { SITE_NAME as SITE } from '@/lib/site';
import './globals.css';

export const metadata: Metadata = {
  title: { default: `${SITE} — Trade the AI revolution`, template: `%s · ${SITE}` },
  description:
    'A realistic trading simulator for every AI model and tool from 1958 to today, with live charts, an order book, news from top journals and virtual funds.',
  applicationName: SITE,
};

export const viewport: Viewport = {
  themeColor: '#0b0e11',
  colorScheme: 'dark',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en-GB">
      <body className="min-h-screen bg-base text-ink antialiased">
        <Providers>
          <a className="sr-only focus:not-sr-only focus:bg-gold focus:text-black" href="#content">
            Skip to content
          </a>
          <Header />
          <TickerTape />
          <AnnouncementBar />
          <main id="content" tabIndex={-1} className="min-h-[60vh]">
            {children}
          </main>
          <Footer />
          <AuthDialog />
          <CommandPalette />
          <AlertsWatcher />
        </Providers>
      </body>
    </html>
  );
}
