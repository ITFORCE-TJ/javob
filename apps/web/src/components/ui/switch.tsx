'use client';

import { cn } from '@/lib/cn';

/** On/off switch with a visible label. Amber when on: it is about operators taking work. */
export function Switch({
  checked,
  onChange,
  label,
  text,
  disabled,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** Accessible name, e.g. "Принимает диалоги: Мадина". */
  label: string;
  /** Short visible text next to the switch (defaults to the label). */
  text?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="inline-flex min-h-[38px] cursor-pointer items-center gap-2 rounded-control text-[13px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ai/25 disabled:cursor-not-allowed disabled:opacity-60"
    >
      <span
        aria-hidden="true"
        className={cn(
          'relative inline-flex h-[22px] w-[38px] shrink-0 rounded-full border transition-colors',
          checked ? 'border-op bg-op' : 'border-line bg-hover',
        )}
      >
        <span
          className={cn(
            'absolute top-[2px] size-4 rounded-full bg-panel shadow-card transition-transform',
            checked ? 'translate-x-[18px]' : 'translate-x-[2px]',
          )}
        />
      </span>
      <span aria-hidden="true">{text ?? label}</span>
    </button>
  );
}
