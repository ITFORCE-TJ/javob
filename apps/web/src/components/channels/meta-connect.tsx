'use client';

import { type MessengerPageOption, type MetaChannelsConfig } from '@javob/shared';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import {
  connectMessengerPage,
  connectWhatsApp,
  startMetaLogin,
} from '@/app/(app)/channels/actions';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';

/** Error codes of the API and of our OAuth callbacks (?error=...) in plain Russian. */
export const META_ERRORS: Record<string, string> = {
  CHANNEL_TOKEN_INVALID: 'Meta не приняла подключение. Пройдите его ещё раз с начала.',
  CHANNEL_API_ERROR: 'Meta ответила ошибкой. Попробуйте ещё раз через минуту.',
  CONFLICT: 'Этот аккаунт уже подключён к другой компании в Javob.',
  FORBIDDEN: 'Подключать каналы могут владелец и администраторы.',
  NOT_CONFIGURED: 'Этот канал ещё не настроен на сервере Javob.',
  NOT_FOUND: 'Выбор страницы устарел. Войдите через Facebook ещё раз.',
  expired: 'Вход занял слишком много времени или ссылка уже использована. Начните заново.',
  denied: 'Вход отменён: Javob не получил доступ.',
  token: 'Meta не выдала доступ. Начните подключение заново.',
  meta: 'Meta ответила ошибкой. Попробуйте ещё раз через минуту.',
  taken: 'Этот аккаунт уже подключён к другой компании в Javob.',
  no_pages: 'У этого входа нет страниц Facebook, которыми вы управляете.',
};

export function Steps({ items }: { items: string[] }) {
  return (
    <ol className="flex list-decimal flex-col gap-1.5 pl-5 text-[13px] text-muted">
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ol>
  );
}

export function Notice({
  tone,
  children,
}: {
  tone: 'ok' | 'bad' | 'info';
  children: React.ReactNode;
}) {
  const styles = {
    ok: 'bg-ai-soft text-ai-ink',
    bad: 'bg-bad-soft text-bad',
    info: 'bg-op-soft text-op-ink',
  } as const;
  return (
    <p
      role={tone === 'bad' ? 'alert' : 'status'}
      className={`rounded-control px-3 py-2 text-[13px] ${styles[tone]}`}
    >
      {children}
    </p>
  );
}

// --------------------------------------------------------------------------- WhatsApp

interface FacebookSdk {
  init(options: { appId: string; version: string; xfbml?: boolean }): void;
  login(
    callback: (response: { authResponse?: { code?: string } | null }) => void,
    options: Record<string, unknown>,
  ): void;
}
declare global {
  interface Window {
    FB?: FacebookSdk;
    fbAsyncInit?: () => void;
  }
}

function loadFacebookSdk(appId: string, version: string): Promise<FacebookSdk> {
  return new Promise((resolve, reject) => {
    if (window.FB) return resolve(window.FB);
    window.fbAsyncInit = () => {
      window.FB!.init({ appId, version, xfbml: false });
      resolve(window.FB!);
    };
    const script = document.createElement('script');
    script.src = 'https://connect.facebook.net/en_US/sdk.js';
    script.async = true;
    script.crossOrigin = 'anonymous';
    script.onerror = () => reject(new Error('sdk'));
    document.body.appendChild(script);
  });
}

/**
 * WhatsApp Embedded Signup (v4): Meta's window creates or picks the business account and number,
 * posts WA_EMBEDDED_SIGNUP with waba_id and phone_number_id to this page, and FB.login returns a
 * code that the API exchanges for the business token within 30 seconds.
 */
