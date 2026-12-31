import { form, getRequestEvent } from '$app/server';

import { redirect } from '@sveltejs/kit';
import * as v from 'valibot';

import { localeCookie, locales } from '#lib/config/messages/locale.ts';

const preferenceSchema = v.object({
  locale: v.picklist(locales),
  returnTo: v.pipe(v.string(), v.startsWith('/'))
});

export const setLocalePreference = form(preferenceSchema, ({ locale, returnTo }) => {
  const { cookies, url } = getRequestEvent();

  cookies.set(localeCookie, locale, { path: '/', maxAge: 60 * 60 * 24 * 365, sameSite: 'lax' });

  const destination = URL.parse(returnTo, url);
  if (destination?.origin !== url.origin || destination.pathname.startsWith('//')) redirect(303, '/');

  redirect(303, destination.pathname + destination.search);
});
