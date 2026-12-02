import type { RequestEvent } from '@sveltejs/kit';

import { getRequestEvent } from '$app/server';

import { error, invalid, json } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';

const limitedMessage = 'Too many attempts. Try again shortly.';
const unavailableMessage = 'Authentication is temporarily unavailable. Try again shortly.';

async function allowRequest(event: RequestEvent, binding: RateLimit): Promise<boolean | undefined> {
  try {
    const { success } = await binding.limit({ key: event.getClientAddress() });
    return success;
  } catch {
    console.error({ code: 'AUTH_RATE_LIMIT_UNAVAILABLE' });
  }
}

export async function limitAuthRequest(event: RequestEvent): Promise<Response | undefined> {
  const read = event.request.method === 'GET' || event.request.method === 'HEAD';
  const allowed = await allowRequest(event, read ? env.AUTH_READ_LIMIT : env.AUTH_ATTEMPT_LIMIT);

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

export async function checkRateLimit(issueField?: (message: string) => { message: string }): Promise<void> {
  const allowed = await allowRequest(getRequestEvent(), env.AUTH_ATTEMPT_LIMIT);

  if (allowed === true) return;
  if (allowed === undefined) error(503, unavailableMessage);
  if (issueField) invalid(issueField(limitedMessage));
  error(429, limitedMessage);
}
