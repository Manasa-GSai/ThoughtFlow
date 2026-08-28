import { test as base, Page } from '@playwright/test';

/**
 * Mocked Whisper API response fixture.
 * All E2E tests intercept Whisper and Claude calls to avoid real API costs.
 */
export const MOCK_TRANSCRIPT = 'Buy milk, schedule dentist appointment, call mum.';

export const MOCK_CATEGORIZATION = {
  category: 'errands',
  confidence_score: 0.92,
  action_items: [
    { task: 'Buy milk', priority: 'low', due_date: null },
    { task: 'Schedule dentist appointment', priority: 'medium', due_date: null },
    { task: 'Call mum', priority: 'low', due_date: null },
  ],
};

/** Test user credentials seeded into the test database. */
export const TEST_USER = {
  email: `e2e-${Date.now()}@thoughtflow.test`,
  password: 'TestPass123!',
  displayName: 'E2E Tester',
};

/** Extended test fixture that mocks external AI APIs on every test. */
export const test = base.extend<{ mockExternalApis: void }>({
  mockExternalApis: [
    async ({ page }, use) => {
      await mockWhisperApi(page);
      await mockClaudeApi(page);
      await use();
    },
    { auto: true },
  ],
});

export { expect } from '@playwright/test';

/**
 * Intercepts OpenAI Whisper transcription calls and returns a fixed transcript.
 */
async function mockWhisperApi(page: Page): Promise<void> {
  await page.route('**/api/v1/audio/transcriptions', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ text: MOCK_TRANSCRIPT }),
    });
  });
}

/**
 * Intercepts Anthropic Claude API calls and returns a fixed categorization.
 */
async function mockClaudeApi(page: Page): Promise<void> {
  await page.route('**/api/v1/messages', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        content: [{ type: 'text', text: JSON.stringify(MOCK_CATEGORIZATION) }],
      }),
    });
  });
}
