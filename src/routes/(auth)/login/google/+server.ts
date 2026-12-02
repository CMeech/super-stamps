import type { RequestEvent } from '@sveltejs/kit';

import { getAuth } from '#lib/server/auth.ts';
import { checkRateLimit } from '#lib/server/rate-limit.ts';
import { getSafeChallengeNext } from '#lib/server/security.ts';

export async function GET({ url }: RequestEvent) {
  await checkRateLimit('oauth-sign-in');

  const callbackURL = getSafeChallengeNext(url.searchParams.get('next'), '/dashboard');

  try {
    const response = await getAuth().api.signInSocial({
      body: {
        provider: 'google',
        callbackURL
      }
    });

    return new Response(null, {
      status: 302,
      headers: {
        Location: response.url?.toString() ?? '/login'
      }
    });
  } catch (error) {
    console.error(error);
    return new Response(null, {
      status: 500,
      headers: {
        Location: '/login'
      }
    });
  }
}
