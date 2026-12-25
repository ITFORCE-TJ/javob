# Javob

Multi-tenant SaaS where an AI answers a company's customers in Telegram, WhatsApp, Instagram
and Messenger from templates and a knowledge base, and hands the conversation to a human
operator when unsure. UI in Russian; customers write in Russian and Tajik.

## Repo

pnpm monorepo, Node 22, TypeScript 6 (strict).

- `apps/api` - NestJS 12: REST `/api/v1`, webhooks `/webhooks/*`, `/health`; same code runs the
  BullMQ worker (`src/worker.ts`). Prisma 7 + PostgreSQL 16 + pgvector, Redis.
- `apps/web` - Next.js 16 app router, React 19, Tailwind 4; UI kit in `src/components/ui`.
- `packages/shared` - enums, `NormalizedEvent`, queue names, error codes (build it first).

## Commands

```bash
pnpm install
pnpm db:up                          # docker compose: postgres+pgvector, redis, minio
cp apps/api/.env.example apps/api/.env && cp apps/web/.env.example apps/web/.env.local
# fill JWT_ACCESS_SECRET, JWT_REFRESH_SECRET, SECRETS_ENCRYPTION_KEY in apps/api/.env
pnpm --filter @javob/shared build
pnpm db:generate && pnpm db:deploy  # prisma client + migrations
pnpm dev                            # api :4000, web :3000
pnpm --filter @javob/api dev:worker # worker
pnpm lint && pnpm typecheck && pnpm test && pnpm build
pnpm --filter @javob/api test:e2e   # needs postgres + redis
pnpm --filter @javob/api ai:eval    # AI quality on apps/api/eval (real APIs if keys are set)
pnpm --filter @javob/api load-test  # webhooks at 50/s against a running API + worker (docs/operations.md)
pnpm --filter @javob/api pilot:onboard -- --file x.json  # pilot company from JSON via the API (docs/pilot.md)
pnpm --filter @javob/api pilot:report -- --tenant <id>   # daily pilot review (MVP numbers + conversations)
```

## Rules that matter most

- Tenant comes only from the JWT (or the resolved channel in workers); every query filters
  `tenant_id` and runs in `prisma.withTenant(...)`; RLS is on and the app connects as `javob_app`.
- Routes need an access token unless `@Public()`; use `@Auth()` and `@Roles()`.
- Webhook handlers only verify, store in `webhook_events`, enqueue and return 200. Before the tenant
  is known, use `WebhookEventsRepository` (SECURITY DEFINER functions), never raw table access.
- Channel secrets are stored encrypted, never logged or returned.
- Prices, terms and addresses in AI replies come only from templates or the knowledge base; the price
  guard in `ai/decide.ts` hands off any reply with a number not found there.
- AI providers come from `AiProviders` (`AI_PROVIDER` anthropic|fake|off, `EMBEDDINGS_PROVIDER`
  voyage|fake|off). Tests use fake; never call paid APIs from tests or CI.
- New env var -> `apps/api/src/config/env.ts` + `.env.example`.
- Migrations: `prisma migrate dev --create-only`, then remove the generated
  `DROP INDEX "kb_chunks_embedding_hnsw_idx"` before applying.
- Operators see only their own and unassigned conversations; nobody replies to a conversation
  assigned to someone else (`ASSIGNED_TO_OTHER`). Keep that in every new inbox endpoint.
- Plan limits live in `packages/shared/src/team.ts`; check them with `assertPlanAllows` before
  creating users or channels (before any call to Telegram/Meta).
- Never send customer text to Sentry or logs; `ops/sentry.ts` scrubs events.
- Branch + PR for every change after the initial commit; CI must be green.

## Skills (read the matching one before working)

- `.claude/skills/architecture-conventions` - module map, tenancy, conventions
- `.claude/skills/channel-adapter` - adding/changing Telegram, WhatsApp, Instagram, Messenger
- `.claude/skills/message-pipeline-ai` - queues, AI reply flow, RAG, handoff
- `.claude/skills/database-migrations` - Prisma workflow, hand-written SQL, RLS
- `.claude/skills/frontend-ui-kit` - Next.js structure, tokens, prototype screens
- `.claude/skills/testing-and-pr` - tests, CI, branches and PRs

## Roadmap

Week 1 base (auth, tenants, RLS, crypto, app shell, Docker/staging config) -> 2 pipeline + Telegram +
Inbox (done: webhooks, ingest/outbound workers, Telegram bot and Business, Socket.IO /ws) -> 3 AI layer
(done: knowledge base, templates, ai-reply worker with Claude + Voyage, drafts, handoff, eval set) ->
4 Meta channels (done: WhatsApp Embedded Signup, Instagram Login, Messenger page, Meta webhooks with
signature, delivery statuses, WhatsApp templates, HUMAN_AGENT window, Instagram token refresh) -> 5 polish
(done: assignment + round robin with Redis presence, notes, tags, contacts merge/export/deletion, plan
limits, analytics, team screen, Sentry, /metrics, alerts, backups, API rate limit, AI daily budget,
load test) -> 6 pilot (in PR: `pilot:onboard`, `pilot:report`, plan `pilot`, public /privacy and
/data-deletion, runbook docs/pilot.md). Details in README.md and docs/.
