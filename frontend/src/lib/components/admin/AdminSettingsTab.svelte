<script>
  import { onMount } from 'svelte';

  import { UiButton, UiCheckbox, UiInput, UiLabel, UiSelect } from '$lib/components/base';
  import { t, translateNow } from '$lib/i18n/index';
  import { apiJson } from '$lib/services/http';
  import {
    DEFAULT_CUSTOM_BASEMAP_URL,
    normalizeBasemapApiKey,
    normalizeBasemapProvider,
    normalizeCustomBasemapUrl
  } from '$lib/services/map/basemap-config.js';

  let { isMasterAdmin = false } = $props();

  const msg = (error, fallback) => String(error?.message || fallback);

  const DEFAULT_GENERAL = {
    appDisplayName: 'archimap',
    appBaseUrl: '',
    registrationEnabled: true,
    userEditRequiresPermission: true,
    metricsToken: '',
    basemapProvider: 'carto',
    maptilerApiKey: '',
    customBasemapUrl: DEFAULT_CUSTOM_BASEMAP_URL,
    customBasemapApiKey: ''
  };

  function normalizeGeneralConfig(value = {}) {
    return {
      ...DEFAULT_GENERAL,
      ...value,
      basemapProvider: normalizeBasemapProvider(value.basemapProvider),
      maptilerApiKey: normalizeBasemapApiKey(value.maptilerApiKey),
      customBasemapUrl: normalizeCustomBasemapUrl(value.customBasemapUrl, DEFAULT_GENERAL.customBasemapUrl),
      customBasemapApiKey: normalizeBasemapApiKey(value.customBasemapApiKey)
    };
  }

  let general = $state({
    ...DEFAULT_GENERAL
  });
  let generalLoading = $state(false);
  let generalStatus = $state('');
  let basemapProviderItems = $derived([
    {
      value: 'carto',
      label: $t('admin.settings.basemapProviderCarto')
    },
    {
      value: 'maptiler',
      label: $t('admin.settings.basemapProviderMaptiler')
    },
    {
      value: 'custom',
      label: $t('admin.settings.basemapProviderCustom')
    }
  ]);

  let smtp = $state({
    url: '',
    host: '',
    port: 587,
    secure: false,
    user: '',
    pass: '',
    from: '',
    hasPassword: false
  });
  let smtpLoading = $state(false);
  let smtpStatus = $state('');
  let smtpTestEmail = $state('');

  async function loadGeneral() {
    generalLoading = true;
    generalStatus = translateNow('admin.loading');

    try {
      const data = await apiJson('/api/admin/app-settings/general');
      general = normalizeGeneralConfig(data?.item?.general || general);
      generalStatus = '';
    } catch (error) {
      generalStatus = msg(error, translateNow('admin.settings.loadGeneralFailed'));
    } finally {
      generalLoading = false;
    }
  }

  async function saveGeneral(event) {
    event.preventDefault();
    if (general.basemapProvider === 'maptiler' && String(general.maptilerApiKey || '').trim() === '') {
      generalStatus = translateNow('admin.settings.maptilerApiKeyRequired');
      return;
    }
    if (general.basemapProvider === 'custom' && String(general.customBasemapUrl || '').trim() === '') {
      generalStatus = translateNow('admin.settings.customBasemapUrlRequired');
      return;
    }
    generalLoading = true;
    generalStatus = translateNow('admin.settings.saving');

    try {
      const data = await apiJson('/api/admin/app-settings/general', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ general })
      });
      general = normalizeGeneralConfig(data?.item?.general || general);
      if (typeof window !== 'undefined') {
        window.__ARCHIMAP_CONFIG = window.__ARCHIMAP_CONFIG || {};
        window.__ARCHIMAP_CONFIG.basemap = {
          provider: general.basemapProvider,
          maptilerApiKey: general.maptilerApiKey,
          customBasemapUrl: general.customBasemapUrl,
          customBasemapApiKey: general.customBasemapApiKey
        };
      }
      generalStatus = translateNow('admin.settings.saved');
    } catch (error) {
      generalStatus = msg(error, translateNow('admin.settings.saveGeneralFailed'));
    } finally {
      generalLoading = false;
    }
  }

  async function loadSmtp() {
    smtpLoading = true;
    smtpStatus = translateNow('admin.loading');

    try {
      const data = await apiJson('/api/admin/app-settings/smtp');
      const value = data?.item?.smtp || {};
      smtp = {
        url: String(value.url || ''),
        host: String(value.host || ''),
        port: Number(value.port || 587),
        secure: Boolean(value.secure),
        user: String(value.user || ''),
        pass: '',
        from: String(value.from || ''),
        hasPassword: Boolean(value.hasPassword)
      };
      smtpStatus = '';
    } catch (error) {
      smtpStatus = msg(error, translateNow('admin.settings.loadSmtpFailed'));
    } finally {
      smtpLoading = false;
    }
  }

  async function saveSmtp(event) {
    event.preventDefault();
    smtpLoading = true;
    smtpStatus = translateNow('admin.settings.saving');

    try {
      await apiJson('/api/admin/app-settings/smtp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ smtp: { ...smtp, keepPassword: String(smtp.pass || '').trim() === '' } })
      });
      smtp.pass = '';
      smtpStatus = translateNow('admin.settings.smtpSaved');
    } catch (error) {
      smtpStatus = msg(error, translateNow('admin.settings.saveSmtpFailed'));
    } finally {
      smtpLoading = false;
    }
  }

  async function testSmtp() {
    smtpLoading = true;
    smtpStatus = translateNow('admin.settings.smtpTesting');

    try {
      const data = await apiJson('/api/admin/app-settings/smtp/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          testEmail: smtpTestEmail,
          smtp: { ...smtp, keepPassword: String(smtp.pass || '').trim() === '' }
        })
      });
      smtpStatus = String(data?.message || translateNow('admin.settings.smtpTestSent'));
    } catch (error) {
      smtpStatus = msg(error, translateNow('admin.settings.smtpTestFailed'));
    } finally {
      smtpLoading = false;
    }
  }

  onMount(() => {
    if (!isMasterAdmin) return;
    void loadGeneral();
    void loadSmtp();
  });
