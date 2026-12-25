import { type MessengerPageOption, type MetaChannelsConfig } from '@javob/shared';
import type { Metadata } from 'next';
import { ConnectHeader, NotManagerNote } from '@/components/channels/connect-header';
import {
  META_ERRORS,
  MessengerPagePicker,
  MetaLoginButton,
  Notice,
  Steps,
} from '@/components/channels/meta-connect';
import { Card } from '@/components/ui/card';
import { ApiError } from '@/lib/api';
import { getMe } from '@/lib/me';
import { serverApi } from '@/lib/session';

export const metadata: Metadata = { title: 'Подключить Messenger' };

async function loadPages(selection: string): Promise<MessengerPageOption[] | null> {
  try {
    return await serverApi<MessengerPageOption[]>(
      `/channels/messenger/pages?selection=${encodeURIComponent(selection)}`,
    );
  } catch (error) {
    if (error instanceof ApiError) return null;
    throw error;
  }
}

export default async function ConnectMessengerPage({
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
  const selection = typeof params.selection === 'string' ? params.selection : null;
  let error = typeof params.error === 'string' ? params.error : null;
  const pages = selection && canManage ? await loadPages(selection) : null;
  if (selection && canManage && !pages) error = 'expired';

  return (
    <>
      <ConnectHeader
        title="Подключить Messenger"
        subtitle="Сообщения страницы Facebook приходят в Javob"
      />
      {!canManage && <NotManagerNote />}
      {error && <Notice tone="bad">{META_ERRORS[error] ?? META_ERRORS.meta}</Notice>}
      {pages && selection ? (
        <MessengerPagePicker selection={selection} pages={pages} />
      ) : config.messenger ? (
        <Card className="flex max-w-2xl flex-col gap-4 p-5">
          <Steps
            items={[
              'Войдите в Facebook под пользователем, который управляет страницей компании.',
              'Разрешите Javob показывать список страниц и отвечать на сообщения.',
              'Выберите страницу: её сообщения начнут приходить во входящие.',
            ]}
          />
          <MetaLoginButton
            provider="messenger"
            label="Войти через Facebook"
            disabled={!canManage}
          />
        </Card>
      ) : (
        <Notice tone="info">
          Messenger ещё не настроен на сервере Javob: нужны META_APP_ID и META_APP_SECRET.
        </Notice>
      )}
    </>
  );
}
