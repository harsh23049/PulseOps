import { randomUUID } from 'node:crypto';
import { defineConfig } from '@playwright/test';

process.env.PULSEOPS_CONTROL ??= randomUUID();
export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 30_000,
  use: {
    baseURL: 'http://localhost:5175',
    channel: 'chrome',
    headless: true,
  },
  webServer: [
    {
      gracefulShutdown: { signal: 'SIGTERM', timeout: 12000 },
      command:
        'cd backend && NODE_ENV=test CHECK_SCHEDULER_ENABLED=true CHECK_MIN_INTERVAL_SECONDS=2 CHECK_POLL_MS=250 ALERT_SCHEDULER_ENABLED=true ALERT_POLL_MS=250 PORT=4011 CORS_ORIGIN=http://localhost:5175 ../node_modules/.bin/tsx tests/e2eServer.ts',
      url: 'http://localhost:4011/api/v1/health',
      cwd: '..',
      reuseExistingServer: false,
      timeout: 30_000,
    },
    {
      command:
        'VITE_MONITORING_REFRESH_MS=2000 VITE_API_URL=http://localhost:4011/api/v1 npm --workspace=@pulseops/frontend run dev -- --port 5175',
      url: 'http://localhost:5175',
      cwd: '..',
      reuseExistingServer: false,
      timeout: 30_000,
    },
  ],
});
