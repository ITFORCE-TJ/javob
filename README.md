# Javob

Платформа, где AI отвечает клиентам компании в Telegram, WhatsApp, Instagram и Messenger по
шаблонам и базе знаний и передаёт диалог живому оператору, когда не уверен. Мультиарендный
SaaS, интерфейс на русском, клиенты пишут на русском и таджикском.

> Рабочее название: Javob («ответ»).

## Стек

| Часть          | Технологии                                               |
| -------------- | -------------------------------------------------------- |
| API и воркер   | NestJS 12, TypeScript 6, Prisma 7, BullMQ (с недели 2)   |
| База           | PostgreSQL 16 + pgvector, Redis 7                        |
| Веб            | Next.js 16 (app router), React 19, Tailwind CSS 4        |
| AI             | Claude (`@anthropic-ai/sdk`), эмбеддинги Voyage voyage-4 |
| Общие типы     | `packages/shared`                                        |
| Инфраструктура | Docker Compose (Postgres, Redis, MinIO), GitHub Actions  |

## Структура

```
apps/
  api/        NestJS: REST /api/v1, вебхуки /webhooks/*, /health; src/worker.ts — воркер очередей
    prisma/   schema.prisma (18 таблиц) и миграции
  web/        Next.js: кабинет владельца и операторов, UI kit по прототипу
packages/
  shared/     enum'ы, NormalizedEvent, имена очередей, коды ошибок
.claude/skills/  инструкции для разработки с Claude Code
```

## Запуск локально

Нужны Node 22, pnpm 10 и Docker.

```bash
pnpm install
pnpm db:up                                   # Postgres+pgvector :5432, Redis :6379, MinIO :9000/:9001
cp apps/api/.env.example apps/api/.env      # впишите JWT_ACCESS_SECRET, JWT_REFRESH_SECRET,
                                             # SECRETS_ENCRYPTION_KEY (команда в файле)
cp apps/web/.env.example apps/web/.env.local
pnpm --filter @javob/shared build
pnpm db:generate
pnpm db:deploy                               # применить миграции
pnpm dev                                     # API http://localhost:4000, веб http://localhost:3000
pnpm --filter @javob/api dev:worker          # воркер (в отдельном терминале)
```

Проверка: `http://localhost:4000/health` и `http://localhost:4000/health/ready`
(показывает состояние Postgres и Redis), веб `http://localhost:3000/register` (создать компанию)
и `http://localhost:3000/login`.

API подключается к базе как роль `javob_app` (без прав владельца, к ней применяется Row Level
Security), миграции идут от владельца `javob` (`MIGRATION_DATABASE_URL`). Docker создаёт
`javob_app` при первом запуске тома. Если том Postgres создан до недели 1, один раз выполните
`pnpm db:app-role`.

## Вход и компании

- `POST /api/v1/auth/register` — новая компания и её владелец; `login`, `refresh` (токен
  меняется при каждом обновлении), `logout`, `GET me`, `change-password`.
- Роли: владелец (всё), администратор (добавляет и меняет операторов), оператор.
  `GET/POST/PATCH/DELETE /api/v1/users` — команда своей компании.
- Компания берётся только из токена. Каждый запрос к данным идёт через
  `prisma.withTenant(tenantId, tx => ...)`, а политики RLS не дают увидеть чужие строки даже
  при ошибке в коде. Тест: `apps/api/test/tenant-isolation.e2e.test.ts`.
- Веб хранит токены в httpOnly-cookie (JavaScript страницы их не видит), `src/proxy.ts`
  продлевает сессию до отрисовки страницы.

## Telegram и Inbox (неделя 2)

Как идёт сообщение: Telegram → `POST /webhooks/telegram/:channelId` (проверка
`X-Telegram-Bot-Api-Secret-Token`, запись в `webhook_events`, задача `ingest`, ответ 200) →
воркер создаёт клиента, диалог и сообщение → событие `message.created` по WebSocket (`/ws`) →
Inbox. Ответ оператора: `POST /api/v1/conversations/:id/messages` → очередь `outbound` → Telegram
(1 сообщение в секунду на чат, 25 в секунду на бота, при 429 повтор через `retry_after`).
Повторная доставка того же сообщения не создаёт дубль.

Два способа подключения (экран «Каналы → Telegram»):

- **Свой бот.** Токен от @BotFather → `getMe` → `setWebhook` на
  `<PUBLIC_API_URL>/webhooks/telegram/<id канала>` со случайным `secret_token`. Токен хранится
  зашифрованным. Telegram принимает вебхуки только по HTTPS, поэтому `PUBLIC_API_URL` должен
  быть публичным HTTPS-адресом API (локально: туннель, например
  `cloudflared tunnel --url http://localhost:4000`).
