import { type ChannelItem, type ChannelType } from '@javob/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { ChannelStatusPill } from '@/components/channels/channel-status';
import { DisconnectButton } from '@/components/channels/disconnect-button';
import { PageHeader } from '@/components/page-header';
import { Card } from '@/components/ui/card';
import { Pill } from '@/components/ui/pill';
import { CHANNEL_COLORS, CHANNEL_NAMES } from '@/lib/inbox-format';
import { getMe } from '@/lib/me';
import { serverApi } from '@/lib/session';

export const metadata: Metadata = { title: 'Каналы' };

const catalog: { type: ChannelType; note: string; href: string }[] = [
  {
    type: 'telegram',
    note: 'Свой бот по токену или аккаунт компании через Telegram Business',
    href: '/channels/telegram',
  },
  {
    type: 'whatsapp',
    note: 'Номер WhatsApp Business через окно Meta (Embedded Signup)',
    href: '/channels/whatsapp',
  },
  {
    type: 'instagram',
    note: 'Профессиональный аккаунт через вход в Instagram',
    href: '/channels/instagram',
  },
  {
    type: 'messenger',
    note: 'Страница Facebook через вход в Facebook',
    href: '/channels/messenger',
  },
];

function ChannelMark({ type }: { type: ChannelType }) {
  return (
    <span
      aria-hidden="true"
      className="inline-flex size-9 shrink-0 items-center justify-center rounded-[10px] text-sm font-bold text-white"
      style={{ background: CHANNEL_COLORS[type] }}
    >
      {CHANNEL_NAMES[type][0]}
    </span>
  );
}

export default async function ChannelsPage() {
  const [me, channels] = await Promise.all([getMe(), serverApi<ChannelItem[]>('/channels')]);
  const canManage = me.user.role !== 'operator';
  const connected = channels.filter((c) => c.status !== 'disconnected');

  return (
    <>
      <PageHeader title="Каналы" subtitle="Подключите мессенджеры, в которых пишут ваши клиенты" />

      {channels.length > 0 && (
        <Card className="flex flex-col divide-y divide-line">
          {channels.map((channel) => (
            <div key={channel.id} className="flex flex-wrap items-center gap-4 px-5 py-4">
              <ChannelMark type={channel.type} />
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="truncate text-[14px] font-semibold">{channel.name}</span>
                <span className="text-[12.5px] text-muted">
                  {CHANNEL_NAMES[channel.type]} ·{' '}
                  {channel.mode === 'business'
                    ? 'Telegram Business'
                    : channel.mode === 'bot'
                      ? 'бот'
                      : 'Cloud API'}
                  {channel.lastError ? ` · ${channel.lastError}` : ''}
                </span>
              </div>
              <ChannelStatusPill status={channel.status} />
              {canManage && channel.status === 'error' && (
                <Link
                  href={catalog.find((c) => c.type === channel.type)?.href ?? '/channels'}
                  className="text-[13px] font-medium underline underline-offset-2"
                >
                  Переподключить
                </Link>
              )}
              {canManage && channel.status !== 'disconnected' && (
                <DisconnectButton id={channel.id} name={channel.name} />
              )}
            </div>
          ))}
        </Card>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {catalog.map((item) => {
          const count = connected.filter((c) => c.type === item.type).length;
          return (
            <Card key={item.type} className="flex flex-col gap-4 p-5">
              <div className="flex items-center justify-between">
                <ChannelMark type={item.type} />
                {count > 0 ? (
                  <Pill tone="ai" dot>
                    Подключено: {count}
                  </Pill>
                ) : (
                  <Pill>Не подключён</Pill>
                )}
              </div>
              <div className="flex flex-col gap-1">
                <h2 className="font-display text-base font-semibold">{CHANNEL_NAMES[item.type]}</h2>
                <p className="text-[13px] text-muted">{item.note}</p>
              </div>
              <Link
                href={item.href}
                className="mt-auto inline-flex min-h-[38px] items-center justify-center rounded-control border border-btn bg-btn px-3.5 text-[13px] font-medium text-btn-text hover:opacity-90"
              >
                {count > 0 ? 'Подключить ещё' : 'Подключить'}
              </Link>
            </Card>
          );
        })}
      </div>
    </>
  );
}
