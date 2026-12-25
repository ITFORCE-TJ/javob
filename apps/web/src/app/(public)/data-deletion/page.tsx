import type { Metadata } from 'next';
import { ContactLine, LegalPage, LegalSection } from '@/components/legal/legal-page';
import { legalInfo } from '@/lib/legal';

export const metadata: Metadata = { title: 'Удаление данных' };
// Reads LEGAL_* from the server's environment at request time.
export const dynamic = 'force-dynamic';

/** Data deletion instructions: the URL goes into the Meta app (App settings → Basic). */
export default function DataDeletionPage() {
  const info = legalInfo();
  return (
    <LegalPage title="Удаление данных" info={info}>
      <p>
        Если вы писали компании в Telegram, WhatsApp, Instagram или Messenger, а компания отвечает
        через Javob, вы можете попросить удалить вашу переписку и данные профиля.
      </p>

      <LegalSection title="Если вы клиент компании">
        <ol className="list-decimal pl-5">
          <li>
            Напишите компании, которой писали, или нам: <ContactLine info={info} />.
          </li>
          <li>
            Укажите мессенджер, название компании и имя пользователя или номер телефона, с которого
            писали. Не присылайте пароли и документы.
          </li>
          <li>
            Владелец или администратор компании удаляет вашу карточку в разделе «Входящие» →
            карточка клиента → «Удалить клиента и переписку». Вместе с карточкой удаляются все ваши
            сообщения во всех каналах.
          </li>
          <li>
            Удаление выполняется в течение 30 дней после запроса. Из резервных копий данные исчезают
            не позже чем через 14 дней после удаления.
          </li>
        </ol>
      </LegalSection>

      <LegalSection title="Если вы владелец компании">
        <p>
          Владелец удаляет компанию целиком в разделе «Команда» → «Удалить компанию». Удаляются
          сотрудники, подключённые каналы, клиенты, переписка, документы и шаблоны. Отдельного
          клиента удаляет владелец или администратор.
        </p>
      </LegalSection>

      <LegalSection title="Facebook и Instagram">
        <p>
          Отключить доступ компании к вашей странице или аккаунту можно в настройках Facebook или
          Instagram, в разделе приложений и сайтов. Переписка, которая уже сохранена в Javob,
          удаляется по запросу, как описано выше.
        </p>
      </LegalSection>

      <LegalSection title="Data deletion (English)">
        <p>
          To delete your conversation and profile data, contact the business you messaged or{' '}
          <ContactLine info={info} /> with the messenger, the business name and your username or
          phone number. The business deletes the contact with all its messages in Javob within 30
          days; backups expire within 14 days after that. A business owner can delete the whole
          company account under Team → Delete company.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
