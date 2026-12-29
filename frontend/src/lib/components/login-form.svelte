<script>
  import { UiButton, UiInput, UiLabel } from '$lib/components/base';
  import { t } from '$lib/i18n/index';
  import AuthCardShell from '$lib/components/shell/AuthCardShell.svelte';

  let {
    email = $bindable(''),
    password = $bindable(''),
    termsHref = '/info?tab=legal&doc=terms',
    privacyHref = '/info?tab=legal&doc=privacy',
    onsubmit = undefined,
    onforgot = undefined,
    onclose = undefined,
    onswitch = undefined
  } = $props();

  function handleSubmit(event) {
    onsubmit?.(event);
  }
</script>

<div class="flex flex-col gap-4">
  <AuthCardShell
    imageUrl="/images/auth/login.webp"
    title={$t('header.tabLogin')}
    subtitle={$t('header.authLoginSubtitle')}
    {onclose}
  >
    <form class="grid gap-5" onsubmit={handleSubmit}>
      <div class="grid gap-4">
        <div class="grid gap-1.5">
          <UiLabel for="auth-login-email">{$t('header.email')}</UiLabel>
          <UiInput
            id="auth-login-email"
            type="email"
            bind:value={email}
            placeholder="m@example.com"
            autocomplete="email"
            required
          />
        </div>

        <div class="grid gap-1.5">
          <div class="flex items-baseline justify-between gap-2">
            <UiLabel for="auth-login-password">{$t('header.password')}</UiLabel>
            <button
              type="button"
              class="auth-link-inline"
              onclick={() => onforgot?.()}
            >
              {$t('header.forgotPassword')}
            </button>
          </div>
          <UiInput
            id="auth-login-password"
            type="password"
            bind:value={password}
            autocomplete="current-password"
            required
          />
        </div>
      </div>

      <div class="grid gap-3">
        <UiButton type="submit" className="w-full">{$t('header.login')}</UiButton>

        <p class="m-0 text-center text-sm ui-text-muted">
          {$t('header.authNoAccount')}
          <button
            type="button"
            class="auth-link-inline font-bold ui-text-emphasis"
            onclick={() => onswitch?.()}
          >
            {$t('header.tabRegister')}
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
