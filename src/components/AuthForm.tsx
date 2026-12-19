'use client';

import { useState } from 'react';
import { SITE_NAME } from '@/lib/site';
import Link from 'next/link';
import { api } from '@/lib/client/api';
import { fmtGBP } from '@/lib/market/format';
import type { PublicUser } from '@/lib/core/types';
import { useAuth } from './providers/auth';
import { useMarket } from './providers/market';
import { useToast } from './providers/toast';
import { Button, Field, inputClass, Modal, Tabs } from './ui';

export function AuthForm({ mode, onMode, onDone }: { mode: 'login' | 'register'; onMode: (m: 'login' | 'register') => void; onDone?: () => void }) {
  const { setSession, refreshAccount } = useAuth();
  const { state } = useMarket();
  const toast = useToast();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [accept, setAccept] = useState(false);
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const start = state.settings.startingBalance;

  const forgot = async () => {
    setError(null);
    if (!email.trim()) return setError('Enter your email address first, then press “Forgot password?” again.');
    setBusy(true);
    try {
      await api('/api/auth/reset-password', { body: { email } });
      toast({ kind: 'success', title: 'Check your inbox', desc: `If an account exists for ${email.trim()}, a password-reset link is on its way.` });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send the reset email');
    } finally {
      setBusy(false);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (mode === 'register') {
      if (password !== confirm) return setError('Passwords do not match');
      if (!accept) return setError('Please confirm you understand the platform terms');
    }
    setBusy(true);
    try {
      const r =
        mode === 'register'
          ? await api<{ user: PublicUser }>('/api/auth/register', { body: { name, email, password, acceptTerms: accept } })
          : await api<{ user: PublicUser }>('/api/auth/login', { body: { email, password } });
      setSession(r.user);
      void refreshAccount();
      toast(
        mode === 'register'
          ? {
              kind: 'success',
              title: `Welcome, ${r.user.name}!`,
              desc: `${fmtGBP(start, 0)} in demo funds has been added to your account.${r.user.emailVerified === false ? ' We have also emailed you a link to confirm your address.' : ''}`,
            }
          : { kind: 'success', title: 'Logged in', desc: `Welcome back, ${r.user.name}.` },
      );
      onDone?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <Tabs
        className="mb-4"
        tabs={[
          { id: 'register', label: 'Create account' },
          { id: 'login', label: 'Log in' },
        ]}
        value={mode}
        onChange={(m) => {
          setError(null);
          onMode(m);
        }}
      />
      {mode === 'register' ? (
        <div className="mb-4 rounded-md border border-gold/30 bg-gold/10 px-3 py-2 text-xs text-gold">
          Sign up and get <strong>{fmtGBP(start, 0)} in demo funds</strong> to trade every AI model on the exchange.
        </div>
      ) : null}
      <form onSubmit={submit} className="space-y-3" noValidate>
        {mode === 'register' ? (
          <Field label="Display name" hint="Choose a nickname. Public ranking is optional.">
            <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} autoComplete="nickname" maxLength={32} required />
          </Field>
        ) : null}
        <Field label="Email">
          <input className={inputClass} type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
        </Field>
        <Field label="Password" hint={mode === 'register' ? 'At least 8 characters, including a letter and a number.' : undefined}>
          <div className="relative">
            <input
              className={`${inputClass} pr-16`}
              type={show ? 'text' : 'password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
              required
            />
            <button type="button" onClick={() => setShow((s) => !s)} className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-sub hover:text-ink">
              {show ? 'Hide' : 'Show'}
            </button>
          </div>
        </Field>
        {mode === 'register' ? (
          <>
            <Field label="Confirm password">
              <input
                className={inputClass}
                type={show ? 'text' : 'password'}
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                autoComplete="new-password"
                required
              />
            </Field>
            <label className="flex items-start gap-2 text-xs text-sub">
              <input type="checkbox" className="range-gold mt-0.5" checked={accept} onChange={(e) => setAccept(e.target.checked)} />
              <span>
                I understand this is a trading simulator: balances are virtual demo funds with no cash value, and prices are modelled from AI popularity. I
                agree to the{' '}
                <Link href="/terms" className="text-gold hover:underline" target="_blank">
                  terms and privacy notice
                </Link>
                .
              </span>
            </label>
          </>
        ) : null}
        {error ? (
          <div role="alert" className="rounded-md border border-down/40 bg-down/10 px-3 py-2 text-xs text-down">
            {error}
          </div>
        ) : null}
        <Button type="submit" className="w-full" disabled={busy}>
          {busy ? 'Please wait…' : mode === 'register' ? `Create account & get ${fmtGBP(start, 0)}` : 'Log in'}
        </Button>
        {mode === 'login' ? (
          <button type="button" onClick={forgot} disabled={busy} className="w-full text-center text-xs text-sub hover:text-gold">
            Forgot password?
          </button>
        ) : null}
      </form>
    </div>
  );
}

/** Registration / login window opened from anywhere via useAuth().openAuth(). */
export function AuthDialog() {
  const { authMode, openAuth, closeAuth } = useAuth();
  return (
    <Modal open={authMode !== null} onClose={closeAuth} title={authMode === 'login' ? `Log in to ${SITE_NAME}` : `Create your ${SITE_NAME} account`}>
      {authMode ? <AuthForm mode={authMode} onMode={openAuth} onDone={closeAuth} /> : null}
    </Modal>
  );
}
