'use client';

import { type TelegramBusinessLink } from '@javob/shared';
import { useRouter } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { connectTelegramBot, createTelegramBusinessLink } from '@/app/(app)/channels/actions';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';

const ERRORS: Record<string, string> = {
  CHANNEL_TOKEN_INVALID: 'Telegram не принял токен. Скопируйте его из @BotFather ещё раз.',
  CHANNEL_API_ERROR:
    'Telegram не смог установить вебхук. Проверьте, что адрес API доступен по HTTPS.',
  CONFLICT: 'Этот бот уже подключён к другой компании в Javob.',
  VALIDATION_FAILED: 'Это не похоже на токен от @BotFather: он выглядит как 123456789:AAH…',
  FORBIDDEN: 'Подключать каналы могут владелец и администраторы.',
  NOT_CONFIGURED: 'Подключение через Telegram Business ещё не настроено на сервере.',
};

function Steps({ items }: { items: string[] }) {
  return (
    <ol className="flex list-decimal flex-col gap-1.5 pl-5 text-[13px] text-muted">
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ol>
  );
}

export function TelegramConnect({ canManage }: { canManage: boolean }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState<TelegramBusinessLink | null>(null);
  const [linkError, setLinkError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const token = String(new FormData(event.currentTarget).get('token') ?? '');
    setPending(true);
    setError(null);
    const result = await connectTelegramBot(token);
    setPending(false);
    if (!result.ok) return setError(ERRORS[result.error.code] ?? 'Не удалось подключить бота.');
    router.push('/channels');
  }

  async function getLink() {
    setLinkError(null);
    const result = await createTelegramBusinessLink();
    if (!result.ok) return setLinkError(ERRORS[result.error.code] ?? 'Не удалось получить ссылку.');
    setLink(result.data);
  }

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card className="flex flex-col gap-4 p-5">
        <div className="flex flex-col gap-1">
          <h2 className="font-display text-base font-semibold">Свой бот</h2>
          <p className="text-[13px] text-muted">
            Клиенты пишут боту компании, например @shop_bot. Подходит, если бот уже есть или его
            можно создать за пару минут.
          </p>
        </div>
        <Steps
          items={[
            'Откройте @BotFather в Telegram и отправьте /newbot (или выберите своего бота в /mybots).',
            'Скопируйте токен, который пришлёт BotFather.',
            'Вставьте его ниже: Javob проверит токен и начнёт принимать сообщения.',
          ]}
        />
        <form className="flex flex-col gap-3" onSubmit={onSubmit} noValidate>
          <Field
            label="Токен бота"
            name="token"
            autoComplete="off"
            spellCheck={false}
            placeholder="123456789:AAH…"
            required
            disabled={!canManage}
          />
          {error && (
            <p role="alert" className="rounded-control bg-bad-soft px-3 py-2 text-[13px] text-bad">
              {error}
            </p>
          )}
          <Button type="submit" variant="primary" disabled={pending || !canManage}>
            {pending ? 'Подключаем…' : 'Подключить бота'}
          </Button>
          <p className="text-xs text-muted">
            Токен хранится в зашифрованном виде и больше нигде не показывается.
          </p>
        </form>
      </Card>

      <Card className="flex flex-col gap-4 p-5">
        <div className="flex flex-col gap-1">
          <h2 className="font-display text-base font-semibold">
            Личный аккаунт (Telegram Business)
          </h2>
          <p className="text-[13px] text-muted">
            Клиенты пишут на обычный аккаунт компании, а ответы приходят от него же. Ответить можно
            в течение 24 часов после последнего сообщения клиента.
          </p>
        </div>
        <Steps
          items={[
            'Нажмите «Получить ссылку» и откройте её с телефона, где вошли в аккаунт компании.',
            'Бот подтвердит, что аккаунт связан с вашей компанией.',
            'В Telegram откройте Настройки → Telegram для бизнеса → Чат-боты, добавьте бота и разрешите ему отвечать.',
          ]}
        />
        {link ? (
          <div className="flex flex-col gap-2 rounded-control border border-line bg-panel-2 p-3">
            <a
              href={link.url}
              target="_blank"
              rel="noreferrer noopener"
              className="break-all text-[13px] font-medium underline underline-offset-2"
            >
              {link.url}
            </a>
            <span className="text-xs text-muted">
              Ссылка работает один раз, до{' '}
              {new Date(link.expiresAt).toLocaleTimeString('ru-RU', {
                hour: '2-digit',
                minute: '2-digit',
              })}
              .
            </span>
          </div>
        ) : (
          <Button variant="default" onClick={() => void getLink()} disabled={!canManage}>
            Получить ссылку
          </Button>
        )}
        {linkError && (
          <p role="alert" className="rounded-control bg-bad-soft px-3 py-2 text-[13px] text-bad">
            {linkError}
          </p>
        )}
      </Card>
    </div>
  );
}
