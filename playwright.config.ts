import { defineConfig, devices } from '@playwright/test';

// E2E contra o Worker real em `wrangler dev --local` (D1 local, dados fictícios de fixtures/seed-local.sql).
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  workers: 1,
  use: { baseURL: 'http://127.0.0.1:8788', trace: 'off', launchOptions: process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {} },
  projects: [
    { name: 'celular', use: { ...devices['Pixel 7'] }, testIgnore: /admin|desktop/ },
    { name: 'desktop', use: { ...devices['Desktop Chrome'] }, testMatch: /admin|desktop/ },
  ],
  webServer: { command: 'npm run e2e:server', url: 'http://127.0.0.1:8788/api/health', timeout: 180_000, reuseExistingServer: false },
});
