import { type MetaChannelsConfig } from '@javob/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { ConnectHeader, NotManagerNote } from '@/components/channels/connect-header';
import { META_ERRORS, MetaLoginButton, Notice, Steps } from '@/components/channels/meta-connect';
import { Card } from '@/components/ui/card';
import { getMe } from '@/lib/me';
import { serverApi } from '@/lib/session';

export const metadata: Metadata = { title: 'Подключить Instagram' };

export default async function ConnectInstagramPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [me, config, params] = await Promise.all([
    getMe(),
    serverApi<MetaChannelsConfig>('/channels/meta/config'),
    searchParams,
  ]);
  const canManage = me.user.role !== 'operator';
  const error = typeof params.error === 'string' ? params.error : null;
  const connected = typeof params.connected === 'string';

  return (
    <>
      <ConnectHeader
        title="Подключить Instagram"
        subtitle="Сообщения в Direct профессионального аккаунта приходят в Javob"
      />
      {!canManage && <NotManagerNote />}
      {connected && (
        <Notice tone="ok">
          Instagram подключён. Новые сообщения в Direct появятся во{' '}
          <Link href="/inbox" className="underline underline-offset-2">
            входящих
          </Link>
          .
        </Notice>
      )}
      {error && <Notice tone="bad">{META_ERRORS[error] ?? META_ERRORS.meta}</Notice>}
      {config.instagram ? (
        <Card className="flex max-w-2xl flex-col gap-4 p-5">
          <Steps
            items={[
              'Аккаунт Instagram должен быть профессиональным (бизнес или автор).',
              'В приложении Instagram: Настройки → Сообщения и ответы на истории → Инструменты для сообщений → включите «Доступ к сообщениям».',
              'Нажмите кнопку ниже, войдите в Instagram и разрешите Javob доступ к сообщениям.',
            ]}
          />
          <MetaLoginButton
            provider="instagram"
            label="Войти через Instagram"
            disabled={!canManage}
          />
        </Card>
      ) : (
        <Notice tone="info">
          Instagram ещё не настроен на сервере Javob: нужны INSTAGRAM_APP_ID и INSTAGRAM_APP_SECRET.
        </Notice>
      )}
    </>
  );
}
