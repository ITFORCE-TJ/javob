import 'dotenv/config';
import { defineConfig, env } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    // Migrations need the table owner; the app itself connects as javob_app (DATABASE_URL).
    url: process.env.MIGRATION_DATABASE_URL ?? env('DATABASE_URL'),
  },
});
