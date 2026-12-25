import type { Metadata } from 'next';
import Link from 'next/link';
import { PageHeader } from '@/components/page-header';
import { Card } from '@/components/ui/card';
import { Pill } from '@/components/ui/pill';

export const metadata: Metadata = { title: 'Inbox' };

export default function InboxPage() {
  return (
    <>
      <PageHeader title="Inbox" subtitle="Все каналы в одной ленте" />
      <Card className="flex min-h-[560px] flex-col items-center justify-center gap-4 p-10 text-center">
        <div className="flex gap-2">
          <Pill tone="ai" dot>
            AI отвечает
          </Pill>
          <Pill tone="operator" dot>
            Ждёт оператора
          </Pill>
        </div>
        <h2 className="font-display text-xl font-semibold">Диалогов пока нет</h2>
        <p className="max-w-md text-[13.5px] text-muted">
          Подключите Telegram, WhatsApp, Instagram или Messenger, и сообщения клиентов появятся
          здесь.
        </p>
        <Link
          href="/channels"
          className="inline-flex min-h-[38px] items-center rounded-control border border-btn bg-btn px-3.5 text-[13px] font-medium text-btn-text hover:opacity-90"
        >
          Подключить канал
        </Link>
      </Card>
    </>
  );
}