- **Telegram Business** (личный аккаунт компании через общий бот Javob). Нужны
  `TELEGRAM_SHARED_BOT_TOKEN`, `TELEGRAM_SHARED_BOT_USERNAME`, `TELEGRAM_SHARED_WEBHOOK_SECRET`
  и один раз `pnpm --filter @javob/api telegram:shared-webhook`. Владелец получает ссылку
  `t.me/<бот>?start=<токен>`, затем добавляет бота в Настройки → Telegram для бизнеса → Чат-боты.
  Ответить можно в течение 24 часов после последнего сообщения клиента.

Режим нового диалога задаётся на экране «AI и шаблоны» (по умолчанию «Черновик»). Если AI на
сервере выключен (`AI_PROVIDER=off`), диалоги приходят в режиме «Оператор».

Проверка на своём боте: создайте тестового бота в @BotFather, запустите туннель на порт 4000,
впишите его адрес в `PUBLIC_API_URL` в `apps/api/.env`, запустите `pnpm dev` и воркер,
подключите бота на экране «Каналы → Telegram» и напишите ему из Telegram.

## AI-ответы (неделя 3)

Как отвечает AI на сообщение клиента (`apps/api/src/ai/decide.ts`):

1. Слово для передачи («оператор», «жалоба», «живой человек», «одам», «шикоят» и слова компании) →
   диалог сразу уходит оператору.
2. Шаблон по ключевым словам → его текст уходит без модели. Цены, сроки и адреса пишите в шаблонах.
3. Поиск по базе знаний (pgvector, только документы своей компании). Ничего не найдено → оператор.
4. Claude отвечает строго в JSON (`reply`, `confidence`, `handoff`, `reason`, `language`,
   `sources`). Передача оператору, если модель сама просит, уверенность ниже порога компании (0,7),
   в ответе есть число, которого нет в базе и шаблонах, или модель два раза подряд не дала
   годного ответа. Ошибка или таймаут API: один повтор, потом оператор.

Режимы диалога: «AI» (ответ уходит сразу), «Черновик» (AI предлагает, оператор нажимает
«Отправить», «Изменить» или «Отклонить»), «Оператор» (AI молчит). При передаче клиент получает
фразу из настроек (в нерабочие часы другую), в Inbox появляется плашка «AI передал диалог».
Каждая попытка пишется в `ai_runs` (модель, токены, оценка стоимости, уверенность, источники),
месячные суммы в `usage_counters`. Журнал: `GET /api/v1/ai/runs`.

База знаний: файлы PDF (с текстом), DOCX, TXT, MD, CSV, HTML до 10 МБ, текст или адрес страницы.
Текст режется на куски по ~600 токенов, эмбеддинги считает очередь `kb-index`. Экран «База
знаний» показывает статус и позволяет проверить, что найдёт AI.

### Модель и ключи

| Что    | Выбор                                                                                    | Ключ                                      | Куда вписать                                   |
| ------ | ---------------------------------------------------------------------------------------- | ----------------------------------------- | ---------------------------------------------- |
| Ответы | Claude, по умолчанию `claude-opus-5-6` (компания может выбрать Sonnet 5.6 или Haiku 5.5) | https://platform.claude.com → API keys    | `AI_PROVIDER=anthropic`, `ANTHROPIC_API_KEY`   |
| Поиск  | Voyage `voyage-4` (1024 числа, мультиязычная)                                            | https://dashboard.voyageai.com → API keys | `EMBEDDINGS_PROVIDER=voyage`, `VOYAGE_API_KEY` |

Ключи пишутся в `apps/api/.env` (локально) или `deploy/staging/.env` (сервер), не в git. Без ключей
работают `AI_PROVIDER=fake` и `EMBEDDINGS_PROVIDER=fake`: заглушки для тестов и локального запуска,
не для настоящих клиентов. Порог похожести фрагментов: `KB_MIN_SCORE` (для Voyage по умолчанию
0,5; подбирается на тестовом наборе).

### Проверка качества

`apps/api/eval/dataset.json`: 60 вопросов на русском и таджикском к вымышленному мебельному магазину
(шаблоны, передача оператору, ответы по базе). Запуск после каждого изменения промпта:

```bash
pnpm --filter @javob/api ai:eval   # берёт провайдеров из apps/api/.env, печатает стоимость прогона
```

Готово, когда верно не меньше 70%, ни одного придуманного числа и ни одного неуверенного ответа,
отправленного клиенту.

## WhatsApp, Instagram, Messenger (неделя 4)

Все три канала идут через одно приложение Meta (тип Business). Пока Meta не проверила бизнес и
не одобрила права (App Review), приложение работает в режиме разработки: подключаются только
аккаунты людей, у которых есть роль в приложении (администратор, разработчик, тестировщик).

