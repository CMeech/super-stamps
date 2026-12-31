import { R2_ACCOUNT_ID } from '$app/env/private';
import { PUBLIC_R2_BUCKET_NAME, PUBLIC_R2_BUCKET_URL } from '$app/env/public';

import type { Handle } from '@sveltejs/kit/hooks';

import { building } from '$app/env';

import { isAuthPath, svelteKitHandler } from 'better-auth/svelte-kit';
import { createInitialModeExpression } from 'mode-watcher';

import { localeCookie, resolveLocale } from '#lib/config/messages/locale.ts';
import { createAuth } from '#lib/server/auth.ts';
import { createDatabase } from '#lib/server/database.ts';
import { getAuthRateLimitOperation, limitAuthRequest, usesUserRateLimit } from '#lib/server/rate-limit.ts';

const cspHostnamePattern = /^[a-z0-9.-]+$/;
const r2AccountIdPattern = /^[a-f0-9]{32}$/i;
const r2BucketHostLabelPattern = /^[a-z0-9-]+$/;
const imageSourceDirectivePattern = /(^|; )img-src [^;]+/;
const connectionSourceDirectivePattern = /(^|; )connect-src [^;]+/;
const initialModeExpression = createInitialModeExpression();

function getBucketImageOrigin(): string | undefined {
  if (!PUBLIC_R2_BUCKET_URL) return;

  try {
    const url = new URL(PUBLIC_R2_BUCKET_URL);
    if (url.protocol === 'https:' && cspHostnamePattern.test(url.hostname)) return url.origin;
  } catch {
    // A placeholder or malformed bucket URL supplies no CSP source.
  }
}

export const handle: Handle = async ({ event, resolve }) => {
  const locale = resolveLocale(event.cookies.get(localeCookie), event.request.headers.get('accept-language'));
  event.locals.locale = locale;

  const db = createDatabase();
  const auth = createAuth(db);
  event.locals.db = db;
  event.locals.auth = auth;

  const isAuthRequest = !building && isAuthPath(event.url.href, auth.options);
  const authOperation = isAuthRequest ? getAuthRateLimitOperation(event, auth.options.basePath) : undefined;
  const limitByUser = authOperation && usesUserRateLimit(authOperation);
  if (authOperation && !limitByUser) {
    const limited = await limitAuthRequest(event, authOperation);
    if (limited) return limited;
  }

  const session = await auth.api.getSession({
    headers: event.request.headers
  });
  if (session) {
    event.locals.session = session.session;
    event.locals.user = session.user;
  } else {
    event.locals.session = null;
    event.locals.user = null;
  }

  if (authOperation && limitByUser) {
    const limited = await limitAuthRequest(event, authOperation);
    if (limited) return limited;
  }

  const response = await svelteKitHandler({
    event,
    resolve: (event) =>
      resolve(event, {
        // Replcace the initializer with the the same nonce as SvelteKit's bootstrap.
        transformPageChunk: ({ html }) =>
          html
            .replace('<html lang="en-CA">', `<html lang="${locale}">`)
            .replace('/* mode-watcher-initializer */', () => initialModeExpression)
      }),
    auth,
    building
  });
  if (response.headers.get('content-type')?.split(';', 1)[0] !== 'text/html') return response;

  const headers = new Headers(response.headers);
  headers.set('cache-control', 'private, no-store');

  const imageOrigin = getBucketImageOrigin();
  const uploadHost =
    r2AccountIdPattern.test(R2_ACCOUNT_ID) && r2BucketHostLabelPattern.test(PUBLIC_R2_BUCKET_NAME)
      ? `${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`
      : undefined;
  const uploadSources = uploadHost ? ` https://${uploadHost} https://${PUBLIC_R2_BUCKET_NAME}.${uploadHost}` : '';

  for (const header of ['content-security-policy', 'content-security-policy-report-only']) {
    let policy = headers.get(header);
    if (!policy) continue;
    if (imageOrigin) {
      policy = policy.replace(imageSourceDirectivePattern, (directive) => `${directive} ${imageOrigin}`);
    }
    if (uploadSources) {
      policy = policy.replace(connectionSourceDirectivePattern, (directive) => `${directive}${uploadSources}`);
    }
    headers.set(header, policy);
  }

  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
};
