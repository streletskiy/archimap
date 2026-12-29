<script>
  import { onMount } from 'svelte';
  import { createPageStore } from '$lib/stores/page.svelte';
  import FilterIcon from '$lib/components/icons/FilterIcon.svelte';
  import { BookMarked } from '@lucide/svelte';
  import { collectionsOpen, collectionsCollapsed, hasPublishedBuildingLists, showCollections } from '$lib/stores/building-lists';
  import MenuIcon from '$lib/components/icons/MenuIcon.svelte';
  import SearchIcon from '$lib/components/icons/SearchIcon.svelte';
  import UiButton from '$lib/components/base/UiButton.svelte';
  import SearchInput from '$lib/components/shell/SearchInput.svelte';
  import UserMenu from '$lib/components/shell/UserMenu.svelte';
  import { buildAccountUrl, buildAdminUrl, buildInfoUrl } from '$lib/client/section-routes';
  import { patchUrlState } from '$lib/client/urlState';
  import { getRuntimeConfig } from '$lib/services/config';
  import { apiJson } from '$lib/services/http';
  import { buildingFilterLayers } from '$lib/stores/filters';
  import { clearSession, session, setSession } from '$lib/stores/auth';
  import { lastMapCamera, mapBuildings3dEnabled } from '$lib/stores/map';
  import { openSearchModal, requestSearch, searchState, setSearchQuery } from '$lib/stores/search';
  import { t } from '$lib/i18n/index';
  import { getUserInitials, getUserLabel } from '$lib/utils/user-display';

  const page = createPageStore();

  let menuOpen = $state(false);
  let authOpen = $state(false);
  let authPreferredTab = $state('login');
  let authRequestId = $state(0);
  let filterOpen = $state(false);
  let visibleFilterCount = $state(0);
  let authLoadAttempt = $state(0);
  let filterLoadAttempt = $state(0);

  function navHref(path, currentBasePrefix, currentIsMapRoute, currentLastMapCamera, currentFilterLayers, currentBuildings3dEnabled) {
    const target = path === '/' ? '' : path;
    const pathname = `${currentBasePrefix}${target || '/'}`;
    const hasCurrentMapState = Boolean(currentLastMapCamera)
      || (Array.isArray(currentFilterLayers) && currentFilterLayers.length > 0)
      || Boolean(currentBuildings3dEnabled);
    if (
      path !== '/'
      || currentIsMapRoute
      || !hasCurrentMapState
    ) {
      return pathname;
    }
    const nextUrl = patchUrlState(new URL(pathname, 'http://localhost'), {
      camera: currentLastMapCamera,
      filters: currentFilterLayers,
      buildings3dEnabled: currentBuildings3dEnabled
    });
    return `${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}`;
  }

  function isActive(pathname, href) {
    return pathname === href || pathname.startsWith(`${href}/`);
  }

  async function loadMe() {
    try {
      const data = await apiJson('/api/me');
      setSession(data);
    } catch {
      clearSession();
    }
  }

  function openAuth(tab = 'login') {
    menuTrigger?.focus();
    authPreferredTab = tab === 'register' ? 'register' : 'login';
    authRequestId = Date.now() + Math.random();
    authOpen = true;
    menuOpen = false;
  }

  function toggleFilterPanel() {
    menuOpen = false;
    filterOpen = !filterOpen;
  }

  function toggleCollections() {
    closeFloatingPanels();
    if ($collectionsOpen) collectionsCollapsed.set(!$collectionsCollapsed);
    else showCollections();
  }

  function closeFilter() {
    filterOpen = false;
    filterTrigger?.focus();
  }

  function toggleMenuPanel() {
    filterOpen = false;
    menuOpen = !menuOpen;
  }

  function closeFloatingPanels() {
    menuOpen = false;
    filterOpen = false;
  }

  function openMobileSearch() {
    const text = String($searchState.query || '').trim().slice(0, 120);
    setSearchQuery(text);
    openSearchModal(text);
    if (text.length >= 2) {
      requestSearch({ query: text, append: false });
    }
  }

  let publishedAtStartup = $state(false);
  let showListsButton = $derived($session.user?.isAdmin || ($hasPublishedBuildingLists ?? publishedAtStartup));
  onMount(() => {
    publishedAtStartup = getRuntimeConfig().hasPublishedBuildingLists;
    void loadMe();
  });
  let hasAuthLink = $derived(['registerToken', 'resetToken', 'reset'].some((key) => $page.url.searchParams.has(key)));
  let currentPathname = $derived($page.url.pathname);
  let basePrefix = $derived(currentPathname === '/app' || currentPathname.startsWith('/app/') ? '/app' : '');
  let normalizedPathname = $derived(basePrefix ? (currentPathname.slice(basePrefix.length) || '/') : currentPathname);
  let isMapRoute = $derived(normalizedPathname === '/' || isActive(normalizedPathname, '/lists'));
  $effect.pre(() => {
    if (!isMapRoute && filterOpen) {
      filterOpen = false;
    }
  });
  $effect.pre(() => {
    if (!filterOpen) visibleFilterCount = Array.isArray($buildingFilterLayers) ? $buildingFilterLayers.length : 0;
  });
  let mapHref = $derived(navHref('/', basePrefix, isMapRoute, $lastMapCamera, $buildingFilterLayers, $mapBuildings3dEnabled));
  let infoHref = $derived(navHref(buildInfoUrl('/info', 'about').pathname, basePrefix, isMapRoute, $lastMapCamera, $buildingFilterLayers, $mapBuildings3dEnabled));
  let accountHref = $derived(navHref(buildAccountUrl('/account', 'settings').pathname, basePrefix, isMapRoute, $lastMapCamera, $buildingFilterLayers, $mapBuildings3dEnabled));
  let adminHref = $derived(navHref(buildAdminUrl('/admin', 'edits').pathname, basePrefix, isMapRoute, $lastMapCamera, $buildingFilterLayers, $mapBuildings3dEnabled));
  let termsHref = $derived(navHref(buildInfoUrl('/info', 'agreement').pathname, basePrefix, isMapRoute, $lastMapCamera, $buildingFilterLayers, $mapBuildings3dEnabled));
  let privacyHref = $derived(navHref(buildInfoUrl('/info', 'privacy').pathname, basePrefix, isMapRoute, $lastMapCamera, $buildingFilterLayers, $mapBuildings3dEnabled));
  let primaryLinks = $derived([
    { href: mapHref, label: $t('header.map'), active: isMapRoute },
    { href: infoHref, label: $t('header.info'), active: isActive(normalizedPathname, '/info') },
    ...($session.authenticated ? [{ href: accountHref, label: $t('header.profile'), active: isActive(normalizedPathname, '/account') }] : []),
    ...($session.user?.isAdmin ? [{ href: adminHref, label: $t('header.admin'), active: isActive(normalizedPathname, '/admin') }] : [])
  ]);
  let userInitials = $derived(getUserInitials($session.user));
  let menuIdentityLabel = $derived($session.authenticated ? getUserLabel($session.user) : $t('common.appName'));
  let menuTrigger = $state(null);
  let filterTrigger = $state(null);

  function dismissPanel(event) {
    if (event.key !== 'Escape' || event.defaultPrevented || (!menuOpen && !filterOpen)) return;
    if (event.target?.closest?.('[role="listbox"], [role="dialog"]')) return;
    event.preventDefault();
    const trigger = menuOpen ? menuTrigger : filterTrigger;
    closeFloatingPanels();
    trigger?.focus();
  }