1. В `apps/api/.env` заполните `META_APP_ID`, `META_APP_SECRET`, `META_VERIFY_TOKEN`,
   `META_WA_CONFIG_ID`, `INSTAGRAM_APP_ID`, `INSTAGRAM_APP_SECRET`, `PUBLIC_WEB_URL` (откуда
   брать каждое значение, написано в `.env.example`). `PUBLIC_API_URL` должен быть публичным
   HTTPS-адресом (туннель или staging).
2. В приложении Meta укажите вебхуки (Verify token = `META_VERIFY_TOKEN`):
   - WhatsApp: `<PUBLIC_API_URL>/webhooks/meta/whatsapp`, поля `messages`,
     `message_template_status_update`;
   - Instagram: `<PUBLIC_API_URL>/webhooks/meta/instagram`, поля `messages`,
     `messaging_postbacks`, `messaging_seen`;
   - Messenger: `<PUBLIC_API_URL>/webhooks/meta/messenger`, поля `messages`,
     `messaging_postbacks`, `message_deliveries`, `message_reads`, `message_echoes`.
3. Адреса возврата после входа: `<PUBLIC_API_URL>/oauth/instagram/callback` (Instagram Login) и
   `<PUBLIC_API_URL>/oauth/facebook/callback` (Facebook Login for Business); домен веба в
   Allowed domains для JavaScript SDK (окно WhatsApp Embedded Signup).
4. В вебе: Каналы → WhatsApp / Instagram / Messenger → «Подключить».

Как это устроено: подпись `X-Hub-Signature-256` проверяется по сырому телу запроса; событие
сохраняется в `webhook_events` и уходит в очередь `ingest`, канал определяется по
`phone_number_id`, ID аккаунта Instagram или ID страницы. Статусы доставки двигают сообщение
вперёд (отправлено → доставлено → прочитано). WhatsApp после 24 часов принимает только
одобренный шаблон (шаблоны копируются из WhatsApp Manager, экран Inbox предлагает выбрать
шаблон). В Messenger и Instagram оператор может ответить до 7 дней с меткой HUMAN_AGENT, AI
отвечает только в первые 24 часа. Токен Instagram живёт 60 дней, очередь `maintenance`
продлевает его каждую ночь. Тесты идут против фейкового Graph API (`apps/api/test/meta-mock.ts`).

## Команда, клиенты, аналитика (неделя 5)

- **Назначение.** Команда → «Распределение»: общая очередь (по умолчанию) или по кругу между
  операторами в сети. По кругу диалог получает тот, у кого меньше открытых диалогов (не больше
  лимита на оператора), при равенстве тот, кто дольше ждал. Сотрудник может выключить «Принимает
  диалоги». Онлайн считается по открытому вебу (ключ в Redis, обновляется каждые 30 секунд).
  Очередь раздаётся при передаче от AI, при новом сообщении и раз в минуту (`maintenance`).
- **Кто что видит.** Оператор видит свои диалоги и общую очередь, но не чужие. Ответить в
  диалог, который ведёт другой сотрудник, нельзя (`ASSIGNED_TO_OTHER`): сначала «Взять»; владелец
  и администратор могут переназначить кого угодно.
- **Заметки** в чате видны только сотрудникам (таблица `conversation_notes`), AI их не читает.
- **Карточка клиента:** имя, телефон (для WhatsApp заполняется сам), язык, теги, заметки, все
  каналы и история диалогов, подсказка «похоже на этого клиента» (тот же телефон или имя) и
  объединение двух карточек. Владелец и администратор выгружают клиентов в CSV и удаляют клиента
  с перепиской по запросу; владелец может удалить всю компанию (Команда → «Данные компании»).
- **Тарифы.** Лимиты сотрудников, каналов и AI-ответов в месяц: `packages/shared/src/team.ts`
  (стартовые значения, цены и лимиты решает владелец). При 80% показывается предупреждение,
  при 100% AI-ответов AI только готовит черновики. Дневной лимит расхода AI на компанию:
  `AI_DAILY_BUDGET_USD` (после него AI передаёт вопросы операторам до завтра).
- **Аналитика:** диалоги, доля решённых AI без человека (клиент молчит 24 часа или диалог
  закрыт), время первого ответа (AI и операторов), передачи по причинам, каналы, операторы,
  вопросы без ответа. Оператор видит только свою работу.
- **Эксплуатация:** бэкапы (`deploy/backup/README.md`), Sentry, `/metrics`, алерты, лимит
  запросов к API и нагрузочный тест: `docs/operations.md`. Чек-лист безопасности перед пилотом:
  `docs/security-checklist.md`.

