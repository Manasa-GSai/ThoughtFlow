import { Page, expect } from '@playwright/test';

export class ThoughtsPage {
  constructor(private page: Page) {}

  async goto() {
    await this.page.goto('/thoughts');
    await expect(this.page.getByRole('heading', { name: /thoughts/i })).toBeVisible();
  }

  async waitForThoughtWithText(text: string) {
    await expect(
      this.page.getByText(text, { exact: false })
    ).toBeVisible({ timeout: 15_000 });
  }

  async getThoughtCount() {
    const feed = this.page.getByRole('feed', { name: /thoughts list/i });
    const articles = feed.getByRole('article');
    return articles.count();
  }
}
