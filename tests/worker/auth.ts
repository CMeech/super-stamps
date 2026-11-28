import type { WorkerSmoke } from './worker-smoke.ts';

import { randomUUID } from 'node:crypto';
import * as schema from '#models';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';
import { it } from 'vitest';

import { createAccount, createClient } from './worker-smoke.ts';

export function registerAuth(smoke: WorkerSmoke) {
  const { credentialMarkers } = smoke;
  const check: WorkerSmoke['check'] = smoke.check;
  const account = createAccount(credentialMarkers);
  const wrongPassword = randomUUID();
  const queryMarker = randomUUID();
  const headerMarker = randomUUID();
  for (const marker of [wrongPassword, queryMarker, headerMarker]) credentialMarkers.add(marker);

  const { request, authRequest, cookies, cookieHeader } = createClient(smoke);
  const foreignOrigin = 'https://other.example.invalid';

  function checkPrivateRedirect(response: Awaited<ReturnType<typeof request>>) {
    const destination = response.headers.get('location');
    check(response.status === 303 && destination === '/login');
  }

  it('renders sign-in HTML and persists and revokes database-backed sessions', async () => {
    smoke.stage = 'verify server-rendered sign-in HTML';
    const loginPage = await request('/login');
    check(loginPage.status === 200);
    const loginHtml = await loginPage.text();
    const loginAction = loginHtml.match(/<form\b[^>]*\baction="([^"]*\/remote=[^"]+)"/)?.[1];
    const emailField = loginHtml.match(/\bname="(email\/[^"]+)"/)?.[1];
    const passwordField = loginHtml.match(/\bname="(_password\/[^"]+)"/)?.[1];
    const nextField = loginHtml.match(/\bname="(next\/[^"]+)"/)?.[1];
    check(loginAction && emailField && passwordField && nextField && loginHtml.includes('Sign in'));
    check(!loginHtml.includes(smoke.secret));

    smoke.stage = 'seed the synthetic account through Better Auth';
    const signup = await authRequest('/api/auth/sign-up/email', account);
    check(signup.ok);
    const seedSession = (await signup.json()) as { token?: unknown };
    check(typeof seedSession.token === 'string' && seedSession.token.length > 0);
    credentialMarkers.add(seedSession.token);
    const logout = () =>
      request('/logout', {
        method: 'POST',
        body: new URLSearchParams({ redirectTo: '/login' })
      });
    const seedLogout = await logout();
    check(seedLogout.status === 303);
    const dashboardAfterSeedLogout = await request('/dashboard');
    checkPrivateRedirect(dashboardAfterSeedLogout);

    smoke.stage = 'exercise a controlled authentication rejection';
    const rejected = await authRequest(
      `/api/auth/sign-in/email?smoke=${queryMarker}`,
      { email: account.email, password: wrongPassword },
      { 'X-Smoke-Marker': headerMarker }
    );
    check(rejected.status === 401);

    smoke.stage = 'verify remote form sign-in and database-backed session persistence';
    const signInOptions = {
      method: 'POST',
      headers: { Accept: 'text/html', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        [emailField]: account.email,
        [passwordField]: account.password,
        [nextField]: '/dashboard'
      })
    };
    const crossSiteSignIn = await request(`/login${loginAction}`, {
      ...signInOptions,
      headers: { ...signInOptions.headers, Origin: foreignOrigin }
    });
    check(crossSiteSignIn.status === 403);
    const signIn = await request(`/login${loginAction}`, signInOptions);
    check(signIn.status === 303 && signIn.headers.get('location') === '/dashboard');
    const signedInCookie = cookieHeader();
    check(signedInCookie.length > 0);
    const db = drizzle(smoke.database, { schema, casing: 'snake_case' });
    const { Session, User } = schema;
    const accountSessions = () =>
      db
        .select({ token: Session.token })
        .from(Session)
        .innerJoin(User, eq(Session.userId, User.id))
        .where(eq(User.email, account.email));
    const sessions = await accountSessions();
    check(sessions.length === 1 && typeof sessions[0].token === 'string');
    const token = sessions[0].token;
    credentialMarkers.add(token);
    const sessionCookie = [...cookies].find(([, value]) => decodeURIComponent(value).startsWith(`${token}.`));
    check(sessionCookie);
    const firstDashboardVisit = await request('/dashboard');
    check(firstDashboardVisit.status === 200);
    const secondDashboardVisit = await request('/dashboard');
    check(secondDashboardVisit.status === 200);

    smoke.stage = 'verify both CSP headers and fresh nonces on uncached authenticated HTML';
    const dashboardNonces = [];
    for (const response of [firstDashboardVisit, secondDashboardVisit]) {
      const enforced = response.headers.get('content-security-policy');
      const reportOnly = response.headers.get('content-security-policy-report-only');
      const uploadHost = `${'0'.repeat(32)}.r2.cloudflarestorage.com`;
      for (const policy of [enforced, reportOnly]) {
        check(policy);
        check(policy.includes("frame-ancestors 'none'") && policy.includes("form-action 'self'"));
        check(policy.includes('https://uploads.example.invalid'));
        check(policy.includes(`https://${uploadHost} https://synthetic-uploads.${uploadHost}`));
      }
      check(response.headers.get('cache-control') === 'private, no-store');
      const nonce = enforced?.match(/(?:^|; )script-src [^;]*'nonce-([^']+)'/)?.[1];
      const html = await response.text();
      check(nonce && html.includes(`<script nonce="${nonce}">`));
      check(reportOnly?.includes(`'nonce-${nonce}'`));
      const initializer = html.match(/<script nonce="([^"]+)">[^<]*mode-watcher-mode/);
      check(initializer?.[1] === nonce);
      dashboardNonces.push(nonce);
    }
    check(dashboardNonces[0] !== dashboardNonces[1]);

    smoke.stage = 'reject cross-origin sign-out and upload preparation with a valid session';
    const crossSiteLogout = await request('/logout', {
      method: 'POST',
      headers: { Origin: foreignOrigin },
      body: new URLSearchParams({ redirectTo: '/login' })
    });
    check(crossSiteLogout.status === 403);
    const crossSiteAuthLogout = await request('/api/auth/sign-out', {
      method: 'POST',
      headers: { Origin: foreignOrigin, 'Content-Type': 'application/json' },
      body: '{}'
    });
    check(crossSiteAuthLogout.status === 403);

    const uploadBody = JSON.stringify({ policy: 'userImage', file: { type: 'image/png', size: 32 } });
    const prepareUpload = (origin: string, contentType: string) =>
      request('/api/upload', {
        method: 'POST',
        headers: { Origin: origin, 'Content-Type': contentType },
        body: uploadBody
      });
    for (const contentType of ['application/json', 'text/plain']) {
      const crossSiteUpload = await prepareUpload(foreignOrigin, contentType);
      check(crossSiteUpload.status === 403);
    }
    const opaqueOriginUpload = await prepareUpload('null', 'application/json');
    check(opaqueOriginUpload.status === 403);

    smoke.stage = 'prepare a same-origin upload using synthetic signing credentials';
    const upload = await prepareUpload(smoke.base, 'application/json');
    check(upload.ok);
    const prepared = (await upload.json()) as { uploadUrl: string };
    const signedUrl = new URL(prepared.uploadUrl);
    check(signedUrl.hostname.endsWith('.r2.cloudflarestorage.com') && signedUrl.searchParams.has('X-Amz-Signature'));

    smoke.stage = 'verify sign-out and rejection of the original session cookie';
    const signOut = await logout();
    check(signOut.status === 303);
    const [sessionCookieName] = sessionCookie;
    check(!cookies.has(sessionCookieName));

    const dashboardWithoutCookie = await request('/dashboard', {}, '', false);
    checkPrivateRedirect(dashboardWithoutCookie);
    const dashboardWithOriginalCookie = await request('/dashboard', {}, signedInCookie, false);
    checkPrivateRedirect(dashboardWithOriginalCookie);

    const sessionsAfterSignOut = await accountSessions();
    check(sessionsAfterSignOut.length === 0);
  }, 30_000);

  it('accepts a cross-origin Google callback with the state issued by Better Auth', async () => {
    smoke.stage = 'start Google sign-in with a synthetic client';
    const google = createClient(smoke);
    const start = await google.request('/login/google');
    const location = start.headers.get('location');
    check(start.status === 302 && location);
    const authorization = new URL(location);
    const redirectUri = authorization.searchParams.get('redirect_uri');
    const state = authorization.searchParams.get('state');
    check(authorization.origin === 'https://accounts.google.com' && redirectUri && state);
    credentialMarkers.add(state);

    smoke.stage = 'handle a provider cancellation without exchanging an OAuth code';
    const callback = new URL(redirectUri);
    check(callback.origin === smoke.base);
    callback.search = new URLSearchParams({ state, error: 'access_denied' }).toString();
    const response = await google.request(callback.pathname + callback.search, {
      headers: { Origin: authorization.origin, 'Sec-Fetch-Site': 'cross-site' }
    });
    const destination = response.headers.get('location');
    check(response.status === 302 && destination);
    check(new URL(destination, smoke.base).searchParams.get('error') === 'access_denied');
  });
}
