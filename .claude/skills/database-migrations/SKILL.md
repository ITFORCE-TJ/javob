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
- `kb_chunks_embedding_hnsw_idx`: `USING hnsw (embedding vector_cosine_ops)`

### Known drift (important)

`prisma migrate dev` does not know the HNSW index and will generate
`DROP INDEX "kb_chunks_embedding_hnsw_idx";` in the next migration. **Always create migrations
with `--create-only` and delete that line** (and any drop of other hand-written objects) before
applying. Check with:

```bash
pnpm prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script
```

The only expected output is that one DROP INDEX.

## Row Level Security (week 1 pattern)

```sql
ALTER TABLE "contacts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "contacts" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "contacts"
  USING (tenant_id = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::uuid);
```

The app connects as a non-owner role (`javob_app`) so policies apply; migrations run as the
owner. Request code sets the tenant per transaction:

```ts
await prisma.$transaction(async (tx) => {
  await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenantId}, true)`;
  return handler(tx);
});
```

`webhook_events.tenant_id` is nullable (unknown at receive time); its policy allows inserts with
null tenant for the webhook role only.

## Raw SQL

Use tagged `$queryRaw` / `$executeRaw` templates only (parameterized). Never
`$queryRawUnsafe` with user input. Always include `tenant_id` in the WHERE clause even with RLS.

## Retention

`webhook_events` older than 30 days are deleted by the `maintenance` queue.
