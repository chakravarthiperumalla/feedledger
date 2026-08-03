import { defineConfig } from '@playwright/test';

/**
 * The end-to-end test drives the real, built app — so it must not drive the real
 * ledger. `DATABASE_URL` points the server at its own e2e database, and the
 * `e2e:serve` script migrates and seeds that database before serving.
 *
 * Without this, running the e2e suite on the shop PC writes test customers into
 * the business's books. `reuseExistingServer` is off for the same reason: a
 * server someone already started by hand is attached to the real database.
 *
 * The database is prepared inside the server command rather than in a
 * `globalSetup`, because Playwright starts `webServer` first — a globalSetup
 * would run too late, after the server had already failed to find its tables.
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  use: { baseURL: 'http://localhost:4600' },
  webServer: {
    command: 'npm run e2e:serve',
    url: 'http://localhost:4600/api/health',
    reuseExistingServer: false,
    timeout: 180_000,
    env: { DATABASE_URL: 'file:./e2e.db' },
  },
});
