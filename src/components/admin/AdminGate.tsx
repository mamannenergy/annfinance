'use client';

import Link from 'next/link';
import { useState } from 'react';
import { api } from '@/lib/client/api';
import type { PublicUser } from '@/lib/core/types';
import { useAuth } from '../providers/auth';
import { useToast } from '../providers/toast';
import { Button, Spinner } from '../ui';
import { AdminConsole } from './AdminConsole';

function Message({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-md px-4 py-20 text-center">
      <h1 className="text-xl font-semibold">{title}</h1>
      <div className="mt-2 text-sm text-sub">{children}</div>
    </div>
  );
}

/** The console is shown only to admins; the database rules enforce the same thing. */
export function AdminGate() {
  const { user, loading, setSession } = useAuth();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  if (loading) {
    return (
      <div className="flex justify-center py-24">
        <Spinner />
      </div>
    );
  }
  if (!user) {
    return (
      <Message title="Admin access required">
        <p>Log in with an administrator account to continue.</p>
        <Link href="/login/?next=/admin/" className="mt-5 inline-block rounded-md bg-gold px-4 py-2 text-sm font-semibold text-black">
          Log in
        </Link>
      </Message>
    );
  }
  if (user.role !== 'admin') {
    return (
      <Message title="Admin access required">
        <p>Your account does not have admin rights.</p>
        <Link href="/" className="mt-5 inline-block rounded-md bg-gold px-4 py-2 text-sm font-semibold text-black">
          Back to the exchange
        </Link>
      </Message>
    );
  }
  if (user.emailVerified === false) {
    const resend = async () => {
      setBusy(true);
      try {
        await api('/api/auth/verify', { body: {} });
        toast({ kind: 'success', title: 'Email sent', desc: `Check ${user.email} for the link.` });
      } catch (e) {
        toast({ kind: 'error', title: 'Could not send the email', desc: e instanceof Error ? e.message : undefined });
      } finally {
        setBusy(false);
      }
    };
    const check = async () => {
      setBusy(true);
      try {
        const r = await api<{ user: PublicUser | null }>('/api/auth/refresh', { body: {} });
        setSession(r.user);
        if (!r.user?.emailVerified) toast({ kind: 'error', title: 'Not confirmed yet', desc: 'Open the link in the email first, then try again.' });
      } finally {
        setBusy(false);
      }
    };
    return (
      <Message title="Confirm your email address">
        <p>
          Admin tools unlock once <span className="text-ink">{user.email}</span> is confirmed. Open the link in the email we sent you, then press the button below.
        </p>
        <div className="mt-5 flex justify-center gap-2">
          <Button onClick={check} disabled={busy}>
            I&apos;ve confirmed it
          </Button>
          <Button variant="outline" onClick={resend} disabled={busy}>
            Send the email again
          </Button>
        </div>
      </Message>
    );
  }
  return <AdminConsole />;
}
