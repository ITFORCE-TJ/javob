import Link from 'next/link';
import { PageHeader } from '@/components/page-header';

export function ConnectHeader({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <PageHeader
      title={title}
      subtitle={subtitle}
      actions={
        <Link
          href="/channels"
          className="text-[13px] font-medium text-muted underline underline-offset-2"
        >
          ← Все каналы
        </Link>
      }
    />
  );
}

export function NotManagerNote() {
  return (
    <p className="rounded-control bg-op-soft px-3 py-2 text-[13px] text-op-ink">
      Подключать каналы могут владелец и администраторы компании.
    </p>
  );
}
