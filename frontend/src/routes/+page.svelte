<script>
  import { onDestroy, onMount } from 'svelte';
  import UiButton from '$lib/components/base/UiButton.svelte';
  import { t } from '$lib/i18n/index';
  import { createBuildingDetailsManager } from '$lib/services/building-details-manager';
  import { createSearchManager } from '$lib/services/search-manager';
  import { createUrlStateManager } from '$lib/services/url-state-manager';
  import { buildingFilterLayers, resetBuildingFilterLayers, setBuildingFilterLayers } from '$lib/stores/filters';
  import { session } from '$lib/stores/auth';
  import {
    collectionsOpen, collectionScope, collectionPicking, collectionEditor, scopedEntries,
    restoreCollections, closeCollections, showCollections, showEntry
  } from '$lib/stores/building-lists';
  import {
    mapBearing,
    mapBuildings3dEnabled,
    mapCenter,
    mapPitch,
    mapReady,
    mapZoom,
    requestMapFocus,
    selectedBuilding
  } from '$lib/stores/map';
  import { closeSearchModal, searchState } from '$lib/stores/search';
  import { buildingModalOpen } from '$lib/stores/ui';

  const buildingDetailsManager = createBuildingDetailsManager();
  const searchManager = createSearchManager();
  const urlStateManager = createUrlStateManager({
    onApplyBuilding: (building) => buildingDetailsManager.selectBuilding(building),
    onClearBuildingSelection: () => buildingDetailsManager.clearSelection(),
    onApplyFilters: (filters) => setBuildingFilterLayers(filters),
    onClearFilters: () => resetBuildingFilterLayers()
  });

  let MapCanvasComponent = $state(null);
  let mapImportFailed = $state(false);
  let editorLoadAttempt = $state(0);
  let searchLoadAttempt = $state(0);
  async function loadMapCanvas() {
    mapImportFailed = false;
    try {
      const module = await import('$lib/components/map/MapCanvas.svelte');
      if (urlStateMounted) MapCanvasComponent = module.default;
    } catch { if (urlStateMounted) mapImportFailed = true; }
  }
  let urlStateMounted = $state(false);
  let removePopstateListener = null;

  // Keep URL-state sync local to the map shell so query updates do not force
  // route-level rerenders while portal-based UI is open.
  function applyUrlStateFromLocation() {
    if (!urlStateMounted) return;
    urlStateManager.applyUrlStateToUi({
      mapReady: $mapReady,
      buildingModalOpen: $buildingModalOpen,
      selectedBuilding: $selectedBuilding,
      currentFilters: $buildingFilterLayers
    });
  }

  onMount(async () => {
    searchManager.start();
    urlStateMounted = true;
    const onPopState = () => {
      restoreCollections();
      applyUrlStateFromLocation();
    };
    window.addEventListener('popstate', onPopState);
    removePopstateListener = () => {
      window.removeEventListener('popstate', onPopState);
    };
    queueMicrotask(() => {
      if (urlStateMounted) restoreCollections();
      applyUrlStateFromLocation();
    });
    await loadMapCanvas();
  });

  onDestroy(() => {
    if (urlStateMounted) closeCollections(false);
    urlStateMounted = false;
    removePopstateListener?.();
    removePopstateListener = null;
    searchManager.destroy();
    urlStateManager.destroy();
    buildingDetailsManager.destroy();
  });

  function onBuildingClick(building) {
    if (pickForCollection(building)) return;
    buildingDetailsManager.selectBuilding(building);
  }

  function pickForCollection(building) {
    if (!$collectionPicking || !$session.user?.isAdmin || !$collectionScope.listId || $collectionEditor ||
      building?.shiftKey || building?.featureKind === 'building_part' || building?.feature?.properties?.source === 'overpass') return false;
    const { osmType, osmId } = building;
    const entry = $scopedEntries.find(e => e.osmType === osmType && e.osmId === Number(osmId));
    if ($buildingModalOpen) closeBuildingSelection();
    if (entry) {
      showEntry(entry);
    } else {
      const { listId } = $collectionScope;
      showCollections({ listId }, false);
      collectionEditor.set({
        kind: 'entry', listId,
        building: { osmType, osmId:Number(osmId), buildingName:building.name || building.address || '' }
      });
    }
    return true;
  }

  async function onSelectSearchResult(item) {
    if (!item?.osmType || !item?.osmId) return;
    if (item.lon != null && item.lat != null && Number.isFinite(Number(item.lon)) && Number.isFinite(Number(item.lat))) {
      requestMapFocus({
        lon: Number(item.lon),
        lat: Number(item.lat),
        offsetX: window.innerWidth >= 1024 ? -Math.round(window.innerWidth * 0.18) : 0,
        offsetY: 0,
        zoom: 16,
        duration: 450
      });
    }
    closeSearchModal();
    if (pickForCollection(item)) return;
    buildingDetailsManager.selectBuilding(item);
  }

  function closeBuildingSelection() {
    buildingDetailsManager.clearSelection();
    urlStateManager.handleManualBuildingClose();
  }

  async function onSaveBuildingEdit(edit) {
    await buildingDetailsManager.saveEdit(edit);
  }

  $effect.pre(() => {
    if (urlStateMounted) {
      $mapReady;
      $buildingModalOpen;
      $selectedBuilding;
      $buildingFilterLayers;
      applyUrlStateFromLocation();
    }
  });

  $effect.pre(() => {
    if (urlStateMounted) {
      urlStateManager.syncBuildingSelection({
        mapReady: $mapReady,
        buildingModalOpen: $buildingModalOpen,
        selectedBuilding: $selectedBuilding
      });
    }
  });

  $effect.pre(() => {
    if (urlStateMounted) {
      urlStateManager.syncCamera({
        mapReady: $mapReady,
        mapCenter: $mapCenter,
        mapZoom: $mapZoom,
        mapPitch: $mapPitch,
        mapBearing: $mapBearing,
        buildings3dEnabled: $mapBuildings3dEnabled
      });
    }
  });

  $effect.pre(() => {
    if (urlStateMounted) {
      urlStateManager.syncFilters({
        currentFilters: $buildingFilterLayers
      });
    }
  });
