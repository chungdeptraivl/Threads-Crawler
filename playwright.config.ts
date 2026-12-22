import { defineConfig } from '@playwright/test';

/**
 * Live smoke test against real Threads (not part of `npm test`).
 * Detects changes in Threads' page/data structure early.
 *   LIVE_TEST_PAGE=https://www.threads.com/@some_public_profile npm run test:live
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 180_000,
  retries: 1,
  workers: 1,
  reporter: [['list']],
});
