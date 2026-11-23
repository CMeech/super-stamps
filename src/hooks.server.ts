import { R2_ACCOUNT_ID } from '$app/env/private';
import { PUBLIC_R2_BUCKET_NAME, PUBLIC_R2_BUCKET_URL } from '$app/env/public';

import type { Handle } from '@sveltejs/kit/hooks';

import { building } from '$app/env';

import { svelteKitHandler } from 'better-auth/svelte-kit';

import { createAuth } from '#lib/server/auth.ts';
import { createDatabase } from '#lib/server/database.ts';

const cspHostnamePattern = /^[a-z0-9.-]+$/;
const r2AccountIdPattern = /^[a-f0-9]{32}$/i;
const r2BucketHostLabelPattern = /^[a-z0-9-]+$/;
const imageSourceDirectivePattern = /(^|; )img-src [^;]+/;
const connectionSourceDirectivePattern = /(^|; )connect-src [^;]+/;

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
  const db = createDatabase();
  const auth = createAuth(db);
  event.locals.db = db;
  event.locals.auth = auth;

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

  const response = await svelteKitHandler({ event, resolve, auth, building });
  if (response.headers.get('content-type')?.split(';', 1)[0] !== 'text/html') return response;

  const headers = new Headers(response.headers);
  headers.set('cache-control', 'private, no-store');

  const policy = headers.get('content-security-policy-report-only');
  if (policy) {
    let configuredPolicy = policy;
    // white-list the R2 bucket URL for image downloading
    const imageOrigin = getBucketImageOrigin();
    if (imageOrigin) {
      configuredPolicy = configuredPolicy.replace(
        imageSourceDirectivePattern,
        (directive) => `${directive} ${imageOrigin}`
      );
    }

    // white-list the R2 account and URL for file uploads via connect-src
    if (r2AccountIdPattern.test(R2_ACCOUNT_ID) && r2BucketHostLabelPattern.test(PUBLIC_R2_BUCKET_NAME)) {
      const host = `${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`;
      configuredPolicy = configuredPolicy.replace(
        connectionSourceDirectivePattern,
        (directive) => `${directive} https://${host} https://${PUBLIC_R2_BUCKET_NAME}.${host}`
      );
    }
    headers.set('content-security-policy-report-only', configuredPolicy);
  }

  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
};
