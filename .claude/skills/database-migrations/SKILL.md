---
name: database-migrations
description: How to change the Javob PostgreSQL schema safely with Prisma 7 - workflow, naming, hand-written SQL (pgvector, partial indexes, RLS), additive-only rule, seeds and tenant isolation. Use whenever you touch apps/api/prisma or write raw SQL.
---

# Database and migrations

Stack: PostgreSQL 16 + pgvector, Prisma 7 (`prisma-client` generator, output
`apps/api/src/generated/prisma`, driver adapter `@prisma/adapter-pg`). Config:
`apps/api/prisma.config.ts` (reads `DATABASE_URL`). Schema: `apps/api/prisma/schema.prisma`.

## Workflow

```bash
pnpm db:up                                   # docker compose: postgres, redis, minio
cd apps/api
# 1. edit prisma/schema.prisma
pnpm prisma migrate dev --create-only --name add_contact_email   # writes SQL, does not apply
# 2. read the generated SQL, fix it (see "Known drift" below), add hand-written parts
pnpm prisma migrate dev                      # applies it and regenerates the client
pnpm test:e2e                                # schema test must still pass
```

CI and servers run `pnpm db:deploy` (`prisma migrate deploy`). Never edit a migration that is
already on `main`; write a new one.

## Rules

- **Additive first** (safe rollback): add nullable column -> deploy code that writes it ->
  backfill -> make it required / drop the old one in a later migration.
- Names: tables and columns `snake_case` via `@@map` / `@map`; models and fields `camelCase`
  in Prisma. Enum values must match `packages/shared/src/enums.ts`.
- IDs `String @id @default(uuid(7)) @db.Uuid`; times `DateTime @db.Timestamptz(6)`.
- Every tenant-owned table: `tenantId` + relation to `Tenant` with `onDelete: Cascade`, an index
  starting with `tenant_id`, an RLS policy (from week 1), and an entry in the isolation test.
- Money and AI cost: `Decimal @db.Decimal(12, 6)`, never Float.
- Secrets: `Bytes` (AES-256-GCM ciphertext) + key version column.

## Hand-written SQL Prisma cannot express

Put it at the end of the migration file under a comment. Existing ones (init migration):

- `CREATE EXTENSION IF NOT EXISTS vector;` (first line of init)
- `conversations_channel_chat_open_key`: unique `(channel_id, external_chat_id) WHERE status <> 'closed'`
- `kb_chunks_embedding_hnsw_idx`: `USING hnsw (embedding vector_cosine_ops)` (recreated in
  `*_ai_layer` when the column became `vector(1024)` for Voyage voyage-4)

### Known drift (important)

`prisma migrate dev` does not know the HNSW index and will generate
`DROP INDEX "kb_chunks_embedding_hnsw_idx";` in the next migration. **Always create migrations
with `--create-only` and delete that line** (and any drop of other hand-written objects) before
applying. Check with:

```bash
pnpm prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script
```

The only expected output is that one DROP INDEX.

## Row Level Security (in place since week 1)

Migration `*_auth_rls` enabled RLS on `tenants` and every tenant-owned table with one policy:

```sql
ALTER TABLE "contacts" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "contacts"
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());
```

- `app_current_tenant()` = `NULLIF(current_setting('app.tenant_id', true), '')::uuid` (after a
  transaction-local `set_config` the setting reads back as `''`, hence NULLIF).
- Roles: migrations run as the table owner (`MIGRATION_DATABASE_URL`, `javob` locally). The API
  and worker connect as `javob_app` (`DATABASE_URL`): not owner, not superuser, no BYPASSRLS, so
  policies apply. RLS is ENABLEd, not FORCEd: the owner bypasses it, which migrations and
  SECURITY DEFINER helpers (e.g. `auth_login_candidates(email)` for login before the tenant is
  known) rely on. `ALTER DEFAULT PRIVILEGES` grants `javob_app` access to new tables.
- Request code: `prisma.withTenant(auth.tenantId, async (tx) => ...)` (sets `app.tenant_id` in a
  transaction). Outside it the app sees **no** tenant rows. Still filter `tenantId` in queries.
- A new tenant's id must be known before the insert: `uuidv7()` from `src/common/uuid7.ts`.

**Every new tenant-owned table** needs in its migration:
`ALTER TABLE ... ENABLE ROW LEVEL SECURITY;` + the `tenant_isolation` policy above, and its name
in `TENANT_TABLES` in `apps/api/test/tenant-isolation.e2e.test.ts` (the test fails otherwise).

`webhook_events.tenant_id` is NULL until the channel is resolved. Instead of a second DB role,
migration `*_webhooks` adds SECURITY DEFINER functions (`webhook_channel_by_id`,
`webhook_channel_by_external`, `webhook_event_insert|claim|finish`, `webhook_events_pending`,
`webhook_events_purge`) that return only what the receiver and the ingest worker need (never
credentials). Call them through `WebhookEventsRepository`. A function returning `void` must be
called with `$executeRaw` (`$queryRaw` cannot deserialize void).

Week 5 added two more for work across companies: `ops_stats(since)` (counts for /metrics and
alerts, no tenant data) and `round_robin_queue(limit)` (ids of conversations waiting in
round-robin companies).

Known gap: foreign keys are checked without RLS, so code must never take a related id (contact,
channel...) from a request without loading it inside `withTenant` first.

## Raw SQL

Use tagged `$queryRaw` / `$executeRaw` templates only (parameterized). Never
`$queryRawUnsafe` with user input. Always include `tenant_id` in the WHERE clause even with RLS.

## Retention

`webhook_events` older than 30 days are deleted by the `maintenance` queue.
