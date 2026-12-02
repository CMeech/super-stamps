import type { WorkerSmoke } from './worker-smoke.ts';

import { it } from 'vitest';

import { createAccount, createClient } from './worker-smoke.ts';

export function registerRateLimiting(smoke: WorkerSmoke) {
  it('shares the auth attempt limit across API requests and remote forms while allowing other clients', async () => {
    const check: WorkerSmoke['check'] = smoke.check;
    const { request, authRequest } = createClient(smoke);
    const account = createAccount(smoke.credentialMarkers);
    const client = { 'CF-Connecting-IP': '192.0.2.123' };
    const loginPath = '/api/auth/sign-in/email';

    smoke.stage = 'read the remote sign-in form';
    const page = await request('/login', { headers: client });
    const html = await page.text();
    const action = html.match(/<form\b[^>]*\baction="([^"]*\/remote=[^"]+)"/)?.[1];
    const email = html.match(/\bname="(email\/[^"]+)"/)?.[1];
    const password = html.match(/\bname="(_password\/[^"]+)"/)?.[1];
    check(page.ok && action && email && password);

    const credentials = { email: account.email, password: account.password };

    smoke.stage = 'send a burst of attempts from one client';
    const first = await authRequest(loginPath, credentials, client);
    check(first.status === 401);
    const burst = await Promise.all(
      Array.from({ length: 12 }, (_, index) =>
        authRequest(loginPath, credentials, { ...client, 'User-Agent': `smoke-${index}` })
      )
    );
    check(burst.some((response) => response.status === 429));
    const limited = await authRequest(loginPath, credentials, client);
    check(limited.status === 429 && limited.headers.get('cache-control') === 'no-store');
    const body = (await limited.json()) as { code?: string };
    check(body.code === 'TOO_MANY_REQUESTS');

    smoke.stage = 'show rate-limit feedback on the sign-in form';
    const form = await request(`/login${action}`, {
      method: 'POST',
      headers: { ...client, Accept: 'text/html' },
      body: new URLSearchParams({ [email]: account.email, [password]: account.password })
    });
    check((await form.text()).includes('Too many attempts. Try again shortly.'));

    smoke.stage = 'keep the session read and another client available';
    const session = await request('/api/auth/get-session', { headers: client });
    check(session.ok);
    const other = await authRequest(loginPath, credentials, { 'CF-Connecting-IP': '192.0.2.124' });
    check(other.status === 401);
  }, 30_000);
}
