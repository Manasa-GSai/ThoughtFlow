import { Page, expect } from '@playwright/test';

export class LoginPage {
  constructor(private page: Page) {}

  async goto() {
    await this.page.goto('/auth/login');
    await expect(this.page).toHaveURL(/\/auth\/login/);
  }

  async fillEmail(email: string) {
    await this.page.getByPlaceholder('you@example.com').fill(email);
  }

  async fillPassword(password: string) {
    await this.page.getByPlaceholder('••••••••').fill(password);
  }

  async submit() {
    await this.page.getByRole('button', { name: /sign in/i }).click();
  }

  async login(email: string, password: string) {
    await this.goto();
    await this.fillEmail(email);
    await this.fillPassword(password);
    await this.submit();
  }
}

export class RegisterPage {
  constructor(private page: Page) {}

  async goto() {
    await this.page.goto('/auth/register');
    await expect(this.page).toHaveURL(/\/auth\/register/);
  }

  async register(opts: { email: string; password: string; displayName: string }) {
    await this.goto();
    await this.page.getByPlaceholder(/display name/i).fill(opts.displayName);
    await this.page.getByPlaceholder('you@example.com').fill(opts.email);
    // Most register forms have two password fields — fill both
    const passwordFields = this.page.getByPlaceholder('••••••••');
    await passwordFields.first().fill(opts.password);
    if (await passwordFields.count() > 1) {
      await passwordFields.nth(1).fill(opts.password);
    }
    await this.page.getByRole('button', { name: /create account|register|sign up/i }).click();
  }
}
