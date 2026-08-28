import { Page, expect } from '@playwright/test';

export class CapturePage {
  constructor(private page: Page) {}

  async goto() {
    await this.page.goto('/');
    await expect(this.page).toHaveURL(/\//);
  }

  /** Type text into the capture input and submit. */
  async captureText(text: string) {
    const textarea = this.page.getByPlaceholder(/type a thought/i).or(
      this.page.getByRole('textbox', { name: /thought/i })
    );
    await textarea.fill(text);
    await this.page.keyboard.press('Meta+Enter');
  }

  /** Click the mic button to start voice capture. */
  async startVoiceCapture() {
    await this.page.getByRole('button', { name: /record|mic/i }).click();
  }

  async waitForSuccessToast() {
    await expect(
      this.page.getByText(/captured|saved|thought added/i)
    ).toBeVisible({ timeout: 10_000 });
  }
}
