import { type MetaChannelsConfig } from '@javob/shared';
import type { Metadata } from 'next';
import { ConnectHeader, NotManagerNote } from '@/components/channels/connect-header';
import { Notice, WhatsAppConnect } from '@/components/channels/meta-connect';
import { getMe } from '@/lib/me';
import { serverApi } from '@/lib/session';

export const metadata: Metadata = { title: 'Подключить WhatsApp' };

export default async function ConnectWhatsAppPage() {
  const [me, config] = await Promise.all([
    getMe(),
    serverApi<MetaChannelsConfig>('/channels/meta/config'),
  ]);
  const canManage = me.user.role !== 'operator';
  return (
    <>
      <ConnectHeader
        title="Подключить WhatsApp"
        subtitle="Клиенты пишут на номер компании в WhatsApp, отвечают AI и операторы в Javob"
      />
      {!canManage && <NotManagerNote />}
      {config.whatsapp ? (
        <WhatsAppConnect config={config.whatsapp} canManage={canManage} />
      ) : (
        <Notice tone="info">
          WhatsApp ещё не настроен на сервере Javob: нужны META_APP_ID, META_APP_SECRET и
          META_WA_CONFIG_ID.
        </Notice>
      )}
    </>
  );
}
