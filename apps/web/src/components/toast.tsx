'use client';

import Link from 'next/link';
import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from 'react';
import { cn } from '@/lib/cn';

export interface ToastInput {
  text: string;
  /** Opens this page when the toast is clicked. */
  href?: string;
  tone?: 'neutral' | 'operator';
}

interface ToastItem extends ToastInput {
  id: number;
}

const ToastContext = createContext<(toast: ToastInput) => void>(() => undefined);

const LIFETIME_MS = 7_000;
const MAX_VISIBLE = 3;

/** In-app notifications: bottom-right stack, read out by screen readers, gone after 7 seconds. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: number) => {
    setItems((list) => list.filter((t) => t.id !== id));
  }, []);

  const show = useCallback(
    (toast: ToastInput) => {
      const id = Date.now() + Math.random();
      setItems((list) => [...list, { ...toast, id }].slice(-MAX_VISIBLE));
      window.setTimeout(() => dismiss(id), LIFETIME_MS);
    },
    [dismiss],
  );

  const value = useMemo(() => show, [show]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed inset-x-3 bottom-3 z-50 flex flex-col items-end gap-2 sm:left-auto sm:right-5 sm:bottom-5"
      >
        {items.map((toast) => (
          <div
            key={toast.id}
            className={cn(
              'pointer-events-auto flex w-full max-w-[360px] items-start gap-2 rounded-card border px-3.5 py-3 text-[13px] shadow-card',
              toast.tone === 'operator'
                ? 'border-op/40 bg-op-soft text-op-ink'
                : 'border-line bg-panel text-text',
            )}
          >
            {toast.href ? (
              <Link
                href={toast.href}
                onClick={() => dismiss(toast.id)}
                className="min-w-0 flex-1 font-medium underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ai/25"
              >
                {toast.text}
              </Link>
            ) : (
              <span className="min-w-0 flex-1 font-medium">{toast.text}</span>
            )}
            <button
              type="button"
              aria-label="Скрыть уведомление"
              onClick={() => dismiss(toast.id)}
              className="-my-1 -mr-1.5 inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-[8px] text-muted hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ai/25"
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): (toast: ToastInput) => void {
  return useContext(ToastContext);
}
