<script>
  import { UiButton, UiInput, UiLabel } from '$lib/components/base';
  import { t } from '$lib/i18n/index';
  import AuthCardShell from '$lib/components/shell/AuthCardShell.svelte';

  let {
    firstName = $bindable(''),
    lastName = $bindable(''),
    email = $bindable(''),
    password = $bindable(''),
    passwordConfirm = $bindable(''),
    pending = false,
    termsHref = '/info?tab=legal&doc=terms',
    privacyHref = '/info?tab=legal&doc=privacy',
    onsubmit = undefined,
    onclose = undefined,
    onswitch = undefined
  } = $props();

  function handleSubmit(event) {
    onsubmit?.(event);
  }
</script>

<div class="flex flex-col gap-4">
  <AuthCardShell
    imageUrl="/images/auth/register.webp"
    title={$t('header.tabRegister')}
    subtitle={$t('header.authSignupSubtitle')}
    {onclose}
  >
    <form class="grid gap-5" onsubmit={handleSubmit}>
      <div class="grid gap-4">
        <div class="grid gap-4 sm:grid-cols-2">
          <div class="grid gap-1.5">
            <UiLabel for="auth-register-first-name">{$t('account.profile.firstName')}</UiLabel>
            <UiInput
              id="auth-register-first-name"
              type="text"
              bind:value={firstName}
              autocomplete="given-name"
            />
          </div>

          <div class="grid gap-1.5">
            <UiLabel for="auth-register-last-name">{$t('account.profile.lastName')}</UiLabel>
            <UiInput
              id="auth-register-last-name"
              type="text"
              bind:value={lastName}
              autocomplete="family-name"
            />
          </div>
        </div>

        <div class="grid gap-1.5">
          <UiLabel for="auth-register-email">{$t('header.email')} *</UiLabel>
          <UiInput
            id="auth-register-email"
            type="email"
            bind:value={email}
            placeholder="m@example.com"
            autocomplete="email"
            required
          />
        </div>

        <div class="grid gap-4 sm:grid-cols-2">
          <div class="grid gap-1.5">
            <UiLabel for="auth-register-password">{$t('header.password')} *</UiLabel>
            <UiInput
              id="auth-register-password"
              type="password"
              bind:value={password}
              autocomplete="new-password"
              required
            />
          </div>

          <div class="grid gap-1.5">
            <UiLabel for="auth-register-confirm-password">{$t('header.repeatPassword')} *</UiLabel>
            <UiInput
              id="auth-register-confirm-password"
              type="password"
              bind:value={passwordConfirm}
              autocomplete="new-password"
              required
            />
          </div>
        </div>

        <p class="m-0 text-xs ui-text-muted leading-relaxed">{$t('header.authPasswordHint')}</p>
      </div>

      <div class="grid gap-3">
        <UiButton type="submit" className="w-full" disabled={pending}>
          {$t('header.createAccount')}
        </UiButton>

        <p class="m-0 text-center text-sm ui-text-muted">
          {$t('header.authHaveAccount')}
          <button
            type="button"
            class="auth-link-inline font-bold ui-text-emphasis"
            onclick={() => onswitch?.()}
          >
            {$t('header.tabLogin')}
          </button>
        </p>
      </div>
    </form>
  </AuthCardShell>
  <p class="auth-legal-note m-0 px-8 text-center text-xs ui-text-muted text-balance">
    {$t('header.authLegalPrefix')}
    <a class="font-semibold underline underline-offset-2 ui-text-emphasis" href={termsHref} target="_blank" rel="noopener noreferrer">
      {$t('header.termsLink')}
    </a>
    {$t('header.authLegalAnd')}
    <a class="font-semibold underline underline-offset-2 ui-text-emphasis" href={privacyHref} target="_blank" rel="noopener noreferrer">
      {$t('header.privacyLink')}
    </a>.
  </p>
</div>

<style>
  .auth-link-inline {
    cursor: pointer;
    border: 0;
    background: transparent;
    padding: 0;
    font-size: 0.8125rem;
    font-weight: 600;
    line-height: 1.2;
    text-decoration: underline;
    text-underline-offset: 2px;
  }
</style>
