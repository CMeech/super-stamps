export const locales = ['en-CA', 'fr-CA'] as const;
export type Locale = (typeof locales)[number];

export const defaultLocale: Locale = 'en-CA';
export const localeCookie = 'superstamps-locale';

// Match one Accept-Language entry, such as `fr-CA;q=0.8` (tag `fr-CA`, weight `0.8`).
// A bare tag such as `en-CA` has an implicit weight of 1. Wildcards are ignored.
// There may be multiple entries per the spec of the header
const languageRange = /^([a-z]{1,8}(?:-[a-z0-9]{1,8})*)(?:\s*;\s*q=(0(?:\.\d{0,3})?|1(?:\.0{0,3})?))?$/i;

export function resolveLocale(preference: string | undefined, acceptLanguage: string | null): Locale {
  const explicit = locales.find((locale) => locale === preference);
  if (explicit) return explicit;

  const ranges = (acceptLanguage ?? '').split(',').flatMap((entry) => {
    const match = languageRange.exec(entry.trim());
    if (!match) return [];
    const [, tag, quality = '1'] = match;
    return [{ tag: tag.toLowerCase(), quality: Number(quality) }];
  });

  const excluded = new Set(ranges.filter(({ quality }) => quality === 0).map(({ tag }) => tag));
  for (const { tag, quality } of ranges.sort((a, b) => b.quality - a.quality)) {
    if (quality === 0 || excluded.has(tag)) continue;

    const language = tag.split('-')[0];
    const locale = locales.find((supported) => supported.toLowerCase().startsWith(`${language}-`));
    if (locale && !excluded.has(locale.toLowerCase()) && (!excluded.has(language) || tag === locale.toLowerCase())) {
      return locale;
    }
  }

  return defaultLocale;
}
