import type { Locale } from './locale.ts';

import { frenchMessages } from './fr-ca.ts';
import { defaultLocale } from './locale.ts';
import messages from './messages.json';

export const general = messages.general;
export const pages = messages.pages;
export const auth = messages.auth;
export const settings = messages.settings;

export default messages;

type PluralMessage = { other: string } & Partial<Record<Intl.LDMLPluralRule, string>>;
type MessageEntry = string | PluralMessage;

type MessageKeys<Catalog> = {
  [Key in keyof Catalog & string]: Catalog[Key] extends MessageEntry ? Key : `${Key}.${MessageKeys<Catalog[Key]>}`;
}[keyof Catalog & string];

export type MessageKey = MessageKeys<typeof messages>;

export type TranslationCatalog = Partial<Record<MessageKey, MessageEntry>>;

interface MessageArguments {
  count?: number;
  [name: string]: string | number | undefined;
}

function englishMessage(key: MessageKey): MessageEntry | undefined {
  let entry: unknown = messages;
  for (const part of key.split('.')) {
    if (!entry || typeof entry !== 'object' || !Object.hasOwn(entry, part)) return;
    entry = (entry as Record<string, unknown>)[part];
  }
  if (typeof entry === 'string') return entry;
  if (entry && typeof entry === 'object' && 'other' in entry && typeof entry.other === 'string') {
    return entry as PluralMessage;
  }
}

export function translate(locale: Locale, key: MessageKey, args: MessageArguments = {}): string {
  const frenchTranslation = locale === 'fr-CA' && Object.hasOwn(frenchMessages, key) ? frenchMessages[key] : undefined;
  const catalogLocale = frenchTranslation === undefined ? defaultLocale : locale;
  const entry = frenchTranslation ?? englishMessage(key) ?? general.error;
  const category =
    typeof entry === 'string' || args.count === undefined
      ? 'other'
      : new Intl.PluralRules(catalogLocale).select(args.count);
  const template = typeof entry === 'string' ? entry : (entry[category] ?? entry.other);
  return template.replace(/\{([a-zA-Z][a-zA-Z0-9_]*)\}/g, (placeholder, name: string) => {
    const value = Object.hasOwn(args, name) ? args[name] : undefined;
    if (typeof value === 'number') return new Intl.NumberFormat(locale).format(value);
    // if the translation exists, remove the placeholder, otherwise keep it
    return value ?? placeholder;
  });
}
