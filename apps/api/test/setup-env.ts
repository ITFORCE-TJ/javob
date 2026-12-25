import 'dotenv/config';

// CI and docker compose provide these; the defaults match docker-compose.yml.
process.env.DATABASE_URL ??= 'postgresql://javob:javob@localhost:5432/javob?schema=public';
process.env.REDIS_URL ??= 'redis://localhost:6379';
process.env.NODE_ENV = 'test';
