import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

// End-to-end tests boot the real app against Postgres and Redis (docker compose or CI services).
export default defineConfig({
  plugins: [swc.vite({ module: { type: 'es6' } })],
  test: {
    include: ['test/**/*.e2e.test.ts'],
    environment: 'node',
    setupFiles: ['test/setup-env.ts'],
    testTimeout: 30_000,
    fileParallelism: false,
  },
});
