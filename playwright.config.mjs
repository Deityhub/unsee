import { defineConfig } from '@playwright/test';

// End-to-end tests: load the built extension (dist/chrome, from scripts/package.sh) into Chromium.
export default defineConfig({
  testDir: 'tests',
  timeout: 30_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: { trace: 'retain-on-failure' },
});
