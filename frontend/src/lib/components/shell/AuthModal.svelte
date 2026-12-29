<script>
  import { tick } from 'svelte';
  import { createPageStore } from '$lib/stores/page.svelte';
  import { UiButton, UiInput, UiLabel } from '$lib/components/base';
  import LoginForm from '$lib/components/login-form.svelte';
  import SignupForm from '$lib/components/signup-form.svelte';
  import { t, translateNow } from '$lib/i18n/index';
  import { apiJson } from '$lib/services/http';
  import { setSession } from '$lib/stores/auth';
  import AuthCardShell from './AuthCardShell.svelte';

  const page = createPageStore();

  let {
    open = $bindable(false),
    preferredTab = 'login',
    requestId = 0,
    termsHref = '/info?tab=legal&doc=terms',
    privacyHref = '/info?tab=legal&doc=privacy'
  } = $props();

  let loginEmail = $state('');
  let loginPassword = $state('');
  let regEmail = $state('');
  let regPassword = $state('');
  let regPasswordConfirm = $state('');
  let regFirstName = $state('');
  let regLastName = $state('');
  let regCode = $state('');
  let regAcceptTerms = true;
  let regAcceptPrivacy = true;
  let registerPendingEmail = $state('');
  let registerStartInFlight = $state(false);
  let registerCodeReady = $state(false);
  let resetEmail = $state('');
  let resetToken = $state('');
  let resetNewPassword = $state('');
  let status = $state('');
  let authTab = $state('login');
  let resetMode = $state(false);
  let handledRegisterToken = '';
  let handledResetToken = '';
  let lastHandledRequestId = $state();
  let modalEl = $state(null);
  let hadOpenState = $state();
  let authModalWidthClass = $derived(registerPendingEmail
    ? 'auth-modal w-full max-w-sm md:max-w-4xl'
    : resetMode
      ? 'auth-modal w-full max-w-sm md:max-w-3xl'
      : 'auth-modal w-full max-w-sm md:max-w-4xl');

  function closeAuth() {
    open = false;
  }

  function closeOnKeydown(event) {
    if (event.key === 'Escape') {
      closeAuth();
      return;
    }
    if (event.key !== 'Tab') return;
    const controls = modalEl?.querySelectorAll('button:enabled, input:enabled, a[href]');
    if (!controls?.length) return;
    const first = controls[0];
    const last = controls[controls.length - 1];
    if (event.shiftKey && (event.target === first || event.target === modalEl)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && event.target === last) {
      event.preventDefault();
      first.focus();
    }
  }

  function focusAuthPanel() {
    void tick().then(() => modalEl?.focus());
  }

  function showAuthTab(tab) {
    focusAuthPanel();
    authTab = tab === 'register' ? 'register' : 'login';
    resetMode = false;
    status = '';
  }

  function openResetMode() {
    focusAuthPanel();
    resetMode = true;
    authTab = 'login';
    status = '';
  }

  async function submitLogin(event) {
    event.preventDefault();
    status = translateNow('header.status.loginInProgress');
    try {
      const data = await apiJson('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: loginEmail, password: loginPassword })
      });
      setSession({ authenticated: true, user: data.user, csrfToken: data.csrfToken });
      status = translateNow('header.status.loginDone');
      loginPassword = '';
      closeAuth();
    } catch (error) {
      status = String(error.message || translateNow('header.status.loginFailed'));
    }
  }

  async function submitRegisterStart(event) {
    event.preventDefault();
    if (registerStartInFlight) return;

    const email = String(regEmail || '').trim();
    const password = String(regPassword || '');
    const passwordConfirm = String(regPasswordConfirm || '');

    if (!email) {
      status = translateNow('header.status.registerNeedEmail');
      return;
    }
    if (password.length < 8) {
      status = translateNow('header.status.registerPasswordMin');
      return;
    }
    if (password !== passwordConfirm) {
      status = translateNow('header.status.registerPasswordMismatch');
      return;
    }
    registerPendingEmail = email;
    registerCodeReady = false;
    registerStartInFlight = true;
    status = translateNow('header.status.registerCodeSending');

    try {
      await apiJson('/api/register/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email,
          password,
          firstName: regFirstName,
          lastName: regLastName,
          acceptTerms: regAcceptTerms,
          acceptPrivacy: regAcceptPrivacy
        })
      });
      registerCodeReady = true;
      status = translateNow('header.status.registerCodeSent');
    } catch (error) {
      registerPendingEmail = '';
      registerCodeReady = false;
      regCode = '';
      status = String(error.message || translateNow('header.status.registerStartFailed'));
    } finally {
      registerStartInFlight = false;
    }
  }

  async function submitRegisterConfirm(event) {
    event.preventDefault();
    if (!registerCodeReady) {
      status = translateNow('header.status.registerCodeSending');
      return;
    }
    status = translateNow('header.status.confirmingCode');
    try {
      const data = await apiJson('/api/register/confirm-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: registerPendingEmail, code: regCode })
      });
      setSession({ authenticated: true, user: data.user, csrfToken: data.csrfToken });
      status = translateNow('header.status.registerConfirmed');
      closeAuth();
    } catch (error) {
      status = String(error.message || translateNow('header.status.confirmCodeFailed'));
    }
  }

  async function submitResetRequest(event) {
    event.preventDefault();
    status = translateNow('header.status.resetSending');
    try {
      await apiJson('/api/password-reset/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: resetEmail })
      });
      status = translateNow('header.status.resetRequested');
    } catch (error) {
      status = String(error.message || translateNow('header.status.resetRequestFailed'));
    }
  }

  async function submitResetConfirm(event) {
    event.preventDefault();
    status = translateNow('header.status.resetConfirming');
    try {
      await apiJson('/api/password-reset/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: resetToken, newPassword: resetNewPassword })
      });
      status = translateNow('header.status.resetDone');
      resetToken = '';
      resetNewPassword = '';
      resetMode = false;
      authTab = 'login';
    } catch (error) {
      status = String(error.message || translateNow('header.status.resetFailed'));
    }
  }

  function stripAuthQueryParams(params) {
    if (typeof window === 'undefined') return;
    const next = new URL(window.location.href);
    let changed = false;
    for (const key of params) {
      if (next.searchParams.has(key)) {
        next.searchParams.delete(key);
        changed = true;
      }
    }
    if (!changed) return;
    const query = next.searchParams.toString();
    const suffix = query ? `?${query}` : '';
    window.history.replaceState(window.history.state, '', `${next.pathname}${suffix}${next.hash}`);
  }

  async function handleRegisterTokenFromQuery(rawToken) {
    const token = String(rawToken || '').trim();
    if (!token || token === handledRegisterToken) return;
    handledRegisterToken = token;
    status = translateNow('header.status.registerLinkConfirming');
    try {
      const data = await apiJson('/api/register/confirm-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token })
      });
      setSession({ authenticated: true, user: data.user, csrfToken: data.csrfToken });
      status = translateNow('header.status.registerConfirmed');
      open = false;
    } catch (error) {
      status = String(error.message || translateNow('header.status.registerLinkFailed'));
      authTab = 'register';
      open = true;
    } finally {
      stripAuthQueryParams(['registerToken']);
    }
  }

  function handleResetTokenFromQuery(rawToken) {
    const token = String(rawToken || '').trim();
    if (!token || token === handledResetToken) return;
    handledResetToken = token;
    resetToken = token;
    resetMode = true;
    authTab = 'login';
    open = true;
    stripAuthQueryParams(['resetToken', 'reset', 'auth']);
  }

  $effect.pre(() => {
    if (requestId && requestId !== lastHandledRequestId) {
      lastHandledRequestId = requestId;
      authTab = preferredTab === 'register' ? 'register' : 'login';
      resetMode = false;
      registerPendingEmail = '';
      registerCodeReady = false;
      regCode = '';
      status = '';
      open = true;
    }
  });
  $effect.pre(() => {
    const registerTokenFromQuery = $page.url.searchParams.get('registerToken');
    if (registerTokenFromQuery) {
      handleRegisterTokenFromQuery(registerTokenFromQuery);
    }
  });
  $effect.pre(() => {
    const resetTokenFromQuery = $page.url.searchParams.get('resetToken') || $page.url.searchParams.get('reset');
    if (resetTokenFromQuery) {
      handleResetTokenFromQuery(resetTokenFromQuery);
    }
  });
  $effect.pre(() => {
    if (open && !hadOpenState) {
      hadOpenState = true;
      focusAuthPanel();
    } else if (!open && hadOpenState) {
      hadOpenState = false;
    }
  });
