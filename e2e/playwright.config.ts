import { defineConfig, devices } from '@playwright/test';

/**
 * WO-041: Playwright E2E test suite for ThoughtFlow.
 *
 * Runs against a full-stack dev environment (frontend + backend + test DB).
 * External APIs (Whisper, Claude) are intercepted via route mocking in tests.
 *
 * @see https://playwright.dev/docs/test-configuration
 */
export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 2 : undefined,

  reporter: [
    ['html', { outputFolder: 'playwright-report', open: 'never' }],
    ['list'],
  ],

  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:5174',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    trace: 'retain-on-failure',
  },

  projects: [
    {
      name: 'chromium-desktop',
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'chromium-mobile',
      use: {
        ...devices['Pixel 5'],
        viewport: { width: 375, height: 812 },
      },
    },
    {
      name: 'webkit-ios',
      use: { ...devices['iPhone 13'] },
    },
  ],

  outputDir: 'test-results/',

  webServer: process.env.CI
    ? [
        {
          command: 'npm run dev',
          url: 'http://localhost:3000/health/live',
          reuseExistingServer: false,
          cwd: '../',
          timeout: 30_000,
        },
        {
          command: 'npm run dev',
          url: 'http://localhost:5174',
          reuseExistingServer: false,
          cwd: '../web',
          timeout: 30_000,
        },
      ]
    : undefined,
});
