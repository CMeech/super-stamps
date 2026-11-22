import { expect, test } from '@playwright/test';

import { localAccount } from '../../scripts/local-fixture.mjs';

// this test was critical as my original project with Supabase had TONS of cors issues
// Supabase didn't really work well when hosting via docker
test('local dev environment supports sign-in, sign-out, and the Vite connection without browser errors', async ({
  page
}) => {
  test.skip(process.env.PLAYWRIGHT_LOCAL_DEV !== '1', 'Requires the running local development server');

  const failures: string[] = [];
  let hmrConnected = false;

  page.on('pageerror', () => failures.push('Uncaught browser exception or rejection'));
  page.on('console', (message) => {
    if (/hydration|cross.origin|\bCORS\b|websocket|\[vite\].*failed/i.test(message.text())) {
      failures.push('Browser reported a hydration, origin, or dev-server connection issue');
    } else if (message.type() === 'error') {
      failures.push('Browser console error');
    }
  });
  page.on('requestfailed', (request) => {
    if (request.isNavigationRequest() && request.failure()?.errorText === 'net::ERR_ABORTED') return;
    failures.push(`${request.method()} ${new URL(request.url()).pathname}: request failed`);
  });
  page.on('response', (response) => {
    if (response.status() < 400) return;
    failures.push(`${response.request().method()} ${new URL(response.url()).pathname}: HTTP ${response.status()}`);
  });
  page.on('websocket', (socket) => {
    socket.on('socketerror', () => failures.push('Browser WebSocket error'));
    socket.on('framereceived', ({ payload }) => {
      if (payload === '{"type":"connected"}') hmrConnected = true;
    });
  });

  try {
    await page.goto('/');
    await expect.poll(() => hmrConnected, { message: 'Vite HMR WebSocket handshake' }).toBe(true);
    await page.getByRole('link', { name: 'Login', exact: true }).click();
    await expect(page).toHaveURL(/\/login$/);
    await page.getByPlaceholder('you@example.com').fill(localAccount.email);
    await page.locator('input[autocomplete="current-password"]').fill(localAccount.password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await page.reload();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.locator('html[data-theme]')).toBeAttached();
    await page.getByRole('button', { name: /Local Operator/ }).press('Enter');
    const signOutResponse = page.waitForResponse(
      (response) => response.request().method() === 'POST' && new URL(response.url()).pathname === '/logout'
    );
    await page.getByRole('menuitem', { name: 'Log out' }).click();
    expect((await signOutResponse).status()).toBe(303);
    await expect(page).toHaveURL(/\/$/);
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/login$/);
  } finally {
    expect(failures, 'Browser Console and Network failures').toEqual([]);
  }
});
