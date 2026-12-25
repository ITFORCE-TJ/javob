import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Loads apps/api/.env for local runs (Node's built-in loader, no dependency).
 * Variables already set in the environment win, so CI, Docker and servers are unaffected.
 */
const envFile = resolve(process.cwd(), '.env');
if (process.env.NODE_ENV !== 'production' && existsSync(envFile)) {
  process.loadEnvFile(envFile);
}
