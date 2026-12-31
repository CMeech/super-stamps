import { expect, test } from '@playwright/test';

test.use({ locale: 'en-CA' });

test('changes the document language and keeps the preference during navigation and reload', async ({ page }) => {
  await page.goto('/');
  const document = page.locator('html');
  await expect(document).toHaveAttribute('lang', 'en-CA');

  const preference = page.waitForResponse((response) => response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Change language to Français' }).click();
  expect((await preference).ok()).toBe(true);
  await expect(document).toHaveAttribute('lang', 'fr-CA');

  await page.getByRole('link', { name: 'Login' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(document).toHaveAttribute('lang', 'fr-CA');

  await page.reload();
  await expect(document).toHaveAttribute('lang', 'fr-CA');
  await expect(page.getByRole('button', { name: 'Changer la langue pour English' })).toBeVisible();
});
