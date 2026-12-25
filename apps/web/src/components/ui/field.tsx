import { useId, type InputHTMLAttributes } from 'react';
import { cn } from '@/lib/cn';

export interface FieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  hint?: string;
}

/** Labelled input. Always render a visible label: the prototype never relies on placeholders. */
export function Field({ label, hint, className, id, ...props }: FieldProps) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const hintId = hint ? `${inputId}-hint` : undefined;
  const invalid = props['aria-invalid'] === true || props['aria-invalid'] === 'true';
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={inputId} className="text-[13px] font-medium">
        {label}
      </label>
      <input
        id={inputId}
        className={cn(
          'h-10 rounded-control border border-line bg-panel px-3 text-[13.5px] text-text outline-none focus-visible:border-ai focus-visible:ring-2 focus-visible:ring-ai/25',
          invalid && 'border-bad',
          className,
        )}
        aria-describedby={hintId}
        {...props}
      />
      {hint && (
        <p id={hintId} className={cn('text-xs', invalid ? 'text-bad' : 'text-muted')}>
          {hint}
        </p>
      )}
    </div>
  );
}