</script>

{#if open}
  <div class={['auth-backdrop', { 'auth-backdrop-mobile-top': registerPendingEmail || resetMode || authTab === 'register' }]}>
    <button
      type="button"
      class="auth-dismiss-layer"
      tabindex="-1"
      aria-label={$t('common.close')}
      onclick={closeAuth}
    ></button>

    <div
      class={authModalWidthClass}
      bind:this={modalEl}
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      tabindex="-1"
      onkeydown={closeOnKeydown}
    >
      {#if registerPendingEmail}
        <AuthCardShell
          imageUrl="/images/auth/register.webp"
          title={$t('header.confirmRegistration')}
          subtitle={$t('header.authConfirmSubtitle')}
          bodyClassName="grid content-center"
          onclose={closeAuth}
        >
          <form class="auth-stage-form" onsubmit={submitRegisterConfirm}>
            <UiInput aria-label={$t('header.email')} value={registerPendingEmail} readonly />
            <UiInput
              aria-label={$t('header.confirmCode')}
              bind:value={regCode}
              inputmode="numeric"
              maxlength="6"
              placeholder="123456"
              required
            />
            <UiButton type="submit" className="w-full" disabled={!registerCodeReady}>
              {$t('header.confirmCode')}
            </UiButton>
          </form>
        </AuthCardShell>
      {:else if resetMode}
        <AuthCardShell
          imageUrl="/images/auth/recovery.webp"
          title={$t('header.changePassword')}
          subtitle={$t('header.authResetSubtitle')}
          bodyClassName="grid content-center"
          onclose={closeAuth}
        >
          <div class="auth-stage-stack">
            <form class="auth-stage-form" onsubmit={submitResetRequest}>
              <div class="grid gap-1.5">
                <UiLabel for="resetEmail">{$t('header.emailAccount')}</UiLabel>
                <UiInput id="resetEmail"
                  bind:value={resetEmail}
                  type="email"
                  required
                  autocomplete="email"
                />
              </div>
              <UiButton variant="secondary" type="submit" className="w-full">
                {$t('header.sendResetLink')}
              </UiButton>
            </form>

            <div class="auth-stage-divider" aria-hidden="true"></div>

            <form class="auth-stage-form" onsubmit={submitResetConfirm}>
              <div class="grid gap-1.5">
                <UiLabel for="resetToken">{$t('header.resetToken')}</UiLabel>
                <UiInput id="resetToken" bind:value={resetToken} required />
              </div>
              <div class="grid gap-1.5">
                <UiLabel for="resetNewPassword">{$t('header.newPassword')}</UiLabel>
                <UiInput id="resetNewPassword"
                  bind:value={resetNewPassword}
                  type="password"
                  required
                  autocomplete="new-password"
                />
              </div>
              <UiButton type="submit" className="w-full">
                {$t('header.changePassword')}
              </UiButton>
            </form>

            <button type="button" class="auth-stage-link" onclick={() => showAuthTab('login')}>
              {$t('header.login')}
            </button>
          </div>
        </AuthCardShell>
      {:else if authTab === 'register'}
        <SignupForm
          bind:firstName={regFirstName}
          bind:lastName={regLastName}
          bind:email={regEmail}
          bind:password={regPassword}
          bind:passwordConfirm={regPasswordConfirm}
          {termsHref}
          {privacyHref}
          pending={registerStartInFlight}
          onsubmit={submitRegisterStart}
          onclose={closeAuth}
          onswitch={() => showAuthTab('login')}
        />
      {:else}
        <LoginForm
          bind:email={loginEmail}
          bind:password={loginPassword}
          {termsHref}
          {privacyHref}
          onsubmit={submitLogin}
          onforgot={openResetMode}
          onclose={closeAuth}
          onswitch={() => showAuthTab('register')}
        />
      {/if}

      {#if status}
        <p class="status" role="status">{status}</p>
      {/if}
    </div>
  </div>
{/if}

<style>
  .auth-backdrop {
    position: fixed;
    inset: 0;
    z-index: 1200;
    display: grid;
    place-items: center;
    padding: 1rem;
    overflow-y: auto;
    overscroll-behavior: contain;
    -webkit-overflow-scrolling: touch;
    background: rgba(8, 17, 31, 0.72);
    pointer-events: auto;
  }

  .auth-dismiss-layer {
    position: absolute;
    inset: 0;
    border: 0;
    padding: 0;
    background: transparent;
  }

  .auth-modal {
    position: relative;
    z-index: 1;
    pointer-events: auto;
  }

  .auth-modal:focus {
    outline: none;
  }

  .auth-stage-stack,
  .auth-stage-form {
    display: grid;
    gap: 0.9rem;
  }

  .auth-stage-divider {
    height: 1px;
    background: var(--panel-border);
    opacity: 0.75;
  }

  .auth-stage-link {
    justify-self: start;
    border: 0;
    padding: 0;
    background: transparent;
    color: var(--accent-ink);
    font-size: 0.88rem;
    font-weight: 700;
    cursor: pointer;
  }

  .status {
    margin: 0.85rem 0 0;
    padding: 0.8rem 0.95rem;
    border-radius: 1rem;
    border: 1px solid var(--panel-border);
    background: var(--panel-solid);
    color: var(--muted-strong);
    font-size: 0.85rem;
    line-height: 1.45;
  }

  @media (max-width: 767px) {
    .auth-backdrop-mobile-top {
      place-items: start center;
      padding-top: 1rem;
    }

    .auth-backdrop {
      padding-bottom: calc(1rem + env(safe-area-inset-bottom, 0px));
    }

    .auth-modal {
      width: 100%;
    }
  }
</style>