</script>

{#if !isMasterAdmin}
  <p class="mt-3 text-sm ui-text-muted">{$t('admin.settings.masterOnly')}</p>
{:else}
  <div class="mt-3 grid gap-4 lg:grid-cols-2">
    <form class="min-w-0 space-y-4 rounded-xl border ui-border ui-surface-base p-5" onsubmit={saveGeneral}>
      <h3 class="text-base font-bold ui-text-strong">{$t('admin.settings.generalTitle')}</h3>
      <div class="grid min-w-0 gap-1.5">
        <UiLabel for="general-appDisplayName">{$t('admin.settings.appNamePlaceholder')}</UiLabel>
        <UiInput id="general-appDisplayName" bind:value={general.appDisplayName} />
      </div>
      <div class="grid min-w-0 gap-1.5">
        <UiLabel for="general-appBaseUrl">{$t('admin.settings.baseUrlLabel')}</UiLabel>
        <UiInput id="general-appBaseUrl" bind:value={general.appBaseUrl} placeholder={$t('admin.settings.baseUrlPlaceholder')} />
      </div>
      <label class="flex items-center gap-2 text-sm ui-text-body"
        ><UiCheckbox bind:checked={general.registrationEnabled} />
        {$t('admin.settings.registrationEnabled')}</label
      >
      <label class="flex items-center gap-2 text-sm ui-text-body"
        ><UiCheckbox bind:checked={general.userEditRequiresPermission} />
        {$t('admin.settings.editRequiresPermission')}</label
      >
      <div class="space-y-1">
        <div class="text-sm font-semibold ui-text-strong">{$t('admin.settings.basemapTitle')}</div>
        <UiSelect
          items={basemapProviderItems}
          bind:value={general.basemapProvider}
          placeholder={$t('admin.settings.basemapTitle')}
        />
      </div>
      {#if general.basemapProvider === 'maptiler'}
        <div class="space-y-1">
          <div class="text-sm font-semibold ui-text-strong">{$t('admin.settings.maptilerApiKey')}</div>
          <UiInput
            type="password"
            bind:value={general.maptilerApiKey}
            placeholder={$t('admin.settings.maptilerApiKeyPlaceholder')}
          />
          <p class="text-xs ui-text-muted">{$t('admin.settings.basemapHelp')}</p>
        </div>
      {/if}
      {#if general.basemapProvider === 'custom'}
        <div class="space-y-1">
          <div class="text-sm font-semibold ui-text-strong">{$t('admin.settings.customBasemapUrl')}</div>
          <UiInput
            type="text"
            bind:value={general.customBasemapUrl}
            placeholder={$t('admin.settings.customBasemapUrlPlaceholder')}
          />
          <p class="text-xs ui-text-muted">{$t('admin.settings.customBasemapHelp')}</p>
        </div>
        <div class="space-y-1">
          <div class="text-sm font-semibold ui-text-strong">{$t('admin.settings.customBasemapApiKey')}</div>
          <UiInput
            type="password"
            bind:value={general.customBasemapApiKey}
            placeholder={$t('admin.settings.customBasemapApiKeyPlaceholder')}
          />
          <p class="text-xs ui-text-muted">{$t('admin.settings.customBasemapApiKeyHelp')}</p>
        </div>
      {/if}
      <div class="mt-2 text-sm ui-text-muted">
        <div class="font-semibold ui-text-strong">{$t('admin.settings.metricsToken')}:</div>
        <div class="mt-1 grid items-center gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
          <UiInput type="text" aria-label={$t('admin.settings.metricsToken')} className="font-mono text-xs"  readonly value={general.metricsToken || $t('admin.settings.metricsTokenGenerating')} />
          <UiButton type="button" variant="secondary" onclick={() => { general.metricsToken = ''; saveGeneral({preventDefault: () => {}}); }}>{$t('admin.settings.metricsTokenRegenerate')}</UiButton>
        </div>
      </div>
      <UiButton type="submit" className="mt-4" disabled={generalLoading}>{$t('common.save')}</UiButton>
      {#if generalStatus}
        <p class="text-sm ui-text-muted">{generalStatus}</p>
      {/if}
    </form>

    <form class="min-w-0 space-y-4 rounded-xl border ui-border ui-surface-base p-5" onsubmit={saveSmtp}>
      <h3 class="text-base font-bold ui-text-strong">{$t('admin.settings.smtpTitle')}</h3>
      <div class="grid min-w-0 gap-1.5">
        <UiLabel for="smtp-url">{$t('admin.settings.smtpUrl')}</UiLabel>
        <UiInput id="smtp-url" bind:value={smtp.url} />
      </div>
      <div class="grid gap-2 sm:grid-cols-2">
        <div class="grid min-w-0 gap-1.5">
          <UiLabel for="smtp-host">{$t('admin.settings.host')}</UiLabel>
          <UiInput id="smtp-host" bind:value={smtp.host} />
        </div>
        <div class="grid min-w-0 gap-1.5">
          <UiLabel for="smtp-port">{$t('admin.settings.port')}</UiLabel>
          <UiInput id="smtp-port" type="number" min="1" max="65535" bind:value={smtp.port} />
        </div>
      </div>
      <div class="grid min-w-0 gap-1.5">
        <UiLabel for="smtp-user">{$t('admin.settings.user')}</UiLabel>
        <UiInput id="smtp-user" bind:value={smtp.user} />
      </div>
      <div class="grid min-w-0 gap-1.5">
        <UiLabel for="smtp-pass">{$t('admin.settings.password')}</UiLabel>
        <UiInput id="smtp-pass"
        type="password"
        bind:value={smtp.pass}
        placeholder={smtp.hasPassword ? $t('admin.settings.passwordKeep') : $t('admin.settings.password')}
      />
      </div>
      <div class="grid min-w-0 gap-1.5">
        <UiLabel for="smtp-from">{$t('admin.settings.from')}</UiLabel>
        <UiInput id="smtp-from" bind:value={smtp.from} />
      </div>
      <label class="flex items-center gap-2 text-sm ui-text-body"
        ><UiCheckbox bind:checked={smtp.secure} /> {$t('admin.settings.secure')}</label
      >
      <div class="grid items-end gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
        <div class="grid min-w-0 gap-1.5">
          <UiLabel for="smtpTestEmail">{$t('admin.settings.testEmail')}</UiLabel>
          <UiInput id="smtpTestEmail" type="email" bind:value={smtpTestEmail} />
        </div>
        <UiButton type="button" variant="secondary" onclick={testSmtp} disabled={smtpLoading}
          >{$t('admin.settings.smtpTest')}</UiButton
        >
        <UiButton type="submit" disabled={smtpLoading}>{$t('admin.settings.smtpSave')}</UiButton>
      </div>
      {#if smtpStatus}
        <p class="text-sm ui-text-muted">{smtpStatus}</p>
      {/if}
    </form>
  </div>
{/if}
