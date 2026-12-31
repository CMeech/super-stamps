import type { WorkerSmoke } from './worker-smoke.ts';

import { expect, it } from 'vitest';

import { createAccount, createClient } from './worker-smoke.ts';

export function registerLocale(smoke: WorkerSmoke) {
  it('resolves concurrent document requests independently and respects language preferences', async () => {
    const { request } = createClient(smoke);
    const cases = [
      { header: 'de, EN-GB;q=0.3, fr-FR;q=0.8', cookie: '', locale: 'fr-CA' },
      { header: 'en;q=0.8, fr;q=0.8', cookie: '', locale: 'en-CA' },
      { header: 'en, fr;q=0.2', cookie: 'superstamps-locale=fr-CA', locale: 'fr-CA' },
      { header: 'fr-CA', cookie: 'superstamps-locale=es', locale: 'fr-CA' },
      { header: 'fr-CA;q=0, fr;q=1', cookie: '', locale: 'en-CA' },
      { header: 'fr;q=2, de, *', cookie: '', locale: 'en-CA' }
    ];

    await Promise.all(
      cases.map(async ({ header, cookie, locale }) => {
        const response = await request('/login', { headers: { 'Accept-Language': header } }, cookie, false);
        expect(response.status).toBe(200);
        const html = await response.text();
        expect(html).toContain(`<html lang="${locale}">`);
        expect(html).toContain(locale === 'fr-CA' ? 'Changer la langue pour English' : 'Change language to Français');
      })
    );
  });

  it('persists a language choice through reload and sign-in and falls back on missing messages', async () => {
    const { request, authRequest, cookieHeader } = createClient(smoke);
    const account = createAccount(smoke.credentialMarkers);
    const headers = { Accept: 'text/html', 'Accept-Language': 'en-CA', 'CF-Connecting-IP': '192.0.2.127' };
    const pagePath = '/login?next=%2Fdashboard';

    const page = await request(pagePath, { headers });
    const html = await page.text();
    const switchForm = html.match(/<footer\b[^>]*>(.*?)<\/footer>/s)?.[1] ?? '';
    const switchAction = switchForm.match(/\baction="([^"]*\/remote=[^"]+)"/)?.[1]?.replaceAll('&amp;', '&');
    const localeField = switchForm.match(/\bname="(locale\/[^"]+)"/)?.[1];
    const returnField = switchForm.match(/\bname="(returnTo\/[^"]+)"/)?.[1];
    if (!switchAction || !localeField || !returnField) throw new Error('Missing locale preference form');

    const preference = await request(
      `/login${switchAction}`,
      { method: 'POST', headers, body: new URLSearchParams({ [localeField]: 'fr-CA', [returnField]: pagePath }) },
      '',
      false
    );
    expect(preference.status).toBe(303);
    expect(preference.headers.get('location')).toBe(pagePath);
    const preferenceCookie = preference.headers
      .getSetCookie()
      .find((cookie) => cookie.startsWith('superstamps-locale='));
    if (!preferenceCookie) throw new Error('Missing locale preference cookie');
    expect(preferenceCookie).toMatch(/^superstamps-locale=fr-CA;.*Path=\//i);
    const cookie = preferenceCookie.split(';', 1)[0];

    const reload = await request(pagePath, { headers }, cookie);
    const frenchHtml = await reload.text();
    expect(frenchHtml).toContain('<html lang="fr-CA">');

    const signInAction = frenchHtml
      .match(/<form\b[^>]*\baction="([^"]*\/remote=[^"]+)"/)?.[1]
      ?.replaceAll('&amp;', '&');
    const emailField = frenchHtml.match(/\bname="(email\/[^"]+)"/)?.[1];
    const passwordField = frenchHtml.match(/\bname="(_password\/[^"]+)"/)?.[1];
    const nextField = frenchHtml.match(/\bname="(next\/[^"]+)"/)?.[1];
    if (!signInAction || !emailField || !passwordField || !nextField) throw new Error('Missing sign-in form');

    expect((await authRequest('/api/auth/sign-up/email', account, headers)).ok).toBe(true);
    expect(
      (await request('/logout', { method: 'POST', body: new URLSearchParams({ redirectTo: '/login' }) })).status
    ).toBe(303);

    const submitSignIn = (password: string) =>
      request(
        `/login${signInAction}`,
        {
          method: 'POST',
          headers,
          body: new URLSearchParams({
            [emailField]: account.email,
            [passwordField]: password,
            [nextField]: '/dashboard'
          })
        },
        cookie
      );

    const invalid = await submitSignIn('incorrect-password');
    expect(await invalid.text()).toContain('La connexion a échoué.');

    const signIn = await submitSignIn(account.password);
    expect(signIn.status).toBe(303);
    expect(signIn.headers.get('location')).toBe('/dashboard');
    const flash = signIn.headers.getSetCookie().find((value) => value.startsWith('flash='));
    expect(decodeURIComponent(flash ?? '')).toContain("You're now logged in.");
    const dashboard = await request('/dashboard', { headers }, `${cookieHeader()}; ${cookie}`);
    expect(dashboard.status).toBe(200);
    expect(await dashboard.text()).toContain('<html lang="fr-CA">');
  });
}
