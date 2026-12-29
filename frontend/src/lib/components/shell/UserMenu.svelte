<script>
  import { prefersReducedMotion } from 'svelte/motion';
  import { onDestroy, onMount } from 'svelte';
  import { fly } from 'svelte/transition';
  import PaintbrushVertical from '@lucide/svelte/icons/paintbrush-vertical';
  import { UiButton, UiSelect, UiSwitch } from '$lib/components/base';
  import ArchitectureIcon from '$lib/components/icons/ArchitectureIcon.svelte';
  import Buildings3dIcon from '$lib/components/icons/Buildings3dIcon.svelte';
  import BuildingPartsIcon from '$lib/components/icons/BuildingPartsIcon.svelte';
  import MoonIcon from '$lib/components/icons/MoonIcon.svelte';
  import SunIcon from '$lib/components/icons/SunIcon.svelte';
  import { logoutSession } from '$lib/services/auth-session';
  import { availableLocales, locale, setLocale, t, translateNow } from '$lib/i18n/index';
  import { session } from '$lib/stores/auth';
  import { buildingFiltersActive } from '$lib/stores/filters';
  import {
    mapBuildingPartsVisible,
    mapBuildingColorsEnabled,
    mapBuildings3dEnabled,
    mapLabelsVisible,
    setMapBuildingPartsVisible,
    setMapBuildingColorsEnabled,
    setMapBuildings3dEnabled,
    setMapLabelsVisible,
    syncMapVisibilityFromStorage
  } from '$lib/stores/map';
  import { getUserInitials, getUserLabel } from '$lib/utils/user-display';
  import { getEffectiveBuildingPartsVisibility } from '$lib/services/map/building-3d-stack';

  let { onclose = undefined, onOpenAuth = undefined, open = false, primaryLinks = [] } = $props();

  let darkTheme = $state(false);
  let themeObserver = null;
  let localeItems = $derived(availableLocales.map((item) => ({
    value: item,
    label: $t(`locale.${item}`)
  })));
  let effectiveBuildingPartsVisible = $derived(getEffectiveBuildingPartsVisibility({
    buildingPartsVisible: $mapBuildingPartsVisible,
    buildings3dEnabled: $mapBuildings3dEnabled
  }));
  let logoutPending = $state(false);
  let logoutError = $state(false);

  let userInitials = $derived(getUserInitials($session.user));
  let menuIdentityLabel = $derived($session.authenticated ? getUserLabel($session.user) : $t('common.appName'));
  let menuIdentityMeta = $derived($session.authenticated ? String($session.user?.email || '').trim() : $t('header.authTitle'));

  function closePanel() {
    onclose?.();
  }

  function requestAuth(tab) {
    onOpenAuth?.(tab);
  }

  function getCurrentTheme() {
    return String(document.documentElement.getAttribute('data-theme') || '').toLowerCase() === 'dark' ? 'dark' : 'light';
  }

  function applyTheme(theme) {
    const next = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', next);
    darkTheme = next === 'dark';
    try {
      localStorage.setItem('archimap-theme', next);
    } catch {
      // ignore
    }
  }

  function applyLabelsVisibility(visible) {
    setMapLabelsVisible(Boolean(visible));
  }

  function applyBuildingPartsVisibility(visible) {
    setMapBuildingPartsVisible(Boolean(visible));
  }

  function applyBuildings3dEnabled(visible) {
    setMapBuildings3dEnabled(Boolean(visible));
  }

  async function logout() {
    if (logoutPending) return;
    logoutPending = true;
    logoutError = false;
    try {
      await logoutSession();
      closePanel();
    } catch {
      logoutError = true;
    } finally {
      logoutPending = false;
    }
  }

  onMount(() => {
    darkTheme = getCurrentTheme() === 'dark';
    syncMapVisibilityFromStorage();
    themeObserver = new MutationObserver(() => {
      darkTheme = getCurrentTheme() === 'dark';
    });
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  });

  onDestroy(() => {
    if (themeObserver) {
      themeObserver.disconnect();
      themeObserver = null;
    }
  });
</script>

