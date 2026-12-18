'use client';

import { createContext, useCallback, useContext, useState } from 'react';

type Kind = 'success' | 'error' | 'info';
interface Toast {
  id: number;
  title: string;
  desc?: string;
  kind: Kind;
}

const ToastCtx = createContext<(t: Omit<Toast, 'id'>) => void>(() => undefined);

let seq = 0;

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((t: Omit<Toast, 'id'>) => {
    const id = ++seq;
    setToasts((xs) => [...xs.slice(-3), { ...t, id }]);
    setTimeout(() => setToasts((xs) => xs.filter((x) => x.id !== id)), t.kind === 'error' ? 7000 : 4500);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed bottom-4 right-4 z-[100] flex w-[340px] max-w-[calc(100vw-2rem)] flex-col gap-2" aria-live="polite">
        {toasts.map((t) => (
          <div
            key={t.id}
            role={t.kind === 'error' ? 'alert' : 'status'}
            className={`pointer-events-auto rounded-md border bg-raised px-4 py-3 shadow-xl shadow-black/40 ${
              t.kind === 'success' ? 'border-up/40' : t.kind === 'error' ? 'border-down/50' : 'border-edge'
            }`}
          >
            <div className={`text-sm font-semibold ${t.kind === 'success' ? 'text-up' : t.kind === 'error' ? 'text-down' : 'text-ink'}`}>{t.title}</div>
            {t.desc ? <div className="mt-0.5 text-xs text-sub">{t.desc}</div> : null}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export function useToast() {
  return useContext(ToastCtx);
}
