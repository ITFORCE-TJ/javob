---
name: testing-and-pr
description: How to test Javob changes (unit, e2e with Postgres and Redis, eval set) and the branch, commit and pull request workflow including CI. Use before committing, opening a PR, or when CI fails.
---

# Testing and PR workflow

## Commands (repo root)

```bash
pnpm install
pnpm db:up                         # postgres+pgvector, redis, minio (docker compose)
pnpm --filter @javob/shared build  # shared package must be built before api/web
pnpm db:generate && pnpm db:deploy # prisma client + migrations
pnpm lint && pnpm typecheck && pnpm test
pnpm --filter @javob/api test:e2e  # needs postgres + redis
pnpm build
pnpm format                        # prettier --write
```

CI (`.github/workflows/ci.yml`) runs exactly this on every PR and on `main`: format check,
lint, typecheck, unit tests, migrations, e2e, build. A PR merges only with CI green.

## What to test

| Layer                           | Tool                               | Where                               |
| ------------------------------- | ---------------------------------- | ----------------------------------- |
| Pure logic, services with fakes | Vitest                             | `src/**/*.test.ts` next to the code |
| HTTP + DB + Redis               | Vitest + supertest + real Postgres | `apps/api/test/*.e2e.test.ts`       |
| Shared helpers                  | Vitest                             | `packages/shared/src/*.test.ts`     |
| Web helpers                     | Vitest                             | `apps/web/src/**/*.test.ts`         |
| AI decision logic               | Vitest with `FakeLlmClient`        | `src/ai/decide.test.ts`             |
| AI quality                      | eval set + `pnpm ai:eval`          | `apps/api/eval/dataset.json`        |

Always-required tests:

- **Tenant isolation**: a user of company A gets none of company B's objects, for every new
  endpoint and table. Add new tables to `TENANT_TABLES` and new endpoints to the API section of
  `test/tenant-isolation.e2e.test.ts`. Helpers for e2e (`createTestApp`, `registerCompany`,
  `bearer`, `deleteTenants`) are in `test/helpers.ts`; tests run as `javob_app`, so seed data
  inside `prisma.withTenant(...)`.
- **Idempotency** for anything fed by webhooks (duplicate event -> one row).
- **Signature checks** for every webhook (valid, invalid, missing).
- Bug fix -> a test that fails before the fix.
- AI: tests and CI run with `AI_PROVIDER=fake` / `EMBEDDINGS_PROVIDER=fake` (the e2e test sets them).
  Queue exact model answers with `FakeLlmClient.enqueue(...)`. Run `pnpm --filter @javob/api
ai:eval` with real keys after every prompt change; it prints the cost of the run.

`test/setup-env.ts` turns the per-user API limit off (`API_RATE_LIMIT_PER_MIN=0`); the rate-limit
and /metrics tests create their own app with other env values. Presence in tests: call
`PresenceService.touch(userId, tenantId)` to make someone "online".

Load test: `pnpm --filter @javob/api load-test` against a running API and worker (never against real
customers' data); target 50 messages/s for 10 minutes, zero lost or duplicated (`docs/operations.md`).

E2E tests boot `AppModule` with `configureApp()` (same pipeline as production). Clean up rows
you create; use unique slugs (`e2e-${Date.now()}`). API unit tests use SWC (`unplugin-swc`) so
Nest decorator metadata works.

## Branches, commits, PRs

- `main` is always deployable. Work on `feat/<short-name>`, `fix/<short-name>`,
  `chore/<short-name>`; one topic per branch.
- Conventional commits in English: `feat(api): add telegram webhook receiver`,
  `fix(web): ...`, `chore: ...`, `test: ...`, `docs: ...`.
- PR description: **Before / After** (what a user or developer sees), why, how to test, any
  migration or new env var, screenshots for UI changes.
- Keep PRs small (one feature or one module). Schema changes and their code land together.
- Never commit `.env`, tokens, real customer phone numbers or chats (fixtures must be
  anonymized).
- No deploys or paid services from a PR without the owner's explicit OK.

## When CI fails

Read the failing step's log, reproduce locally with the same command, fix the cause. Never
skip, disable or `.only` tests to get green.
