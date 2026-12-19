'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/client/api';
import { clsx, fmtGBP } from '@/lib/market/format';
import { SITE_NAME, brandParts } from '@/lib/site';
import { useAuth } from './providers/auth';
import { useToast } from './providers/toast';
import { Button } from './ui';

const NAV = [
  { href: '/markets', label: 'Markets' },
  { href: '/trade/', label: 'Trade', match: '/trade' },
  { href: '/news', label: 'News' },
  { href: '/models', label: 'AI Models' },
  { href: '/portfolio', label: 'Portfolio' },
  { href: '/leaderboard', label: 'Leaderboard' },
];

export function Logo() {
  const [lead, rest] = brandParts();
  return (
    <Link href="/" className="flex items-center gap-2" aria-label={`${SITE_NAME} home`}>
      <svg width="26" height="26" viewBox="0 0 32 32" aria-hidden>
        <path d="M16 2 28 9v14l-12 7L4 23V9z" fill="none" stroke="#f5b83d" strokeWidth="2.2" strokeLinejoin="round" />
        <path d="M10 21 16 9l6 12M12.4 16.8h7.2" fill="none" stroke="#f5b83d" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="16" cy="9" r="1.6" fill="#eaecef" />
        <circle cx="10" cy="21" r="1.6" fill="#eaecef" />
        <circle cx="22" cy="21" r="1.6" fill="#eaecef" />
      </svg>
      <span className="text-[17px] font-bold tracking-tight">
        <span className="text-gold">{lead}</span>
        <span className="text-ink">{rest}</span>
      </span>
    </Link>
  );
}

function UserMenu() {
  const { user, account, logout, refreshAccount } = useAuth();
  const toast = useToast();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);
  if (!user) return null;
  const reset = async () => {
    setOpen(false);
    if (!confirm('Reset your demo account? Open orders are cancelled, holdings are cleared and your balance returns to the starting amount.')) return;
    try {
      await api('/api/account/reset', { body: {} });
      await refreshAccount();
      toast({ kind: 'success', title: 'Demo account reset' });
    } catch (e) {
      toast({ kind: 'error', title: 'Reset failed', desc: e instanceof Error ? e.message : undefined });
    }
  };
  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-hover"
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-gold/20 text-xs font-bold text-gold">
          {user.name.slice(0, 1).toUpperCase()}
        </span>
        <span className="hidden text-sm text-ink lg:inline">{user.name}</span>
      </button>
      {open ? (
        <div role="menu" className="absolute right-0 top-full z-50 mt-1 w-60 rounded-md border border-edge bg-raised py-1 shadow-xl">
          <div className="border-b border-edge px-3 py-2">
            <div className="text-sm font-medium">{user.name}</div>
            <div className="truncate text-xs text-sub">{user.email}</div>
            {account ? <div className="num mt-1 text-xs text-sub">Equity {fmtGBP(account.equity)}</div> : null}
          </div>
          <MenuItem onClick={() => (setOpen(false), router.push('/portfolio'))}>Portfolio & history</MenuItem>
          <MenuItem onClick={reset}>Reset demo funds</MenuItem>
          {user.role === 'admin' ? <MenuItem onClick={() => (setOpen(false), router.push('/admin'))}>Admin console</MenuItem> : null}
          <MenuItem
            onClick={async () => {
              setOpen(false);
              await logout();
              toast({ kind: 'info', title: 'Logged out' });
              router.push('/');
            }}
          >
            Log out
          </MenuItem>
        </div>
      ) : null}
    </div>
  );
}

function MenuItem({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return (
    <button role="menuitem" onClick={onClick} className="block w-full px-3 py-2 text-left text-sm text-ink hover:bg-hover">
      {children}
    </button>
  );
}

export function Header() {
  const pathname = usePathname();
  const { user, loading, account, openAuth } = useAuth();
  const [mobile, setMobile] = useState(false);
  const nav = user?.role === 'admin' ? [...NAV, { href: '/admin', label: 'Admin' }] : NAV;
  const active = (n: { href: string; match?: string }) =>
    pathname === n.href || pathname.startsWith(n.match ?? `${n.href}/`) || (n.href !== '/' && pathname === n.href);
  return (
    <header className="sticky top-0 z-40 border-b border-edge/70 bg-[#0b0e11]/95 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-[1920px] items-center gap-1 px-2 md:gap-3 md:px-4">
        <Logo />
        <nav className="hidden items-center gap-0.5 lg:flex" aria-label="Main">
          {nav.map((n) => (
            <Link
              key={n.href}
              aria-current={active(n) ? 'page' : undefined}
              href={n.href}
              className={clsx('rounded px-2.5 py-1.5 text-sm font-medium transition', active(n) ? 'text-gold' : 'text-ink hover:text-gold')}
            >
              {n.label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <button
            onClick={() => window.dispatchEvent(new Event('aix:palette'))}
            className="flex min-h-10 min-w-10 items-center justify-center gap-2 rounded-md border border-edge p-2 text-xs text-sub hover:border-sub"
            aria-label="Search markets"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.5-3.5" />
            </svg>
            <span className="hidden xl:inline">Search models</span>
            <kbd className="hidden xl:block rounded bg-hover px-1 text-[10px]">Ctrl K</kbd>
          </button>
          {loading ? null : user ? (
            <>
              <Link href="/portfolio" className="hidden items-center gap-2 rounded-md bg-raised px-3 py-1.5 sm:flex" title="Total equity (demo funds)">
                <span className="rounded bg-gold/15 px-1.5 py-0.5 text-[10px] font-bold uppercase text-gold">Demo</span>
                <span className="num text-sm font-semibold">{account ? fmtGBP(account.equity) : '…'}</span>
              </Link>
              <UserMenu />
            </>
          ) : (
            <>
              <Button variant="ghost" className="max-[480px]:hidden px-3 py-1.5" onClick={() => openAuth('login')}>
                Log in
              </Button>
              <Button className="px-3 py-1.5" onClick={() => openAuth('register')}>
                Sign up
              </Button>
            </>
          )}
          <button className="rounded p-2 text-sub hover:bg-hover lg:hidden" onClick={() => setMobile((m) => !m)} aria-label="Menu" aria-expanded={mobile}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
              <path d="M4 6h16M4 12h16M4 18h16" />
            </svg>
          </button>
        </div>
      </div>
      {mobile ? (
        <nav className="border-t border-edge px-3 py-2 lg:hidden" aria-label="Mobile">
          {!user && (
            <button
              className="px-3 py-2 text-gold min-[481px]:hidden"
              onClick={() => {
                setMobile(false);
                openAuth('login');
              }}
            >
              Log in
            </button>
          )}
          {nav.map((n) => (
            <Link
              key={n.href}
              aria-current={active(n) ? 'page' : undefined}
              href={n.href}
              onClick={() => setMobile(false)}
              className={clsx('block rounded px-3 py-2 text-sm', active(n) ? 'text-gold' : 'text-ink')}
            >
              {n.label}
            </Link>
          ))}
        </nav>
      ) : null}
    </header>
  );
}
