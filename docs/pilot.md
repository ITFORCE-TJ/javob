# Пилот с тремя компаниями (неделя 6)

Пилот длится 3 недели: неделя подготовки и две недели работы с компаниями. Критерии MVP из
документа этапов: AI сам закрывает не меньше 50% типовых вопросов, первый ответ быстрее
30 секунд, ни одно сообщение не потеряно. План для владельца (выбор компаний, метрики, риски):
https://claude.ai/artifact/KvfzpnRYRwe3udYNYGhxWe

Ниже то, что делается руками и командами. Шаги с пометкой «владелец» требуют аккаунтов,
денег или решений и в коде не делаются.

## 1. Сервер и домены (владелец)

1. Сервер Linux (Ubuntu 24.04), 4 vCPU, 8 ГБ RAM, 80 ГБ SSD: хватает на пилот (нагрузочный тест
   держал 50 сообщений в секунду на одной машине). Docker Engine 25+ с плагином compose.
2. Две A-записи DNS на IP сервера, например `app.javob.tj` (веб) и `api.javob.tj` (API и
   вебхуки).
3. Защита сервера (чек-лист безопасности, пункт 11):

   ```bash
   adduser deploy && usermod -aG docker,sudo deploy      # работать не под root
   # скопировать свой SSH-ключ в /home/deploy/.ssh/authorized_keys, затем:
   sudo sed -i 's/^#\?PasswordAuthentication .*/PasswordAuthentication no/; s/^#\?PermitRootLogin .*/PermitRootLogin no/' /etc/ssh/sshd_config
   sudo systemctl restart ssh
   sudo ufw default deny incoming && sudo ufw allow 22/tcp && sudo ufw allow 80,443/tcp && sudo ufw enable
   sudo apt install -y unattended-upgrades
   ```

   Docker публикует порты в обход ufw, поэтому в `deploy/staging/docker-compose.yml` наружу
   открыт только Caddy (80, 443); Postgres, Redis и MinIO доступны только внутри сети compose.

## 2. Ключи и аккаунты (владелец)

| Что                              | Где взять                                               | Переменная в `deploy/staging/.env`                   |
| -------------------------------- | ------------------------------------------------------- | ---------------------------------------------------- |
| Claude API                       | platform.claude.com → API keys, пополнить баланс        | `AI_PROVIDER=anthropic`, `ANTHROPIC_API_KEY`         |
| Voyage AI (поиск по базе знаний) | dashboard.voyageai.com → API keys                       | `EMBEDDINGS_PROVIDER=voyage`, `VOYAGE_API_KEY`       |
| Sentry (ошибки)                  | sentry.io → проект Node.js → Client Keys                | `SENTRY_DSN`                                         |
| Алерты в Telegram                | отдельный бот в @BotFather + группа для алертов         | `ALERT_TELEGRAM_BOT_TOKEN`, `ALERT_TELEGRAM_CHAT_ID` |
| Копии базы вне сервера           | любое S3-совместимое хранилище, бакет и ключи           | `BACKUP_PASSPHRASE`, `BACKUP_S3_*`                   |
| Telegram Business (по желанию)   | общий бот в @BotFather с Business Mode                  | `TELEGRAM_SHARED_BOT_*`                              |
| Приложение Meta                  | developers.facebook.com, тип Business, режим разработки | `META_*`, `INSTAGRAM_*`                              |
| Юрлицо и email для запросов      | компания, на которую оформлен сервис                    | `LEGAL_ENTITY_NAME`, `LEGAL_CONTACT_EMAIL`           |

Без ключей Claude и Voyage AI не отвечает и база знаний не загружается: онбординг остановится
на первом документе с ошибкой `NOT_CONFIGURED`.

Модель по умолчанию `claude-opus-5-6`. Для пилота с маленьким трафиком это нормально; если
расход выше ожидаемого, можно поставить компании `claude-haiku-5-5` в «AI и шаблоны» и сравнить
качество по ежедневному отчёту. Дневной потолок расхода на компанию: `AI_DAILY_BUDGET_USD`.

## 3. Запуск

```bash
git clone git@github.com:ITFORCE-TJ/javob.git && cd javob/deploy/staging
cp .env.example .env && chmod 600 .env     # заполнить все значения (команды в файле)
docker compose up -d --build
docker compose ps                          # migrate: exited (0); api, web: healthy
```

Если на сервере уже работает свой Caddy или nginx на портах 80 и 443, свой Caddy из Javob не
запускается: раздел «Behind an existing Caddy» в `deploy/staging/README.md` (переменная
`COMPOSE_FILE` в `.env` и блоки из `deploy/staging/Caddyfile.host`).

Проверка после запуска:

- [ ] `https://API_DOMAIN/health/ready` показывает database и redis `up`.
- [ ] `https://APP_DOMAIN/register` открывается, сертификат действителен.
- [ ] `https://APP_DOMAIN/privacy` и `https://APP_DOMAIN/data-deletion` открываются без входа,
      на них правильное юрлицо и email.
- [ ] Тестовая компания: регистрация, бот Telegram по токену, сообщение от себя доходит до
      «Входящих», AI отвечает или готовит черновик.
