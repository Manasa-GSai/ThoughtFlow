import { Page, expect } from '@playwright/test';

export class DashboardPage {
  constructor(private page: Page) {}

  async goto() {
    await this.page.goto('/dashboard');
    await expect(
      this.page.getByRole('heading', { name: /dashboard|morning review/i })
    ).toBeVisible({ timeout: 10_000 });
  }

  async completeFirstActionItem() {
    const firstItem = this.page.getByRole('checkbox').first();
    await firstItem.check();
  }

  async waitForActionItemCount(min: number) {
    await expect(
      this.page.getByRole('listitem')
    ).toHaveCount(min, { timeout: 10_000 });
  }
}
