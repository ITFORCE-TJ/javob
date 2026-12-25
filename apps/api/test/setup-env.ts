import 'dotenv/config';

// CI and docker compose provide these; the defaults match docker-compose.yml.
// The app connects as javob_app (RLS applies); MIGRATION_DATABASE_URL is the table owner.
process.env.DATABASE_URL ??= 'postgresql://javob_app:javob_app@localhost:5432/javob?schema=public';
process.env.MIGRATION_DATABASE_URL ??=
  'postgresql://javob:javob@localhost:5432/javob?schema=public';
process.env.REDIS_URL ??= 'redis://localhost:6379';
// Test-only secrets (never used outside tests).
process.env.JWT_ACCESS_SECRET ??= 'test-access-secret-0123456789abcdef0123';
process.env.JWT_REFRESH_SECRET ??= 'test-refresh-secret-0123456789abcdef012';
process.env.SECRETS_ENCRYPTION_KEY ??= Buffer.alloc(32, 9).toString('base64');
process.env.NODE_ENV = 'test';
// Tests never call paid AI APIs, whatever apps/api/.env says; AI tests switch to the fakes themselves.
process.env.AI_PROVIDER = 'off';
process.env.EMBEDDINGS_PROVIDER = 'off';
delete process.env.ANTHROPIC_API_KEY;
delete process.env.VOYAGE_API_KEY;
// The per-user API limit is tested on its own (ops.e2e); other tests make many calls per second.
process.env.API_RATE_LIMIT_PER_MIN = '0';
// Never send test errors or alerts anywhere.
delete process.env.SENTRY_DSN;
delete process.env.ALERT_TELEGRAM_BOT_TOKEN;
delete process.env.ALERT_TELEGRAM_CHAT_ID;
