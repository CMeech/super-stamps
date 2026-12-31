<script lang="ts">
  import type { Locale } from '#lib/config/messages/locale.ts';

  import { setLocalePreference } from '#remote/locale.remote.ts';

  import { useRemoteForm } from '#lib/hooks/use-remote-form.ts';

  import { Button } from '#components/ui/button/index.ts';

  import { translate } from '#messages';

  let { locale, returnTo }: { locale: Locale; returnTo: string } = $props();

  const formKey = $props.id();
  const preferenceForm = useRemoteForm(setLocalePreference, formKey);
  const nextLocale = $derived(locale === 'en-CA' ? 'fr-CA' : 'en-CA');
  const label = $derived(nextLocale === 'fr-CA' ? 'Français' : 'English');
</script>

<form {...preferenceForm}>
  <input {...preferenceForm.fields.locale.as('hidden', nextLocale)} />
  <input {...preferenceForm.fields.returnTo.as('hidden', returnTo)} />
  <Button
    type="submit"
    variant="ghost"
    size="sm"
    disabled={!!preferenceForm.pending}
    aria-label={translate(locale, 'general.switchLanguage', { language: label })}
  >
    <span lang={nextLocale}>{label}</span>
  </Button>
</form>