</script>

<svelte:window onkeydown={dismissPanel} />

<header class="nav-shell">
  <div class="nav">
    <div class="brand-cluster">
      <a href={mapHref} class="logo">{$t('common.appName')}</a>

      <nav class="nav-links" aria-label={$t('header.openMenu')}>
        {#each primaryLinks as link (link.href)}
          <a href={link.href} aria-current={link.active ? 'page' : undefined} class={{ active: link.active }} onclick={() => (menuOpen = false)}>{link.label}</a>
        {/each}
      </nav>
    </div>

    {#if isMapRoute}
      <SearchInput />
    {/if}

    <div class="right-controls">
      {#if isMapRoute}
        {#if showListsButton}
          <button
            type="button"
            data-testid="collections-trigger"
            class={['filter-trigger', { active: $collectionsOpen }]}
            aria-label={$t('collections.title')}
            title={$t('collections.title')}
            aria-expanded={$collectionsOpen && !$collectionsCollapsed}
            onclick={toggleCollections}
          >
            <BookMarked size={20} />
            <span class="filter-trigger-title">{$t('collections.short')}</span>
          </button>
        {/if}
        <button
          type="button"
          bind:this={filterTrigger}
          data-testid="filter-trigger"
          class={['filter-trigger', { active: filterOpen, 'has-rules': visibleFilterCount > 0 }]}
          aria-label={$t('header.openFilters')}
          aria-expanded={filterOpen}
          onclick={toggleFilterPanel}
        >
          <FilterIcon class="filter-trigger-icon" width="20" height="20" />
          <span class="filter-trigger-title">{$t('header.filterTitle')}</span>
          {#if visibleFilterCount > 0}
            <span class="filter-trigger-badge">{visibleFilterCount}</span>
          {/if}
        </button>

        <button
          type="button"
          class="icon-btn search-mobile-btn"
          aria-label={$t('header.openSearch')}
          onclick={openMobileSearch}
        >
          <SearchIcon class="search-mobile-icon" width="20" height="20" />
        </button>
      {/if}

      <button
        type="button"
        bind:this={menuTrigger}
        class={['menu-btn-trigger', { guest: !$session.authenticated }]}
        aria-label={$t('header.openMenu')}
        aria-expanded={menuOpen}
        onclick={toggleMenuPanel}
      >
        {#if $session.authenticated}
          <span class="menu-avatar">{userInitials}</span>
          <span class="menu-btn-label">{menuIdentityLabel}</span>
        {:else}
          <MenuIcon width="20" height="20" />
        {/if}
      </button>
    </div>
  </div>

  {#if menuOpen || (filterOpen && isMapRoute)}
    <button
      type="button"
      class="nav-backdrop"
      tabindex="-1"
      aria-label={$t('header.closePanels')}
      onclick={closeFloatingPanels}
    ></button>
  {/if}

  {#if filterOpen && isMapRoute}
    {#key filterLoadAttempt}
      {#await import('$lib/components/shell/FilterPanel.svelte') then panel}
        <panel.default open={true} bind:visibleCount={visibleFilterCount} onclose={closeFilter} />
      {:catch}
        <div class="panel-load-error" role="alert">{$t('common.loadFailed')} <UiButton onclick={() => filterLoadAttempt += 1}>{$t('common.retry')}</UiButton></div>
      {/await}
    {/key}
  {/if}
  <UserMenu
    open={menuOpen}
    {primaryLinks}
    onclose={() => (menuOpen = false)}
    onOpenAuth={openAuth}
  />
</header>

{#if authOpen || hasAuthLink}
  {#key authLoadAttempt}
    {#await import('$lib/components/shell/AuthModal.svelte') then modal}
      <modal.default bind:open={authOpen} preferredTab={authPreferredTab} requestId={authRequestId} {termsHref} {privacyHref} />
    {:catch}
      <div class="panel-load-error" role="alert">{$t('common.loadFailed')} <UiButton onclick={() => authLoadAttempt += 1}>{$t('common.retry')}</UiButton></div>
    {/await}
  {/key}
{/if}

<style>
  .panel-load-error { position: fixed; top: 6rem; right: 1rem; z-index: 1100; padding: 1rem; background: var(--panel-solid); pointer-events: auto; }
  .nav-shell {
    position: fixed;
    inset-inline: 0;
    top: 0;
    z-index: 1005;
    padding: 0.75rem;
    pointer-events: none;
    --nav-shadow: 0 8px 20px rgba(15, 23, 42, 0.08);
  }

  :global(html[data-theme='dark']) .nav-shell {
    --nav-shadow: 0 8px 20px rgba(2, 6, 23, 0.28);
  }

  .nav {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.75rem;
    padding: 0.55rem 0.65rem 0.55rem 1rem;
    border: 1px solid var(--panel-border);
    border-radius: var(--radius-lg);
    background: var(--panel-solid);
    box-shadow: var(--nav-shadow);
    pointer-events: auto;
    position: relative;
    z-index: 2;
  }

  .brand-cluster {
    display: flex;
    align-items: center;
    gap: 1.15rem;
    min-width: 0;
    max-width: max-content;
  }

  .logo {
    text-decoration: none;
    font-family: var(--font-display);
    font-size: 1.28rem;
    letter-spacing: -0.045em;
    font-weight: 800;
    color: var(--fg-strong);
    line-height: 1;
  }

  .nav-links {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
  }

  .nav-links a {
    padding: 0.48rem 0.78rem;
    border-radius: var(--control-radius);
    color: var(--muted-strong);
    text-decoration: none;
    font-size: 0.875rem;
    font-weight: 600;
    transition: background-color 0.18s ease, color 0.18s ease;
  }

  .nav-links a:hover {
    background: color-mix(in srgb, var(--accent) 10%, var(--panel-solid));
  }

  .nav-links a.active {
    background: var(--accent-soft);
    color: var(--accent-ink);
  }

  .icon-btn,
  .menu-btn-trigger,
  .filter-trigger {
    border: 1px solid var(--panel-border);
    background: var(--panel-solid);
    color: var(--muted-strong);
    cursor: pointer;
    transition: background-color 0.18s ease, border-color 0.18s ease, color 0.18s ease, transform 0.18s ease, box-shadow 0.18s ease;
  }

  .icon-btn:hover,
  .menu-btn-trigger:hover,
  .filter-trigger:hover {
    border-color: var(--panel-border-strong);
    background: var(--ui-surface-hover);
    color: var(--fg-strong);

  }

  .icon-btn {
    width: 2.75rem;
    height: 2.75rem;
    border-radius: var(--control-radius);
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }

  .right-controls {
    grid-column: -2;
    display: flex;
    align-items: center;
    gap: 0.55rem;
    justify-self: end;
  }

  .filter-trigger {
    display: inline-flex;
    align-items: center;
    gap: 0.7rem;
    min-height: 2.75rem;
    padding: 0.45rem 0.55rem 0.45rem 0.9rem;
    border-radius: var(--control-radius);
  }

  .filter-trigger.active,
  .filter-trigger.has-rules {
    border-color: color-mix(in srgb, var(--accent) 32%, var(--panel-border));
  }
  .filter-trigger.active { background: var(--accent-soft); color: var(--accent-ink); }

  .filter-trigger-title {
    font-size: 0.8rem;
    font-weight: 700;
    color: var(--fg-strong);
  }

  .filter-trigger-badge {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 1.55rem;
    height: 1.55rem;
    padding: 0 0.38rem;
    border-radius: 999px;
    background: var(--accent);
    color: var(--accent-contrast);
    font-size: 0.73rem;
    font-weight: 800;
  }

  .menu-btn-trigger {
    min-height: 2.75rem;
    max-width: 14rem;
    display: inline-flex;
    align-items: center;
    gap: 0.55rem;
    padding: 0.38rem 0.55rem;
    border-radius: var(--control-radius);
  }

  .menu-btn-trigger.guest {
    width: 2.75rem;
    justify-content: center;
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

  .menu-btn-label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--fg-strong);
  }

  .search-mobile-btn {
    display: none;
  }

  .nav-backdrop {
    position: fixed;
    inset: 0;
    z-index: 1;
    border: 0;
    margin: 0;
    padding: 0;
    background: transparent;
  }

  @media (max-width: 1180px) {
    .filter-trigger-title {
      display: none;
    }

    .menu-btn-label {
      max-width: 7rem;
    }
  }

  @media (max-width: 1024px) {
    .nav-links {
      display: none;
    }
  }

  @media (max-width: 768px) {
    .nav-shell {
      padding: calc(0.375rem + env(safe-area-inset-top, 0px)) 0.5rem 0;
      --nav-shadow: 0 2px 8px rgb(15 23 42 / 9%);
    }

    .nav {
      grid-template-columns: minmax(0, 1fr) auto;
      gap: 0.25rem;
      padding: 0.125rem 0.1875rem 0.125rem 0.875rem;
      border-radius: var(--radius-md);
    }

    .logo {
      display: flex;
      align-items: center;
      min-height: 2.75rem;
      font-size: 1.125rem;
    }

    .right-controls { gap: 0.125rem; }
    .menu-btn-label { display: none; }

    .filter-trigger,
    .menu-btn-trigger,
    .search-mobile-btn {
      display: inline-flex;
      justify-content: center;
      padding: 0;
      width: 2.75rem;
      height: 2.75rem;
      border: 0;
      color: var(--fg-strong);
    }

    .filter-trigger { position: relative; }

    .filter-trigger.active,
    .menu-btn-trigger[aria-expanded='true'] {
      background: var(--accent-soft);
      color: var(--accent-ink);
    }

    .filter-trigger-badge {
      position: absolute;
      right: 0;
      top: 0;
      min-width: 1.125rem;
      height: 1.125rem;
      padding-inline: 0.25rem;
      font-size: 0.6875rem;
    }
  }
</style>
