---
name: architecture-conventions
description: Javob architecture map, module boundaries, multi-tenancy rules and code conventions. Read before adding or moving any backend or shared code, creating a NestJS module, or when unsure where something belongs.
---

# Javob architecture and conventions

Javob is a multi-tenant SaaS: an AI answers a company's customers in Telegram, WhatsApp,
Instagram and Messenger from templates and a knowledge base, and hands the conversation to a
human operator when it is unsure. Languages: Russian and Tajik.

## Processes (one codebase, three processes)

| Process | Entry                    | Does                                                                          |
| ------- | ------------------------ | ----------------------------------------------------------------------------- |
| api     | `apps/api/src/main.ts`   | REST `/api/v1`, webhooks `/webhooks/*`, WebSocket `/ws`, `/health`            |
| worker  | `apps/api/src/worker.ts` | BullMQ consumers: `ingest`, `ai-reply`, `outbound`, `kb-index`, `maintenance` |
| web     | `apps/web`               | Next.js app for owners, admins and operators                                  |

Rule: **a webhook handler only verifies, stores the raw event in `webhook_events`, enqueues
`ingest` and returns 200.** Everything slow (LLM, sending, media) runs in the worker. Target
webhook latency is under 100 ms.

## Layout

```
apps/api/src/
  config/        env parsing (zod) -> inject with @Inject(ENV)
  prisma/        PrismaService (adapter-pg); tenant-scoped transactions land in week 1
  redis/         ioredis connection (REDIS token)
  common/        filters, guards, decorators shared by modules
  health/        /health, /health/ready
  <feature>/     one folder per NestJS module (planned below)
  generated/     Prisma client output - generated, never edit, gitignored
apps/web/src/    app router pages, components/ui (UI kit), lib (api client)
packages/shared/ enums, NormalizedEvent, queue names, error codes, health types
```

Done in week 1: `auth`, `users`, `crypto` (AES-256-GCM secrets), `audit` helper.
Done in week 2: `channels` (+ `channels/adapters/telegram`, `ChannelsCoreModule` shared by API and
worker), `webhooks` (+ `WebhookEventsModule`), `ingest`, `outbound`, `conversations` (also serves
messages), `queues` (BullMQ producers), `realtime` (publisher via Redis pub/sub + Socket.IO
gateway at `/ws`, single-use tickets), `worker/` (WorkerModule, processors, maintenance).
Done in week 3: `ai` (`AiProvidersModule` global: LLM + embeddings clients; `decide.ts` pure
decision; `AiReplyService` worker step; settings and runs API), `knowledge` (documents, extraction,
chunking, kb-index, vector search), `templates` (CRUD + keyword matching).
Done in week 5: `team` (PresenceService in Redis, AssignmentService round robin, plan limits),
`contacts` (cards, merge, CSV export, deletion), `company` (plan usage, team settings, company
deletion), `analytics` (summary SQL, reply times), `ops` (Sentry, /metrics, alerts),
`auth/api-rate-limit.guard.ts`; conversation notes live in `conversations`.

## Multi-tenancy (non-negotiable)

- Every table except `tenants` has `tenant_id`. Every query in request code filters by it.
- The tenant comes **only from the JWT** (or, in the worker, from the resolved channel). Never
  accept `tenantId` from a body, query or header.
- Postgres Row Level Security is on (week 1): request code runs inside
  `prisma.withTenant(tenantId, tx => ...)`, which does
  `SELECT set_config('app.tenant_id', $1, true)` in a transaction. Outside it the app role sees
  no tenant rows. Webhook receivers and the ingest worker, which do not know the tenant yet, use
  `WebhookEventsRepository` (narrow SECURITY DEFINER functions) and then `withTenant`.

## Auth (week 1)

- Every route needs `Authorization: Bearer <access JWT>` unless decorated `@Public()`
  (global `JwtAuthGuard`, which re-reads the user so role changes and removals apply at once).
- `@Roles('owner', 'admin')` for coarse checks (global `RolesGuard`); finer rules in a policy
  file (see `users/users.policy.ts`). Get the caller with `@Auth() auth: AuthContext`
  (`userId`, `tenantId`, `role`) and pass `auth.tenantId` to `withTenant`.
- Validate bodies with `new ZodValidationPipe(schema)` (zod is already a dependency).
- Write `writeAudit(tx, {...})` for security-relevant changes, inside the same transaction.
- Passwords: scrypt (`auth/password.ts`). Refresh tokens: JWT with `jti` = `refresh_tokens.id`,
  rotated on every refresh, SHA-256 stored, reuse after the 30 s leeway revokes all sessions.
- Channel secrets: `SecretsCryptoService.encryptJson(value, "channel:<id>")`, then store
  `ciphertext` in `channels.credentials` and `keyVersion` in `credentials_key_ver`.
- Every new tenant-owned table needs: `tenant_id` column + FK, an index starting with
  `tenant_id`, an RLS policy, and a line in the tenant-isolation e2e test.
- Knowledge search always filters `tenant_id` (one company's AI never sees another's documents).

## Inbox visibility and assignment (week 5)

- Operators see their own and unassigned conversations only (`ConversationsService.find`/`list`);
  owners and admins see all. A reply to a conversation assigned to someone else is refused with
  `ASSIGNED_TO_OTHER`; managers reassign, operators take only unassigned ones.
- Presence = Redis key `presence:u:<userId>` with a 90 s TTL, refreshed by the WebSocket gateway.
  Do not store "online" in the database.
- Round robin (`AssignmentService.autoAssign`) runs after a handoff, after a customer message in a
  waiting conversation and every minute (`round_robin_queue()`); one advisory lock per company.

## Conventions

- TypeScript strict, `noUncheckedIndexedAccess`. No `any` without a comment saying why.
- Shared types and enums live in `packages/shared`; enum values must match the Prisma enums.
- Errors: throw Nest HTTP exceptions or `new HttpException({ error: { code, message } }, status)`.
  The global `ApiExceptionFilter` turns everything into `{ "error": { "code", "message", "details" } }`.
  Add new codes to `ERROR_CODES` in `packages/shared/src/errors.ts`.
- Config: add every new env var to `apps/api/src/config/env.ts` **and** `.env.example`. Never
  read `process.env` elsewhere.
- Secrets (channel tokens, WhatsApp PIN, Instagram tokens) are stored only encrypted in
  `channels.credentials` and never logged or returned by the API.
- In `apps/api` do not use `import type` for classes injected by Nest (DI needs the runtime
  value). ESLint is configured accordingly.
- IDs are UUID v7 (`@default(uuid(7))`), timestamps `timestamptz` UTC.
- Russian UI copy; code, identifiers, commits and PR titles in English.
- No new runtime dependency without a reason in the PR description.

## Where the product decisions are

Docs made with the owner (claude.ai): MVP plan, functional spec, prototype, and the
"stages and channel API" doc (weeks 0-6, channel flows, DB schema, security checklist).
Links are in README.md. When code and these docs disagree, ask before changing behaviour.
