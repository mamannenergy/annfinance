'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { SITE_NAME } from '@/lib/site';
import { Suspense, useEffect, useState } from 'react';
import { AuthForm } from './AuthForm';
import { useAuth } from './providers/auth';

function Inner({ initial }: { initial: 'login' | 'register' }) {
  const [mode, setMode] = useState(initial);
  const { user } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const next = params.get('next');
  const dest = next && next.startsWith('/') && !next.startsWith('//') ? next : '/trade/CHATGPT';
  useEffect(() => {
    if (user) router.replace(dest);
  }, [user, router, dest]);
  return (
    <div className="mx-auto max-w-md px-4 py-12">
      <div className="rounded-lg border border-edge bg-raised p-6 shadow-xl">
        <h1 className="mb-4 text-xl font-bold">{mode === 'login' ? `Log in to ${SITE_NAME}` : `Create your ${SITE_NAME} account`}</h1>
        <AuthForm mode={mode} onMode={setMode} onDone={() => router.replace(dest)} />
      </div>
    </div>
  );
}

export function AuthPage({ initial }: { initial: 'login' | 'register' }) {
  return (
    <Suspense fallback={null}>
      <Inner initial={initial} />
    </Suspense>
  );
}