- [ ] Алерт приходит в чат: остановить воркер (`docker compose stop worker`), написать боту,
      через 5–6 минут пришло «Stuck sends»; запустить воркер обратно.
- [ ] Резервная копия: `docker compose exec backup /usr/local/bin/pg-backup.sh`, файл появился,
      копия ушла в S3 (если настроено). Проверка восстановления:
      `docker compose exec backup /usr/local/bin/pg-restore-check.sh`.
- [ ] Тот же алерт появился в Sentry (алерты уходят туда же, если задан `SENTRY_DSN`).

## 4. Meta (владелец, режим разработки)

1. В приложении Meta: App settings → Basic → Privacy Policy URL =
   `https://APP_DOMAIN/privacy`, User data deletion → Data deletion instructions URL =
   `https://APP_DOMAIN/data-deletion`.
2. Вебхуки и адреса возврата: README, раздел «WhatsApp, Instagram, Messenger».
3. App roles → Roles: добавить сотрудников пилотных компаний тестерами (каждый принимает
   приглашение в своём аккаунте Facebook). Пока App Review не одобрен, подключаются только они.
4. Верификация бизнеса и App Review идут параллельно; пилот на них не ждёт.

## 5. Онбординг пилотной компании

1. Собрать у компании: название, владелец и операторы (имя, email), прайс и частые вопросы
   (файл или текст), адрес и график, слова, после которых нужен человек.
2. Заполнить JSON по образцу `docs/pilot/company.example.json` (файлы прайса рядом с ним).
   Хранить эти файлы на сервере, не в репозитории: в них данные компании.
3. Запустить на сервере (папка с JSON монтируется в контейнер):

   ```bash
   cd javob/deploy/staging
   docker compose run --rm -v ~/pilot:/pilot api \
     node dist/scripts/pilot-onboard.js --file /pilot/shop.json --url http://api:4000
   ```

   Скрипт создаёт компанию через API (все проверки и журнал действий как в вебе), ставит тариф
   `pilot` (10 сотрудников, 4 канала, 5000 AI-ответов в месяц), печатает id компании и пароли.
   Пароли показываются один раз: передать лично, попросить сменить после первого входа.
   Повторный запуск с `--existing` и `OWNER_PASSWORD=...` только добавляет недостающее
   (шаблоны и документы по названию, сотрудников по email).

4. Вместе с владельцем компании в вебе: Каналы → подключить Telegram (токен бота или Business)
   и, если нужно, WhatsApp/Instagram/Messenger; «База знаний» — все документы «Готов»; «Проверить
   поиск» находит ответы на 5 частых вопросов.
5. Первые 2–3 дня режим `ai_draft` (AI готовит черновик, оператор нажимает «Отправить»). Когда
   оператор почти не правит черновики, переключить в «AI и шаблоны» режим по умолчанию на
   «AI отвечает сам».
6. Обучение операторов (30 минут): Inbox, «Взять», черновик, передача от AI, заметки, карточка
   клиента, переключатель «Принимает диалоги».

## 6. Ежедневный разбор

Каждое утро по каждой компании:

```bash
docker compose run --rm api node dist/scripts/pilot-report.js \
  --tenant <id компании> --tenant <id> --tenant <id> --days 1 > ~/pilot/report-$(date +%F).md
```

В отчёте: критерии MVP за период, цифры (диалоги, ответы AI, черновики, передачи по причинам,
расход), надёжность (необработанные вебхуки, зависшие и неотправленные сообщения) и список
диалогов для разбора: передачи оператору, ошибки AI и ответы с уверенностью ниже 0.75
(`--low-confidence`). Для каждого пункта решить: поправить шаблон, добавить в базу знаний,
изменить промпт или слова передачи, или ничего.

В отчёте есть тексты клиентов: хранить его только на сервере и удалять после разбора, либо
запускать с `--no-text`. Раз в неделю: `--days 7` для созвона с компанией.

## 7. Если что-то пошло не так

- Сообщения не доходят: `docker compose logs --since 30m api worker`, `/metrics`
  (`javob_webhook_events_pending`, `javob_queue_jobs`), статус канала в «Каналах».
- AI отвечает плохо или неверно: компании поставить режим `ai_draft` или `human`
  («AI и шаблоны»), разобрать отчёт, вернуть режим после правок.
- Откат версии: `git checkout <предыдущий коммит> && docker compose up -d --build`. Миграции
  только добавляющие, старый код работает с новой схемой.
- Компания уходит из пилота: владелец удаляет компанию (Команда → «Данные компании»), всё
  удаляется каскадом; из резервных копий данные уходят через `BACKUP_KEEP_DAYS` дней.

## Что не сделано и важно для пилота

- Фото и файлы от клиентов не скачиваются: в Inbox видно, что вложение было, но не само
  вложение. Если пилотная компания получает много фото (например, заказы по фото товара),
  это первое, что стоит доделать.
- Имена клиентов из Instagram и Messenger не подтягиваются (видно id), в Telegram и WhatsApp
  имена есть.
- Восстановление базы на любую минуту (WAL-архив) не настроено: копия раз в сутки.
- Ошибки веб-приложения в Sentry не отправляются, только API и воркер.
