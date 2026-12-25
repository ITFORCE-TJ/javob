import { useId, type TextareaHTMLAttributes } from 'react';
import { cn } from '@/lib/cn';

export interface TextAreaFieldProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label: string;
  hint?: string;
}

/** Labelled multi-line input, the textarea sibling of <Field>. */
export function TextAreaField({ label, hint, className, id, ...props }: TextAreaFieldProps) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const hintId = hint ? `${inputId}-hint` : undefined;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={inputId} className="text-[13px] font-medium">
        {label}
      </label>
      <textarea
        id={inputId}
        className={cn(
          'min-h-[84px] resize-y rounded-control border border-line bg-panel px-3 py-2 text-[13.5px] leading-relaxed text-text outline-none focus-visible:border-ai focus-visible:ring-2 focus-visible:ring-ai/25 disabled:cursor-not-allowed disabled:opacity-70',
          className,
        )}
        aria-describedby={hintId}
        {...props}
      />
      {hint && (
        <p id={hintId} className="text-xs text-muted">
          {hint}
        </p>
      )}
    </div>
  );
}
