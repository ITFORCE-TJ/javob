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

Planned modules (add them in this order, each with its own folder and module file):
`auth`, `tenants`, `users`, `crypto` (AES-256-GCM secrets), `channels` + `channels/adapters/*`,
`webhooks`, `ingest`, `conversations`, `messages`, `realtime` (Socket.IO gateway),
`templates`, `knowledge`, `ai`, `outbound`, `analytics`, `audit`.

## Multi-tenancy (non-negotiable)

- Every table except `tenants` has `tenant_id`. Every query in request code filters by it.
- The tenant comes **only from the JWT** (or, in the worker, from the resolved channel). Never
  accept `tenantId` from a body, query or header.
- Week 1 enables Postgres Row Level Security: request code runs inside
  `prisma.withTenant(tenantId, tx => ...)`, which does
  `SELECT set_config('app.tenant_id', $1, true)` in a transaction. Webhook receivers that do not
  know the tenant yet use a separate DB role that may only read `channels` and write
  `webhook_events`.
- Every new tenant-owned table needs: `tenant_id` column + FK, an index starting with
  `tenant_id`, an RLS policy, and a line in the tenant-isolation e2e test.
- Knowledge search always filters `tenant_id` (one company's AI never sees another's documents).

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
