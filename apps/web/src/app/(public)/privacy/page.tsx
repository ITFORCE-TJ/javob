import type { Metadata } from 'next';
import { ContactLine, LegalPage, LegalSection } from '@/components/legal/legal-page';
import { legalInfo } from '@/lib/legal';

export const metadata: Metadata = { title: 'Политика конфиденциальности' };
// Reads LEGAL_* from the server's environment at request time.
export const dynamic = 'force-dynamic';

export default function PrivacyPage() {
  const info = legalInfo();
  return (
    <LegalPage title="Политика конфиденциальности" info={info}>
      <p>
        Javob — сервис, в котором компании отвечают своим клиентам в Telegram, WhatsApp, Instagram и
        Messenger с помощью AI и операторов. Сервис предоставляет {info.entity}. Здесь описано,
        какие данные обрабатываются и как их удалить.
      </p>

      <LegalSection title="Чьи это данные">
        <p>
          Переписка клиента с компанией принадлежит этой компании. Javob обрабатывает её по
          поручению компании и только для того, чтобы компания могла отвечать клиенту. Мы не продаём
          данные и не используем их для рекламы.
        </p>
      </LegalSection>

      <LegalSection title="Какие данные хранятся">
        <ul className="list-disc pl-5">
          <li>
            Данные клиента из мессенджера: имя профиля, имя пользователя или номер телефона, если
            мессенджер их передаёт, и внутренний идентификатор чата.
          </li>
          <li>Сообщения клиента и ответы компании, время и статус доставки.</li>
          <li>
            Данные сотрудников компании: имя, email, роль, хеш пароля, журнал действий в сервисе.
          </li>
          <li>Документы и шаблоны, которые компания загрузила, чтобы AI отвечал по ним.</li>
        </ul>
      </LegalSection>

      <LegalSection title="Как работает AI">
        <p>
          Чтобы подготовить ответ, текст последних сообщений и подходящие фрагменты документов
          компании передаются поставщикам моделей: Anthropic (модели Claude) для ответа и Voyage AI
          для поиска по документам. Они получают только то, что нужно для одного ответа, и
          обрабатывают это по нашему запросу. Если AI не уверен, вопрос получает сотрудник компании.
        </p>
      </LegalSection>

      <LegalSection title="Сколько хранятся данные">
        <ul className="list-disc pl-5">
          <li>
            Переписка и карточки клиентов — пока компания пользуется сервисом или пока их не удалят.
          </li>
          <li>Технические копии входящих уведомлений мессенджеров — 30 дней.</li>
          <li>Резервные копии базы данных — до 14 дней, затем удаляются.</li>
        </ul>
      </LegalSection>

      <LegalSection title="Защита">
        <p>
          Данные каждой компании изолированы от других компаний на уровне базы данных. Ключи доступа
          к мессенджерам хранятся только в зашифрованном виде. Соединения защищены HTTPS. В системы
          мониторинга ошибок тексты сообщений не передаются.
        </p>
      </LegalSection>

      <LegalSection title="Удаление и вопросы">
        <p>
          Как удалить свои данные, описано на странице{' '}
          <a href="/data-deletion" className="font-medium underline">
            «Удаление данных»
          </a>
          . Вопросы о данных: <ContactLine info={info} />.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
