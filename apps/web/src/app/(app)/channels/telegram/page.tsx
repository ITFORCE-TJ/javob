import type { Metadata } from 'next';
import Link from 'next/link';
import { TelegramConnect } from '@/components/channels/telegram-connect';
import { PageHeader } from '@/components/page-header';
import { getMe } from '@/lib/me';

export const metadata: Metadata = { title: 'Подключить Telegram' };

export default async function ConnectTelegramPage() {
  const me = await getMe();
  const canManage = me.user.role !== 'operator';
  return (
    <>
      <PageHeader
        title="Подключить Telegram"
        subtitle="Выберите, куда пишут ваши клиенты: боту компании или на её аккаунт"
        actions={
          <Link
            href="/channels"
            className="text-[13px] font-medium text-muted underline underline-offset-2"
          >
            ← Все каналы
          </Link>
        }
      />
      {!canManage && (
        <p className="rounded-control bg-op-soft px-3 py-2 text-[13px] text-op-ink">
          Подключать каналы могут владелец и администраторы компании.
        </p>
      )}
      <TelegramConnect canManage={canManage} />
    </>
  );
}