## Пилот (неделя 6)

Запуск сервера, ключи, проверки, онбординг компаний и ежедневный разбор: `docs/pilot.md`.

- `pilot:onboard` создаёт пилотную компанию из JSON (`docs/pilot/company.example.json`) через
  API: владелец и операторы со сгенерированными паролями, настройки AI и команды, шаблоны, база
  знаний (текст, сайты, файлы), тариф `pilot`. Повторный запуск добавляет только недостающее.
- `pilot:report` — ежедневный отчёт по компании: критерии MVP, цифры, надёжность и список
  диалогов для разбора (передачи оператору, ошибки и неуверенные ответы AI).
- Публичные страницы `/privacy` и `/data-deletion` для приложения Meta (`LEGAL_ENTITY_NAME`,
  `LEGAL_CONTACT_EMAIL` в окружении веба).

## Docker и staging

`apps/api/Dockerfile` (API, воркер и разовый запуск миграций), `apps/web/Dockerfile` (Next.js
standalone). Конфигурация staging на одном сервере с HTTPS через Caddy:
`deploy/staging/` (инструкция в `deploy/staging/README.md`). Пока не развёрнута.

## Команды

| Команда                                  | Что делает                                                |
| ---------------------------------------- | --------------------------------------------------------- |
| `pnpm dev`                               | API и веб в режиме разработки                             |
| `pnpm build`                             | сборка всех пакетов                                       |
| `pnpm lint` / `pnpm format`              | ESLint / Prettier                                         |
| `pnpm typecheck`                         | проверка типов                                            |
| `pnpm test`                              | unit-тесты (Vitest)                                       |
| `pnpm --filter @javob/api test:e2e`      | e2e-тесты API на реальных Postgres и Redis                |
| `pnpm db:migrate`                        | новая миграция (см. `.claude/skills/database-migrations`) |
| `pnpm db:deploy`                         | применить миграции                                        |
| `pnpm db:studio`                         | Prisma Studio                                             |
| `pnpm db:app-role`                       | создать роль `javob_app` в старом томе Postgres           |
| `pnpm --filter @javob/api ai:eval`       | проверка качества AI на тестовом наборе                   |
| `pnpm --filter @javob/api load-test`     | нагрузочный тест вебхуков (`docs/operations.md`)          |
| `pnpm --filter @javob/api pilot:onboard` | пилотная компания из JSON (`docs/pilot.md`)               |
| `pnpm --filter @javob/api pilot:report`  | ежедневный отчёт по пилоту (`docs/pilot.md`)              |

## План по неделям

| Неделя | Что                                                                                                                                           | Статус |
| ------ | --------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| 0      | Каркас: монорепо, Docker Compose, схема БД и миграция, health, CI, скилы                                                                      | готово |
| 1      | Регистрация компании, вход (JWT access+refresh, scrypt), роли, RLS, шифрование секретов, вход в кабинете, тест изоляции, Dockerfile и staging | готово |
| 2      | Конвейер сообщений (вебхуки → очереди), адаптер Telegram (бот и Business), WebSocket, Inbox                                                   | готово |
| 3      | AI: база знаний, RAG на pgvector, шаблоны, режимы ai/ai_draft/human, передача оператору, тестовый набор                                       | готово |
| 4      | WhatsApp (Embedded Signup), Instagram, Messenger, окно 24 часа                                                                                | готово |
| 5      | Назначение диалогов, карточка клиента, аналитика, бэкапы, мониторинг, нагрузочный тест                                                        | готово |
| 6      | Пилот с 3 компаниями: онбординг, ежедневный отчёт, страницы для Meta, инструкция запуска (`docs/pilot.md`)                                    | в PR   |

Задачи владельца, которые идут параллельно с кодом (не зависят от разработчиков): Meta
Business Portfolio и верификация бизнеса, приложение Meta, страницы политики
конфиденциальности и удаления данных, бот в @BotFather с Business Mode, домен с HTTPS для
вебхуков.

## Документы проекта

- План MVP: https://claude.ai/artifact/8Z9TEoUqYj2TEgJchf8K7V
- Функциональная спецификация: https://claude.ai/artifact/N7W2sqSTQbFvDcdCSU7rXE
- Прототип интерфейса: https://claude.ai/artifact/W81m76u3dprtXMRRpCTbyJ
- Этапы разработки и подключение API каналов: https://claude.ai/artifact/DA5mYWwhQZKAhSqnw25isr

## Правила

- Секреты только в `.env` (не коммитятся) и в секретах CI/сервера.
- Каждое изменение после первого коммита: ветка + pull request, CI зелёный.
- Подробности: `CLAUDE.md` и `.claude/skills/`.
