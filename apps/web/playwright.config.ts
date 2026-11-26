import path from 'node:path';
import { defineConfig, devices } from '@playwright/test';

try {
  process.loadEnvFile(path.resolve(import.meta.dirname, '../../.env'));
} catch {
  /* CI provides env vars */
}
const TEST_DB = process.env.TEST_DATABASE_URL;
if (!TEST_DB) throw new Error('TEST_DATABASE_URL is required for e2e tests');
const PORT = 3100;
export const BOOTSTRAP_SECRET = 'e2e-bootstrap-secret-0123456789';

/**
 * E2E runs the production build against an isolated test database, with the clearly-labelled fixture provider
 * (never real ticket sites) and a local mock of the Telegram Bot API. Run `pnpm --filter @tm/web build` first.
 */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  globalSetup: './e2e/global-setup.ts',
  use: {
    baseURL: `http://localhost:${PORT}`,
    locale: 'fa-IR',
    timezoneId: 'Asia/Tehran',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      command: 'node e2e/mock-telegram.mjs',
      url: 'http://127.0.0.1:3199/__health',
      reuseExistingServer: false,
    },
    {
      command: `pnpm exec next start --port ${PORT}`,
      url: `http://localhost:${PORT}/api/v1/health`,
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        DATABASE_URL: TEST_DB,
        NEXT_PUBLIC_APP_URL: `http://localhost:${PORT}`,
        AUTH_SECRET: 'e2e-auth-secret-that-is-at-least-32-characters-long',
        ADMIN_BOOTSTRAP_SECRET: BOOTSTRAP_SECRET,
        ADMIN_EMAIL: '',
        ENABLE_TEST_PROVIDERS: 'true',
        TELEGRAM_BOT_TOKEN: '123456789:E2E_FAKE_TOKEN_aaaaaaaaaaaaaaaaaa',
        TELEGRAM_CHAT_ID: '',
        TELEGRAM_API_BASE: 'http://127.0.0.1:3199',
        LOG_LEVEL: 'warn',
      },
    },
  ],
});
