import type { RequestEvent } from '@sveltejs/kit';

import { getRequestEvent } from '$app/server';

import { error, invalid, json } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';

const limitedMessage = 'Too many attempts. Try again shortly.';
const unavailableMessage = 'Authentication is temporarily unavailable. Try again shortly.';
const trailingSlashes = /\/+$/;

const policies = {
  login: { binding: 'AUTH_ATTEMPT_LIMIT' },
  'create-user': { binding: 'AUTH_ATTEMPT_LIMIT' },
  'request-password-reset': { binding: 'AUTH_PASSWORD_RESET_REQUEST_LIMIT' },
  'reset-password': { binding: 'AUTH_ATTEMPT_LIMIT' },
  'password-challenge': { binding: 'AUTH_ATTEMPT_LIMIT', perUser: true },
  'two-factor-challenge': { binding: 'AUTH_ATTEMPT_LIMIT' },
  'confirm-two-factor-setup': { binding: 'AUTH_ATTEMPT_LIMIT', perUser: true },
  'oauth-sign-in': { binding: 'AUTH_ATTEMPT_LIMIT' },
  'oauth-callback': { binding: 'AUTH_READ_LIMIT' },
  'oauth-callback-post': { binding: 'AUTH_ATTEMPT_LIMIT' },
  'get-session': { binding: 'AUTH_READ_LIMIT' },
  'refresh-session': { binding: 'AUTH_ATTEMPT_LIMIT' },
  'other-auth-read': { binding: 'AUTH_READ_LIMIT' },
  'other-auth-write': { binding: 'AUTH_ATTEMPT_LIMIT' }
} satisfies Record<string, { binding: keyof typeof env; perUser?: boolean }>;

type AuthOperation = keyof typeof policies;

const authEndpoints: Record<'GET' | 'POST', Partial<Record<string, AuthOperation>>> = {
  GET: {
    '/callback/google': 'oauth-callback',
    '/get-session': 'get-session'
  },
  POST: {
    '/sign-in/email': 'login',
    '/sign-up/email': 'create-user',
    '/request-password-reset': 'request-password-reset',
    '/reset-password': 'reset-password',
    '/verify-password': 'password-challenge',
    '/two-factor/verify-totp': 'two-factor-challenge',
    '/two-factor/verify-backup-code': 'two-factor-challenge',
    '/sign-in/social': 'oauth-sign-in',
    '/callback/google': 'oauth-callback-post',
    '/get-session': 'refresh-session'
  }
};

export function getAuthRateLimitOperation(event: RequestEvent, basePath: string): AuthOperation {
  const method = event.request.method === 'HEAD' ? 'GET' : event.request.method;
  if (method !== 'GET' && method !== 'POST') return 'other-auth-write';

  const normalizedBasePath = basePath.replace(trailingSlashes, '');
  const path = event.url.pathname.slice(normalizedBasePath.length).replace(trailingSlashes, '');
  const fallback = method === 'GET' ? 'other-auth-read' : 'other-auth-write';
  return authEndpoints[method][path] ?? fallback;
}

export function usesUserRateLimit(operation: AuthOperation): boolean {
  const policy = policies[operation];
  return 'perUser' in policy && policy.perUser;
}

async function allowRequest(event: RequestEvent, operation: AuthOperation): Promise<boolean | undefined> {
  try {
    const userId = usesUserRateLimit(operation) ? event.locals.user?.id : undefined;
    const actor = userId ? `user:${userId}` : `ip:${event.getClientAddress()}`;
    const { success } = await env[policies[operation].binding].limit({ key: `${operation}:${actor}` });
    return success;
  } catch {
    console.error({ code: 'AUTH_RATE_LIMIT_UNAVAILABLE' });
  }
}

export async function limitAuthRequest(event: RequestEvent, operation: AuthOperation): Promise<Response | undefined> {
  const allowed = await allowRequest(event, operation);

  if (allowed === true) return;
  const unavailable = allowed === undefined;
  return json(
    {
      code: unavailable ? 'AUTH_RATE_LIMIT_UNAVAILABLE' : 'TOO_MANY_REQUESTS',
      message: unavailable ? unavailableMessage : limitedMessage
    },
    { status: unavailable ? 503 : 429, headers: { 'cache-control': 'no-store' } }
  );
}

export async function checkRateLimit(
  operation: AuthOperation,
  issueField?: (message: string) => { message: string }
): Promise<void> {
  const allowed = await allowRequest(getRequestEvent(), operation);

  if (allowed === true) return;
  if (allowed === undefined) error(503, unavailableMessage);
  if (issueField) invalid(issueField(limitedMessage));
  error(429, limitedMessage);
}
