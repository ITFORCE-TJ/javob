import Link from 'next/link';
import type { ReactNode } from 'react';
import { Logo } from '@/components/logo';
import { formatLegalDate, type LegalInfo } from '@/lib/legal';

/** Public text page (privacy policy, data deletion): no sign-in, readable on a phone. */
export function LegalPage({
  title,
  info,
  children,
}: {
  title: string;
  info: LegalInfo;
  children: ReactNode;
}) {
  return (
    <main className="min-h-screen bg-bg px-5 py-10">
      <article className="mx-auto flex max-w-[720px] flex-col gap-5 text-[15px] leading-relaxed">
        <div className="flex items-center gap-2.5">
          <Logo />
          <span className="font-display text-lg font-bold">Javob</span>
        </div>
        <h1 className="font-display text-3xl font-semibold">{title}</h1>
        <p className="text-[13.5px] text-muted">Обновлено {formatLegalDate(info.updated)}</p>
        {children}
        <nav className="flex gap-4 border-t border-line pt-5 text-[13.5px] text-muted">
          <Link href="/privacy" className="hover:underline">
            Политика конфиденциальности
          </Link>
          <Link href="/data-deletion" className="hover:underline">
            Удаление данных
          </Link>
        </nav>
      </article>
    </main>
  );
}

export function LegalSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="font-display text-xl font-semibold">{title}</h2>
      {children}
    </section>
  );
}

export function ContactLine({ info }: { info: LegalInfo }) {
  return info.email ? (
    <a href={`mailto:${info.email}`} className="font-medium underline">
      {info.email}
    </a>
  ) : (
    <span>через компанию, с которой вы переписывались</span>
  );
}
