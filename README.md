# Javob

Платформа, где AI отвечает клиентам компании в Telegram, WhatsApp, Instagram и Messenger по
шаблонам и базе знаний и передаёт диалог живому оператору, когда не уверен. Мультиарендный
SaaS, интерфейс на русском, клиенты пишут на русском и таджикском.

> Рабочее название: Javob («ответ»).

## Стек

| Часть          | Технологии                                              |
| -------------- | ------------------------------------------------------- |
| API и воркер   | NestJS 12, TypeScript 6, Prisma 7, BullMQ (с недели 2)  |
| База           | PostgreSQL 16 + pgvector, Redis 7                       |
| Веб            | Next.js 16 (app router), React 19, Tailwind CSS 4       |
| Общие типы     | `packages/shared`                                       |
| Инфраструктура | Docker Compose (Postgres, Redis, MinIO), GitHub Actions |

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
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env.local
pnpm --filter @javob/shared build
pnpm db:generate
pnpm db:deploy                               # применить миграции
pnpm dev                                     # API http://localhost:4000, веб http://localhost:3000
pnpm --filter @javob/api dev:worker          # воркер (в отдельном терминале)
```

Проверка: `http://localhost:4000/health` и `http://localhost:4000/health/ready`
(показывает состояние Postgres и Redis), веб `http://localhost:3000/inbox`.

## Команды

| Команда                             | Что делает                                                |
| ----------------------------------- | --------------------------------------------------------- |
| `pnpm dev`                          | API и веб в режиме разработки                             |
| `pnpm build`                        | сборка всех пакетов                                       |
| `pnpm lint` / `pnpm format`         | ESLint / Prettier                                         |
| `pnpm typecheck`                    | проверка типов                                            |
| `pnpm test`                         | unit-тесты (Vitest)                                       |
| `pnpm --filter @javob/api test:e2e` | e2e-тесты API на реальных Postgres и Redis                |
| `pnpm db:migrate`                   | новая миграция (см. `.claude/skills/database-migrations`) |
| `pnpm db:deploy`                    | применить миграции                                        |
| `pnpm db:studio`                    | Prisma Studio                                             |

## План по неделям

| Неделя | Что                                                                                                                                             | Статус |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| 0      | Каркас: монорепо, Docker Compose, схема БД и миграция, health, CI, скилы                                                                        | готово |
| 1      | Регистрация компании, вход (JWT access+refresh, argon2id), роли, RLS, шифрование секретов, каркас кабинета, тест изоляции, Dockerfile и staging | дальше |
| 2      | Конвейер сообщений (вебхуки → очереди), адаптер Telegram (бот и Business), WebSocket, Inbox                                                     |        |
| 3      | AI: база знаний, RAG на pgvector, шаблоны, режимы ai/ai_draft/human, передача оператору                                                         |        |
| 4      | WhatsApp (Embedded Signup), Instagram, Messenger, окно 24 часа                                                                                  |        |
| 5      | Назначение диалогов, карточка клиента, аналитика, бэкапы, мониторинг, нагрузочный тест                                                          |        |
| 6      | Пилот с 3 компаниями                                                                                                                            |        |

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
