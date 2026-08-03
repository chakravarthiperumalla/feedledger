import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  use: { baseURL: 'http://localhost:4600' },
  webServer: {
    command: 'npm start',
    url: 'http://localhost:4600/api/health',
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
