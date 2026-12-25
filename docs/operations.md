# Operations: monitoring, alerts, backups, load test

What runs where, what to set on a server, and what the owner has to create outside the repo.

## Errors: Sentry

The API and the worker send errors to Sentry when `SENTRY_DSN` is set (`apps/api/src/ops/sentry.ts`).

- Sent: unhandled 5xx errors of the API, jobs that failed on their last attempt, failed maintenance
  steps, alerts (below).
- Not sent: request bodies, cookies, headers (except User-Agent), query strings, user data,
  breadcrumb payloads. The SDK's own collection is off (`dataCollection`) and `scrubEvent` removes
  the same fields again before an event leaves the server. Conversations never reach Sentry.
- To do (owner): create a Sentry organization and a Node.js project, copy its DSN into the
  server's `.env` as `SENTRY_DSN`. Errors of the web app are not reported yet.

## Metrics: GET /metrics

Prometheus text format, off (404) until `METRICS_TOKEN` is set; the scraper sends
`Authorization: Bearer <METRICS_TOKEN>`.

| Metric                         | Labels                                              | Meaning                                  |
| ------------------------------ | --------------------------------------------------- | ---------------------------------------- |
| `javob_queue_jobs`             | `queue`, `state` (waiting, active, delayed, failed) | BullMQ queue depth                       |
| `javob_outbound_messages_15m`  | `result` (sent, failed, pending_over_5m)            | outgoing messages in the last 15 minutes |
| `javob_webhook_events_pending` |                                                     | stored webhooks not processed yet        |
| `javob_channels`               | `status` (active, error)                            | channels by status                       |

Numbers across companies come from the SECURITY DEFINER function `ops_stats()` (counts only).

Example Prometheus alert rules if you run Prometheus/Grafana yourself:

```yaml
groups:
  - name: javob
    rules:
      - alert: JavobQueueBacklog
        expr: max by (queue) (javob_queue_jobs{state="waiting"}) > 100
        for: 5m
      - alert: JavobSendFailures
        expr: javob_outbound_messages_15m{result="failed"} / ignoring(result) (javob_outbound_messages_15m{result="sent"} + ignoring(result) javob_outbound_messages_15m{result="failed"}) > 0.05
        for: 5m
```

## Alerts without extra services

The worker checks every minute (`OpsService.checkAlerts`, maintenance queue) and reports each
problem at most once per 30 minutes to the log, to Sentry and, if `ALERT_TELEGRAM_BOT_TOKEN` and
`ALERT_TELEGRAM_CHAT_ID` are set, to a Telegram chat:

| Alert          | When (thresholds in env)                                                            |
| -------------- | ----------------------------------------------------------------------------------- |
| Queue backlog  | a queue has more than `ALERT_QUEUE_WAITING` (100) jobs waiting                      |
| Send failures  | more than `ALERT_SEND_FAILURE_SHARE` (5%) of at least 20 sends failed in 15 minutes |
| Stuck sends    | outgoing messages still pending after 5 minutes (worker down)                       |
| Channel errors | channels in `error` (expired token, Meta subscription lost)                         |

The backup job posts to the same chat when a backup fails.

To do (owner): create a bot in @BotFather (a separate one, not the customers' bot), add it to an
ops group, get the group's numeric id, put both into `.env`.

## API limits

- Authenticated API calls: `API_RATE_LIMIT_PER_MIN` per user per minute (120), then
  `429 RATE_LIMITED` with `Retry-After`. Webhooks, login and health are not counted (logins have
  their own limits).
- AI spending: `AI_DAILY_BUDGET_USD` per company per UTC day (10). Above it the AI hands new
  questions to operators with reason `budget`; templates still work.
- Plan limits: users, channels and AI replies per month (`packages/shared/src/team.ts`).

## Backups

`deploy/backup/README.md`: daily `pg_dump` with a check, optional encryption and off-site copy,
monthly restore test, restore procedure. Point-in-time recovery (WAL archiving) is the next step.

## Load test

`apps/api/src/scripts/load-test.ts` sends signed Telegram webhooks to a running API at a fixed
rate, waits for the worker and checks that every message is stored exactly once. It creates a
throwaway company (AI off) and deletes it afterwards. Never run it against a database with real
customers.

```bash
pnpm --filter @javob/api build
node apps/api/dist/main.js & node apps/api/dist/worker.js &
node apps/api/dist/scripts/load-test.js --rate 50 --seconds 600 --chats 500
```

Results on Dec 25, 2026 (one container: API + worker + Postgres 16 + Redis 7 on the same machine,
AI off): 30 000 messages at 50/s, none lost or duplicated, webhook p99 6.3 ms, ingest lag
max 0.05 s. Details: `docs/load-test-2026-12-25.md`.