</script>

{#if MapCanvasComponent}
  <MapCanvasComponent {onBuildingClick} />
{:else}
  <div class="map-loading">{#if mapImportFailed}<p role="alert">{$t('mapPage.loadFailed')}</p><UiButton onclick={loadMapCanvas}>{$t('common.retry')}</UiButton>{:else}{$t('mapPage.mapLoading')}{/if}</div>
{/if}
{#if $collectionsOpen}
  {#await import('$lib/components/collections/CollectionsPanel.svelte') then panel}
    <panel.default onbuilding={onSelectSearchResult} />
  {:catch}
    <div class="editor-load-error" role="alert">{$t('common.loadFailed')} <UiButton onclick={() => closeCollections()}>{$t('common.close')}</UiButton></div>
  {/await}
{/if}
{#if $buildingModalOpen}
{#key editorLoadAttempt}
{#await import('$lib/components/shell/BuildingModal.svelte') then modal}
<modal.default
  buildingDetails={$buildingDetailsManager.buildingDetails}
  selectedBuildingDetails={$buildingDetailsManager.selectedBuildingDetails}
  isAuthenticated={$session.authenticated}
  canEditBuildings={Boolean($session.user?.canEditBuildings || $session.user?.isAdmin)}
  savePending={$buildingDetailsManager.savePending}
  saveStatus={$buildingDetailsManager.saveStatus}
  onsave={onSaveBuildingEdit}
  onclose={closeBuildingSelection}
/>
{:catch}
  <div class="editor-load-error" role="alert">{$t('common.loadFailed')} <UiButton onclick={() => editorLoadAttempt += 1}>{$t('common.retry')}</UiButton></div>
{/await}
{/key}
{/if}
{#if $searchState.modalOpen}
{#key searchLoadAttempt}
{#await import('$lib/components/shell/SearchModal.svelte') then modal}
  <modal.default onSelectResult={onSelectSearchResult} />
{:catch}
  <div class="editor-load-error" role="alert">{$t('common.loadFailed')} <UiButton onclick={() => searchLoadAttempt += 1}>{$t('common.retry')}</UiButton></div>
{/await}
{/key}
{/if}

<style>
  .editor-load-error { position: fixed; top: 6rem; right: 1rem; z-index: 1100; padding: 1rem; background: var(--panel-solid); }
  .map-loading {
    position: fixed;
    inset: 0;
    display: grid;
    place-items: center;
    font-size: 0.95rem;
    color: #64748b;
    background: linear-gradient(180deg, #f8fafc 0%, #e2e8f0 100%);
  }
</style>
