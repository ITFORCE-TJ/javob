'use client';

import { type ReactNode, useEffect, useId, useRef } from 'react';
import { Button } from './button';

/** Modal confirmation on the native <dialog>: focus stays inside, Esc cancels. */
export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  danger,
  busy,
  error,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  children: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  busy?: boolean;
  error?: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onCancel();
      }}
      className="m-auto w-[min(440px,calc(100vw-24px))] rounded-card border border-line bg-panel p-0 text-text shadow-card backdrop:bg-black/40"
    >
      {open && (
        <div className="flex flex-col gap-3 p-5">
          <h2 id={titleId} className="font-display text-lg font-semibold">
            {title}
          </h2>
          <div className="text-[13.5px] leading-relaxed text-muted">{children}</div>
          {error && (
            <p role="alert" className="text-[12.5px] text-bad">
              {error}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <Button variant="default" onClick={onCancel} disabled={busy}>
              Отмена
            </Button>
            <Button variant={danger ? 'danger' : 'primary'} onClick={onConfirm} disabled={busy}>
              {busy ? 'Подождите…' : confirmLabel}
            </Button>
          </div>
        </div>
      )}
    </dialog>
  );
}
