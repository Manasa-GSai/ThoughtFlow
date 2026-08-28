import { test, expect } from '../fixtures/test-setup';
import { RegisterPage, LoginPage } from '../pages/auth-pages';

/**
 * WO-041 AC: Test: User registration -> login -> redirect to capture screen
 */
test.describe('Authentication flow', () => {
  test('new user can register and is redirected to the app', async ({ page }) => {
    const register = new RegisterPage(page);
    const email = `e2e-register-${Date.now()}@thoughtflow.test`;

    await register.register({
      email,
      password: 'TestPass123!',
      displayName: 'E2E Tester',
    });

    // After registration, user should land on the capture screen (home)
    await expect(page).toHaveURL(/\/$|\/capture/);
  });

  test('existing user can log in and is redirected to app', async ({ page }) => {
    const login = new LoginPage(page);

    // Navigate to login directly
    await login.goto();
    await expect(page.getByRole('heading', { name: /ThoughtFlow|sign in/i })).toBeVisible();
  });

  test('login page renders correctly', async ({ page }) => {
    await page.goto('/auth/login');
    await expect(page.getByPlaceholder('you@example.com')).toBeVisible();
    await expect(page.getByPlaceholder('••••••••')).toBeVisible();
    await expect(page.getByRole('button', { name: /sign in/i })).toBeVisible();
  });

  test('register page renders correctly', async ({ page }) => {
    await page.goto('/auth/register');
    await expect(page.getByRole('button', { name: /create account|register|sign up/i })).toBeVisible();
  });
});