export function WhatsAppConnect({
  config,
  canManage,
}: {
  config: NonNullable<MetaChannelsConfig['whatsapp']>;
  canManage: boolean;
}) {
  const router = useRouter();
  const signup = useRef<{ wabaId?: string; phoneNumberId?: string }>({});
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    function onMessage(event: MessageEvent) {
      if (!/^https:\/\/([a-z0-9-]+\.)*facebook\.com$/.test(event.origin)) return;
      try {
        const data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
        if (data?.type !== 'WA_EMBEDDED_SIGNUP') return;
        if (data.event === 'FINISH' || data.event === 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING') {
          signup.current = {
            wabaId: data.data?.waba_id,
            phoneNumberId: data.data?.phone_number_id,
          };
        } else if (data.event === 'CANCEL') {
          setPending(false);
          setError('Подключение прервано в окне Meta. Можно начать заново.');
        }
      } catch {
        // Other messages from facebook.com are not ours.
      }
    }
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  async function start() {
    setError(null);
    setPending(true);
    let fb: FacebookSdk;
    try {
      fb = await loadFacebookSdk(config.appId, config.graphVersion);
    } catch {
      setPending(false);
      return setError(
        'Не удалось загрузить окно Meta. Проверьте, что facebook.com не заблокирован.',
      );
    }
    fb.login(
      (response) => {
        const code = response.authResponse?.code;
        const { wabaId, phoneNumberId } = signup.current;
        if (!code) {
          setPending(false);
          return setError('Вход в Meta не завершён.');
        }
        if (!wabaId || !phoneNumberId) {
          setPending(false);
          return setError('Meta не сообщила номер. Пройдите все шаги окна до конца.');
        }
        void connectWhatsApp({ code, wabaId, phoneNumberId }).then((result) => {
          setPending(false);
          if (!result.ok) return setError(META_ERRORS[result.error.code] ?? result.error.message);
          router.push('/channels');
        });
      },
      {
        config_id: config.configId,
        response_type: 'code',
        override_default_response_type: true,
        extras: { setup: {}, sessionInfoVersion: '3', version: 'v4' },
      },
    );
  }

  return (
    <Card className="flex max-w-2xl flex-col gap-4 p-5">
      <div className="flex flex-col gap-1">
        <h2 className="font-display text-base font-semibold">Номер WhatsApp Business</h2>
        <p className="text-[13px] text-muted">
          Откроется окно Meta: войдите в Facebook, выберите или создайте бизнес-аккаунт и номер,
          подтвердите номер кодом из SMS. Javob получит доступ только к сообщениям этого номера.
        </p>
      </div>
      <Steps
        items={[
          'Нажмите «Подключить WhatsApp» и пройдите все шаги в окне Meta.',
          'Номер не должен быть занят приложением WhatsApp на телефоне (или включите совместную работу, если Meta её предложит).',
          'После подключения добавьте способ оплаты в WhatsApp Manager: без него Meta не доставит платные сообщения.',
        ]}
      />
      {error && <Notice tone="bad">{error}</Notice>}
      <Button
        variant="primary"
        onClick={() => void start()}
        disabled={!canManage || pending}
        className="self-start"
      >
        {pending ? 'Подключаем…' : 'Подключить WhatsApp'}
      </Button>
    </Card>
  );
}

// --------------------------------------------------------------------------- Instagram / Messenger

/** Gets a fresh login address from the API and leaves for Instagram / Facebook in the same tab. */
export function MetaLoginButton({
  provider,
  label,
  disabled,
}: {
  provider: 'instagram' | 'messenger';
  label: string;
  disabled?: boolean;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function go() {
    setPending(true);
    setError(null);
    const result = await startMetaLogin(provider);
    if (!result.ok) {
      setPending(false);
      return setError(META_ERRORS[result.error.code] ?? result.error.message);
    }
    window.location.assign(result.data.url);
  }

  return (
    <div className="flex flex-col gap-2">
      {error && <Notice tone="bad">{error}</Notice>}
      <Button
        variant="primary"
        onClick={() => void go()}
        disabled={disabled || pending}
        className="self-start"
      >
        {pending ? 'Открываем…' : label}
      </Button>
    </div>
  );
}

export function MessengerPagePicker({
  selection,
  pages,
}: {
  selection: string;
  pages: MessengerPageOption[];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function pick(pageId: string) {
    setBusy(pageId);
    setError(null);
    const result = await connectMessengerPage(selection, pageId);
    setBusy(null);
    if (!result.ok) return setError(META_ERRORS[result.error.code] ?? result.error.message);
    router.push('/channels');
  }

  return (
    <Card className="flex max-w-2xl flex-col gap-3 p-5">
      <h2 className="font-display text-base font-semibold">Какую страницу подключить?</h2>
      {error && <Notice tone="bad">{error}</Notice>}
      <ul className="flex flex-col divide-y divide-line">
        {pages.map((page) => (
          <li key={page.id} className="flex items-center gap-3 py-3">
            <span className="flex-1 text-[14px] font-medium">{page.name}</span>
            {page.connected ? (
              <span className="text-[12.5px] text-muted">Уже подключена</span>
            ) : (
              <Button variant="primary" disabled={busy !== null} onClick={() => void pick(page.id)}>
                {busy === page.id ? 'Подключаем…' : 'Подключить'}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}
