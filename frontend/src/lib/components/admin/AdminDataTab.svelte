<script>
  import AdminDataRegionList from './AdminDataRegionList.svelte';
  import AdminDataRegionMap from './AdminDataRegionMap.svelte';
  import AdminDataRegionModal from './AdminDataRegionModal.svelte';
  import { t } from '$lib/i18n/index';
  import { UiButton } from '$lib/components/base';

  let { controller, isMasterAdmin = false } = $props();

  const dataSettings = $derived(controller.dataSettings);
  const dataLoading = $derived(controller.dataLoading);
  const dataStatus = $derived(controller.dataStatus);
  const storageSummary = $derived(controller.storageSummary);
  const regionDraft = $derived(controller.regionDraft);
  const regionSaving = $derived(controller.regionSaving);
  const regionDeleting = $derived(controller.regionDeleting);
  const regionSyncBusy = $derived(controller.regionSyncBusy);
  const regionSyncCancelBusy = $derived(controller.regionSyncCancelBusy);
  const selectedDataRegionId = $derived(controller.selectedDataRegionId);
  const regionRuns = $derived(controller.regionRuns);
  const regionRunsLoading = $derived(controller.regionRunsLoading);
  const regionRunsStatus = $derived(controller.regionRunsStatus);
  const regionRunsPage = $derived(controller.regionRunsPage);
  const regionRunsPageCount = $derived(controller.regionRunsPageCount);
  const regionRunsTotal = $derived(controller.regionRunsTotal);
  const regionEditorOpen = $derived(controller.regionEditorOpen);
  const initialized = $derived(controller.initialized);

  let regions = $derived(Array.isArray($dataSettings?.regions) ? $dataSettings.regions : []);
  let selectedRegion = $derived($regionDraft.id
    ? regions.find((item) => Number(item?.id || 0) === Number($regionDraft.id)) || null
    : null);
  let initialLoadRequested = $state();
  let regionMap = $state(null);

  function chooseRegion() {
    regionMap?.focus({ preventScroll: true });
    regionMap?.scrollIntoView({ block: 'center' });
  }

  $effect.pre(() => {
    if (isMasterAdmin && !initialLoadRequested && !$initialized) {
      initialLoadRequested = true;
      void controller.ensureLoaded({ preserveSelection: true });
    }
  });
</script>

{#if !isMasterAdmin}
  <p class="mt-3 text-sm ui-text-muted">{$t('admin.settings.masterOnly')}</p>
{:else}
  <section class="mt-3 flex flex-col space-y-4 rounded-2xl border ui-border ui-surface-base p-4 min-w-0 min-h-0 overflow-hidden">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="space-y-1">
        <h3 class="sr-only text-base font-bold ui-text-strong md:not-sr-only">{$t('admin.data.title')}</h3>
        <p class="text-sm ui-text-muted">{$t('admin.data.subtitle')}</p>
      </div>
      <div class="flex flex-wrap gap-2">
        <UiButton
          type="button"
          variant="secondary"
          size="xs"
          onclick={() => controller.loadDataSettings({ preserveSelection: true })}
          disabled={$dataLoading || $regionSaving || $regionDeleting || $regionSyncBusy}
        >
          {$t('common.refresh')}
        </UiButton>
        <UiButton
          type="button"
          size="sm"
          onclick={controller.startNewRegionDraft}
          disabled={$regionSaving || $regionDeleting || $regionSyncBusy}
        >
          {$t('admin.data.newRegion')}
        </UiButton>
      </div>
    </div>

    <article class="data-summary-card text-sm ui-text-body">
      <p><strong>{$t('admin.data.summary.regionsCountLabel')}:</strong> {regions.length}</p>
      <p><strong>{$t('admin.data.summary.totalPmtilesSizeLabel')}:</strong> {controller.formatStorageBytes($storageSummary.totalPmtilesBytes)}</p>
      <p>
        <strong>{$t('admin.data.summary.totalDbSizeLabel')}:</strong>
        {$storageSummary.totalDbBytesApproximate ? '~' : ''}{controller.formatStorageBytes($storageSummary.totalDbBytes)}
      </p>
    </article>

    {#if $dataStatus}
      <p class="text-sm ui-text-muted">{$dataStatus}</p>
    {/if}

    <div class="grid min-w-0 items-start gap-5 border-t ui-border pt-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
      <div class="region-map" bind:this={regionMap} tabindex="-1">
        <AdminDataRegionMap
          {controller}
          {regions}
          draft={$regionDraft}
          selectedRegionId={$selectedDataRegionId}
          disabled={$regionSaving || $regionDeleting || $regionSyncBusy}
        />
      </div>

      <AdminDataRegionList
        {controller}
        {regions}
        selectedDataRegionId={$selectedDataRegionId}
        dataLoading={$dataLoading}
      />
    </div>

    <AdminDataRegionModal
      open={$regionEditorOpen}
      {controller}
      {regionDraft}
      {selectedRegion}
      regionSaving={$regionSaving}
      regionDeleting={$regionDeleting}
      regionSyncBusy={$regionSyncBusy}
      regionSyncCancelBusy={$regionSyncCancelBusy}
      selectedDataRegionId={$selectedDataRegionId}
      regionRuns={$regionRuns}
      regionRunsLoading={$regionRunsLoading}
      regionRunsStatus={$regionRunsStatus}
      regionRunsPage={$regionRunsPage}
      regionRunsPageCount={$regionRunsPageCount}
      regionRunsTotal={$regionRunsTotal}
      dataStatus={$dataStatus}
      closeDisabled={$regionSaving || $regionDeleting || $regionSyncBusy}
      onClose={controller.closeRegionEditor}
      onChooseRegion={chooseRegion}
    />
  </section>
{/if}

<style>
  .region-map {
    min-width: 0;
    scroll-margin-top: calc(var(--nav-clearance) + 1rem);
  }

  .region-map:focus {
    outline: 2px solid hsl(var(--ring));
    outline-offset: -2px;
    border-radius: var(--radius-lg);
  }

  .data-summary-card {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem 1.75rem;
    font-variant-numeric: tabular-nums;
  }
</style>
