import type { ReactNode } from 'react';
import { Logo } from '@/components/logo';
import { Card } from '@/components/ui/card';

/** Centered card used by the signed-out pages. */
export function AuthCard({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
}) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-bg p-6">
      <Card className="flex w-full max-w-[400px] flex-col gap-6 p-8">
        <div className="flex items-center gap-2.5">
          <Logo />
          <span className="font-display text-lg font-bold">Javob</span>
        </div>
        <div className="flex flex-col gap-1">
          <h1 className="font-display text-2xl font-semibold">{title}</h1>
          <p className="text-[13.5px] text-muted">{subtitle}</p>
        </div>
        {children}
      </Card>
    </main>
  );
}