{#if open}
  <div
    class="menu"
    in:fly={{ x: 10, y: -8, duration: prefersReducedMotion.current ? 0 : 190, opacity: 0.2 }}
    out:fly={{ x: 10, y: -8, duration: prefersReducedMotion.current ? 0 : 170, opacity: 0.2 }}
  >
    {#if $session.authenticated}
      <div class="menu-identity">
        <span class="menu-avatar menu-avatar-large">{userInitials}</span>
        <div class="menu-identity-copy">
          <strong>{menuIdentityLabel}</strong>
          <span>{menuIdentityMeta}</span>
        </div>
      </div>
    {/if}

    {#if !$session.authenticated}
      <div class="menu-auth-actions">
        <UiButton type="button" className="w-full" onclick={() => requestAuth('login')}>
          {$t('header.loginRegister')}
        </UiButton>
      </div>
    {/if}

    <div class="menu-links">
      {#each primaryLinks as link (link.href)}
        <a href={link.href} aria-current={link.active ? 'page' : undefined} class={{ active: link.active }} onclick={closePanel}>{link.label}</a>
      {/each}
    </div>

    <div class="toggle-row toggle-row-locale">
      <span class="toggle-row-label">{$t('locale.label')}</span>
      <div data-testid="locale-select" class="locale-select">
        <UiSelect
          value={$locale}
          items={localeItems}
          className="w-full"
          contentClassName="ui-floating-layer-user-menu"
          onchange={(event) => setLocale(event.detail.value)}
        />
      </div>
    </div>

    <div class="toggle-row">
      <span>{$t('header.labels')}</span>
      <div class="switch-row">
        <span class="switch-icon" aria-hidden="true">
          <ArchitectureIcon width="24" height="24" />
        </span>
        <UiSwitch
          checked={$mapLabelsVisible}
          aria-label={$mapLabelsVisible ? $t('header.labelsHide') : $t('header.labelsShow')}
          onchange={(event) => applyLabelsVisibility(event.detail.checked)}
        />
      </div>
    </div>

    <div class="toggle-row">
      <span>{$t('header.buildings3d')}</span>
      <div class="switch-row">
        <span class="switch-icon" aria-hidden="true">
          <Buildings3dIcon width="24" height="24" />
        </span>
        <UiSwitch
          checked={$mapBuildings3dEnabled}
          aria-label={$mapBuildings3dEnabled ? $t('header.buildings3dHide') : $t('header.buildings3dShow')}
          onchange={(event) => applyBuildings3dEnabled(event.detail.checked)}
        />
      </div>
    </div>

    <div class="toggle-row">
      <span>
        {$t('header.buildingColors')}
        {#if $buildingFiltersActive}
          <small class="block ui-text-muted" id="color-filter-hint">{$t('header.filterColorsActive')}</small>
        {/if}
      </span>
      <div class="switch-row">
        <span class="switch-icon" aria-hidden="true">
          <PaintbrushVertical size={24} />
        </span>
        <UiSwitch
          checked={$mapBuildingColorsEnabled && !$buildingFiltersActive}
          disabled={$buildingFiltersActive}
          aria-describedby={$buildingFiltersActive ? 'color-filter-hint' : undefined}
          aria-label={$t('header.buildingColors')}
          onchange={(event) => setMapBuildingColorsEnabled(event.detail.checked)}
        />
      </div>
    </div>

    <div class="toggle-row">
      <span>{$t('header.buildingParts')}</span>
      <div class="switch-row">
        <span class="switch-icon" aria-hidden="true">
          <BuildingPartsIcon width="24" height="24" />
        </span>
        <UiSwitch
          checked={effectiveBuildingPartsVisible}
          disabled={$mapBuildings3dEnabled}
          aria-label={effectiveBuildingPartsVisible ? $t('header.buildingPartsHide') : $t('header.buildingPartsShow')}
          onchange={(event) => applyBuildingPartsVisibility(event.detail.checked)}
        />
      </div>
    </div>

    <div class="toggle-row">
      <span>{$t('header.theme')}</span>
      <div class="switch-row">
        <span class="switch-icon" aria-hidden="true">
          {#if darkTheme}
            <MoonIcon width="28" height="28" />
          {:else}
            <SunIcon width="28" height="28" />
          {/if}
        </span>
        <UiSwitch
          checked={darkTheme}
          aria-label={$t('header.toggleTheme')}
          onchange={(event) => applyTheme(event.detail.checked ? 'dark' : 'light')}
        />
      </div>
    </div>

    {#if $session.authenticated}
      {#if logoutError}<p role="alert" class="text-sm text-red-600">{$t('header.logoutFailed')}</p>{/if}
      <UiButton type="button" variant="danger" className="menu-btn" disabled={logoutPending} onclick={logout}>
        {$t('header.logout')}
      </UiButton>
    {/if}
  </div>
{/if}

<style>
  .menu {
    position: absolute;
    top: calc(100% + 0.5rem);
    right: 0.75rem;
    width: min(21rem, calc(100vw - 1.5rem));
    max-height: calc(100dvh - 6rem);
    padding: 0.75rem;
    display: grid;
    gap: 0.15rem;
    overflow-y: auto;
    overscroll-behavior: contain;
    -webkit-overflow-scrolling: touch;
    border: 1px solid var(--panel-border);
    border-radius: var(--radius-lg);
    background: var(--panel-solid);
    box-shadow: var(--shadow-panel);
    pointer-events: auto;
    z-index: 2;
  }

  .menu-identity {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    padding: 0.25rem;
  }

  .menu-avatar {
    width: 1.95rem;
    height: 1.95rem;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border-radius: 0.75rem;
    background: var(--accent-soft);
    color: var(--accent-ink);
    font-size: 0.8rem;
    font-weight: 800;
    flex: none;
  }

  .menu-avatar-large {
    width: 2.65rem;
    height: 2.65rem;
    border-radius: var(--control-radius);
    font-size: 0.95rem;
  }

  .menu-identity-copy {
    display: grid;
    gap: 0.2rem;
    min-width: 0;
  }

  .menu-identity-copy strong {
    color: var(--fg-strong);
    font-size: 0.96rem;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .menu-identity-copy span {
    color: var(--muted);
    font-size: 0.8rem;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .menu-auth-actions,
  .menu-links {
    display: grid;
    gap: 0.1rem;
    padding-block: 0.55rem;
    margin-bottom: 0.25rem;
    border-bottom: 1px solid var(--panel-border);
  }

  .menu-links a {
    padding: 0.7rem 0.85rem;
    border-radius: var(--control-radius);
    text-decoration: none;
    font-size: 0.88rem;
    font-weight: 600;
    color: var(--muted-strong);
    background: var(--panel-solid);
    border: 1px solid transparent;
    transition: background-color 0.18s ease, border-color 0.18s ease, color 0.18s ease;
  }

  .menu-links a:hover {
    border-color: color-mix(in srgb, var(--accent) 22%, var(--panel-border));
    background: color-mix(in srgb, var(--accent) 10%, var(--panel-solid));
    color: var(--accent-ink);
  }

  .menu-links a.active {
    border-color: color-mix(in srgb, var(--accent) 22%, var(--panel-border));
    background: var(--accent-soft);
    color: var(--accent-ink);
  }

  .toggle-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.65rem;
    padding: 0.55rem 0.65rem;
    min-height: 2.9rem;
    background: var(--panel-solid);
    font-size: 0.88rem;
    font-weight: 600;
    color: var(--muted-strong);
  }

  .toggle-row:focus-within {
    background: var(--ui-surface-soft);
    border-radius: var(--control-radius);
  }

  .toggle-row-label {
    min-width: 0;
    white-space: nowrap;
  }

  .toggle-row-locale {
    align-items: center;
  }

  .locale-select {
    min-width: 6.8rem;
    max-width: 9.5rem;
    margin-left: auto;
    flex: 0 0 auto;
  }

  .switch-row {
    display: inline-flex;
    align-items: center;
    gap: 0.8rem;
  }

  .switch-icon :global(svg) {
    width: 1.15rem;
    height: 1.15rem;
  }

  .switch-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: var(--muted-strong);
  }

  @media (max-width: 768px) {
    .menu {
      left: 0.5rem;
      right: 0.5rem;
      width: auto;
      max-height: calc(100dvh - var(--nav-clearance) - 1.25rem - env(safe-area-inset-bottom, 0px));
      margin-bottom: calc(0.75rem + env(safe-area-inset-bottom, 0px));
    }

    .toggle-row {
      gap: 0.6rem;
      align-items: center;
      flex-direction: row;
    }

    .locale-select {
      max-width: min(9.5rem, 48vw);
    }
  }
</style>
