import type { ChannelType } from '@javob/shared';
import type { Metadata } from 'next';
import { PageHeader } from '@/components/page-header';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Pill } from '@/components/ui/pill';

export const metadata: Metadata = { title: 'Каналы' };

const channels: { type: ChannelType; name: string; color: string; note: string; week: number }[] = [
  {
    type: 'telegram',
    name: 'Telegram',
    color: '#2AABEE',
    note: 'Свой бот по токену или личный аккаунт через Telegram Business',
    week: 2,
  },
  {
    type: 'whatsapp',
    name: 'WhatsApp',
    color: '#25D366',
    note: 'WhatsApp Business через Embedded Signup от Meta',
    week: 4,
  },
  {
    type: 'instagram',
    name: 'Instagram',
    color: '#E1306C',
    note: 'Профессиональный аккаунт через Instagram Login',
    week: 4,
  },
  {
    type: 'messenger',
    name: 'Messenger',
    color: '#0866FF',
    note: 'Страница Facebook через Facebook Login for Business',
    week: 4,
  },
];

export default function ChannelsPage() {
  return (
    <>
      <PageHeader title="Каналы" subtitle="Подключите мессенджеры, в которых пишут ваши клиенты" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {channels.map((channel) => (
          <Card key={channel.type} className="flex flex-col gap-4 p-5">
            <div className="flex items-center justify-between">
              <span
                aria-hidden="true"
                className="inline-flex size-9 items-center justify-center rounded-[10px] text-sm font-bold text-white"
                style={{ background: channel.color }}
              >
                {channel.name[0]}
              </span>
              <Pill>Не подключён</Pill>
            </div>
            <div className="flex flex-col gap-1">
              <h2 className="font-display text-base font-semibold">{channel.name}</h2>
              <p className="text-[13px] text-muted">{channel.note}</p>
            </div>
            <Button variant="primary" disabled className="mt-auto">
              Подключить (неделя {channel.week})
            </Button>
          </Card>
        ))}
      </div>
    </>
  );
}
