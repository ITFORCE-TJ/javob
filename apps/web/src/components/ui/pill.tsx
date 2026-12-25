import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

type Tone = 'neutral' | 'ai' | 'operator' | 'bad';

const tones: Record<Tone, string> = {
  neutral: 'bg-hover text-muted',
  ai: 'bg-ai-soft text-ai-ink',
  operator: 'bg-op-soft text-op-ink',
  bad: 'bg-bad-soft text-bad',
};

/** Status pill. Emerald means AI, amber means operator, everywhere in the product. */
export function Pill({
  tone = 'neutral',
  dot,
  children,
}: {
  tone?: Tone;
  dot?: boolean;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        'inline-flex h-[22px] items-center gap-[5px] whitespace-nowrap rounded-full px-2 text-[11.5px] font-semibold',
        tones[tone],
      )}
    >
      {dot && <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />}
      {children}
    </span>
  );
}
