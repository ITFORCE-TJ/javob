import type { ButtonHTMLAttributes } from 'react';
import { cn } from '@/lib/cn';

type Variant = 'default' | 'primary' | 'ai' | 'ghost' | 'danger';

const variants: Record<Variant, string> = {
  default: 'border-line bg-panel text-text hover:bg-hover',
  primary: 'border-btn bg-btn text-btn-text hover:opacity-90',
  ai: 'border-ai bg-ai text-on-ai hover:opacity-90',
  ghost: 'border-transparent bg-transparent text-text hover:bg-hover',
  danger: 'border-bad bg-bad-soft text-bad hover:opacity-90',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  /** Square icon-only button; give it an aria-label. */
  icon?: boolean;
}

/** Button from the prototype: 38px tall, 10px radius, 13px medium text. */
export function Button({ variant = 'default', icon, className, type, ...props }: ButtonProps) {
  return (
    <button
      type={type ?? 'button'}
      className={cn(
        'inline-flex min-h-[38px] cursor-pointer items-center justify-center gap-[7px] whitespace-nowrap rounded-control border text-[13px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50',
        icon ? 'w-[38px] px-0' : 'px-3.5',
        variants[variant],
        className,
      )}
      {...props}
    />
  );
}
