<script>
  import SettingsIcon from '@lucide/svelte/icons/settings';
  import LandmarkIcon from '@lucide/svelte/icons/landmark';
  import ListFilterIcon from '@lucide/svelte/icons/list-filter';
  import RefreshCwIcon from '@lucide/svelte/icons/refresh-cw';
  import DatabaseIcon from '@lucide/svelte/icons/database';
  import UsersIcon from '@lucide/svelte/icons/users';
  import ClipboardCheckIcon from '@lucide/svelte/icons/clipboard-check';
  import { onMount } from 'svelte';
  import { get } from 'svelte/store';
  import { beforeNavigate, goto } from '$app/navigation';
  import { createPageStore } from '$lib/stores/page.svelte';

  import { UiTabsNav } from '$lib/components/base';
  import PortalFrame from '$lib/components/shell/PortalFrame.svelte';
  import AdminDataTab from '$lib/components/admin/AdminDataTab.svelte';
  import AdminEditsTab from '$lib/components/admin/AdminEditsTab.svelte';
  import AdminFiltersTab from '$lib/components/admin/AdminFiltersTab.svelte';
  import AdminOsmSyncTab from '$lib/components/admin/AdminOsmSyncTab.svelte';
  import AdminSettingsTab from '$lib/components/admin/AdminSettingsTab.svelte';
  import AdminStylesTab from '$lib/components/admin/AdminStylesTab.svelte';
  import AdminUsersTab from '$lib/components/admin/AdminUsersTab.svelte';
  import { createAdminDataController } from '$lib/components/admin/admin-data-controller.js';
  import { buildAdminUrl, resolveAdminTabFromUrl } from '$lib/client/section-routes';
  import { parseUrlState, patchUrlState } from '$lib/client/urlState';
  import { t } from '$lib/i18n/index';
  import { session } from '$lib/stores/auth';

  const page = createPageStore();

  const dataController = createAdminDataController();
  const filtersDirty = dataController.filtersDirty;

  let activeTab = $state(resolveAdminTabFromUrl(get(page).url));
  let tabNavValue = $derived(activeTab);
  let pendingUrlEditId = $state(normalizeEditId(parseUrlState(get(page).url)?.editId));
  let adminUrlSyncBusy = false;
  let dataBootstrapTabKey = $state();

  function normalizeEditId(value) {
    const numeric = Number(value || 0);
    return Number.isInteger(numeric) && numeric > 0 ? numeric : null;
  }

  async function replaceAdminUrlState(patch, tab = activeTab) {
    if (typeof window === 'undefined') return;

    const current = new URL(window.location.href);
    const next = patchUrlState(buildAdminUrl(current, tab), patch);
    if (next.toString() === current.toString()) return;

    adminUrlSyncBusy = true;
    try {
      await goto(`${next.pathname}${next.search}${next.hash}`, {
        replace: true,
        reset: false
      });
    } finally {
      queueMicrotask(() => {
        adminUrlSyncBusy = false;
      });
    }
  }

  async function switchTab(tab, options = {}) {
    const { syncUrl = true, force = false } = options;
    if (!force && tab !== activeTab && !dataController.confirmDiscardFilterTagChanges()) {
      tabNavValue = activeTab;
      return;
    }

    activeTab = tab;
    tabNavValue = tab;
    if (tab !== 'edits') {
      pendingUrlEditId = null;
    }
    if (syncUrl) {
      await replaceAdminUrlState({ editId: null }, tab);
    }
  }

  $effect.pre(() => {
    const nextDataBootstrapTabKey =
      $session.user?.isMasterAdmin && (activeTab === 'data' || activeTab === 'filters')
        ? activeTab
        : '';
    if (nextDataBootstrapTabKey && nextDataBootstrapTabKey !== dataBootstrapTabKey) {
      dataBootstrapTabKey = nextDataBootstrapTabKey;
      void dataController.ensureLoaded({ preserveSelection: true });
    } else if (!nextDataBootstrapTabKey) {
      dataBootstrapTabKey = '';
    }
  });

  async function handleEditIdChange(editId) {
    pendingUrlEditId = normalizeEditId(editId);
    await replaceAdminUrlState({ editId: pendingUrlEditId }, activeTab);
  }

  async function handleTabNavChange(event) {
    const nextTab = String(event.detail?.value || '').trim();
    if (!nextTab) {
      tabNavValue = activeTab;
      return;
    }
    await switchTab(nextTab);
  }

  beforeNavigate((navigation) => {
    if (!get(filtersDirty)) return;
    const nextPathname = String(navigation?.to?.url?.pathname || '').trim();
    if (!nextPathname) return;
    if (typeof window !== 'undefined' && nextPathname !== window.location.pathname && !dataController.confirmDiscardFilterTagChanges()) {
      navigation.cancel();
    }
  });

  onMount(() => {
    const unsubscribePage = page.subscribe(($pageState) => {
      pendingUrlEditId = normalizeEditId(parseUrlState($pageState.url)?.editId);
      if (adminUrlSyncBusy) return;

      const nextTab = resolveAdminTabFromUrl($pageState.url);
      if (nextTab !== activeTab) {
        activeTab = nextTab;
      }
      tabNavValue = activeTab;
    });

    const onBeforeUnload = (event) => {
      if (!get(filtersDirty)) return;
      event.preventDefault();
      event.returnValue = '';
    };

    window.addEventListener('beforeunload', onBeforeUnload);

    return () => {
      unsubscribePage();
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  });
</script>

{#if $session.loading}
  <PortalFrame title={$t('admin.title')}>
    <p role="status" class="py-4 ui-text-muted">{$t('common.loading')}</p>
  </PortalFrame>
{:else if !$session.authenticated}
  <PortalFrame title={$t('admin.title')}>
    <div class="portal-notice">
      <h2 class="text-xl font-extrabold ui-text-strong">{$t('admin.authRequired')}</h2>
    </div>
  </PortalFrame>
{:else if !$session.user?.isAdmin}
  <PortalFrame title={$t('admin.title')}>
    <div class="portal-notice">
      <h2 class="text-lg font-bold ui-text-strong">{$t('admin.forbidden')}</h2>
      <p>{$t('admin.forbiddenHelp')}</p>
      <a class="mt-4 inline-block text-sm font-semibold underline underline-offset-4" href={$page.url.pathname.startsWith('/app/') ? '/app' : '/'}>{$t('header.map')}</a>
    </div>
  </PortalFrame>
{:else}
  <PortalFrame title={$t('admin.title')}>
    <UiTabsNav
      bind:value={tabNavValue}
      items={[
        { value: 'edits', icon: ClipboardCheckIcon, label: $t('admin.tabs.edits') },
        { value: 'users', icon: UsersIcon, label: $t('admin.tabs.users') },
        { value: 'data', icon: DatabaseIcon, label: $t('admin.tabs.data') },
        { value: 'osm', icon: RefreshCwIcon, label: $t('admin.tabs.osm') },
        { value: 'filters', icon: ListFilterIcon, label: $t('admin.tabs.filters') },
        { value: 'styles', icon: LandmarkIcon, label: $t('admin.tabs.styles') },
        { value: 'settings', icon: SettingsIcon, label: $t('admin.tabs.settings') }
      ]}
      onchange={handleTabNavChange}
    />

    {#if activeTab === 'users'}
      <AdminUsersTab isMasterAdmin={$session.user?.isMasterAdmin} />
    {:else if activeTab === 'data'}
      <AdminDataTab controller={dataController} isMasterAdmin={$session.user?.isMasterAdmin} />
    {:else if activeTab === 'osm'}
      <AdminOsmSyncTab isMasterAdmin={$session.user?.isMasterAdmin} />
    {:else if activeTab === 'filters'}
      <AdminFiltersTab controller={dataController} isMasterAdmin={$session.user?.isMasterAdmin} />
    {:else if activeTab === 'styles'}
      <AdminStylesTab />
    {:else if activeTab === 'settings'}
      <AdminSettingsTab isMasterAdmin={$session.user?.isMasterAdmin} />
    {:else}
      <AdminEditsTab
        requestedEditId={pendingUrlEditId}
        isMasterAdmin={$session.user?.isMasterAdmin}
        onEditIdChange={handleEditIdChange}
      />
    {/if}
  </PortalFrame>
{/if}
