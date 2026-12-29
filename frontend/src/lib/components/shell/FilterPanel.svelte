<script>
  import { prefersReducedMotion } from 'svelte/motion';
  import { onDestroy, onMount } from 'svelte';
  import { fly } from 'svelte/transition';

  import { UiButton } from '$lib/components/base';
  import FilterLayersEditor from '$lib/components/filters/FilterLayersEditor.svelte';
  import CloseIcon from '$lib/components/icons/CloseIcon.svelte';
  import { locale, t, translateNow } from '$lib/i18n/index';
  import { apiJsonCached } from '$lib/services/http';
  import {
    buildingFilterLayers,
    buildingFilterRuntime,
    createBuildingFilterLayerDraft,
    createBuildingFilterLayersFromPreset,
    resetBuildingFilterLayers,
    setBuildingFilterLayers
  } from '$lib/stores/filters';

  let { onclose = undefined, open = false, visibleCount = $bindable(0) } = $props();

  const VALUELESS_FILTER_OPS = new Set(['exists', 'not_exists']);

  let draftLayers = $state([]);
  let filterTagKeys = $state([]);
  let filterTagKeysLoading = $state(false);
  let filterTagKeysError = $state('');
  let filterTagKeysRetryTimer = null;
  let filterPresets = $state([]);
  let filterPresetsLoading = $state(false);
  let filterPresetsError = $state('');
  let filterPresetsRetryTimer = null;
  let panelWasOpen = $state();
  let destroyed = false;
  const loadController = new AbortController();

  function buildDraftLayers(layers) {
    const sourceLayers = Array.isArray(layers) && layers.length > 0 ? layers : [{}];
    return sourceLayers.map((layer, index, source) => createBuildingFilterLayerDraft({
      ...layer,
      priority: index
    }, source.slice(0, index)));
  }

  function hasActiveLayerRules(layer) {
    return Array.isArray(layer?.rules)
      && layer.rules.some((rule) => String(rule?.key || '').trim().length > 0);
  }

  function closePanel() {
    onclose?.();
  }

  function handleEditorChange(event) {
    const nextLayers = Array.isArray(event?.detail?.layers) ? event.detail.layers : [];
    draftLayers = nextLayers;
  }

  function applyFilters() {
    setBuildingFilterLayers(draftLayers);
  }

  function resetFilters() {
    draftLayers = buildDraftLayers([]);
    resetBuildingFilterLayers();
  }

  function applyPreset(preset) {
    const presetLayers = createBuildingFilterLayersFromPreset(preset);
    draftLayers = buildDraftLayers(presetLayers);
    setBuildingFilterLayers(presetLayers);
  }

  function getFilterRuntimeLabel(runtime) {
    const statusCode = String(runtime?.statusCode || 'idle');
    if (statusCode === 'refining') return $t('header.filterStatus.refining');
    if (statusCode === 'failed') return $t('mapPage.filterFailed');
    if (statusCode === 'too_many_matches') return $t('header.filterStatus.tooMany');
    if (statusCode === 'truncated') return $t('header.filterStatus.truncated');
    if (statusCode === 'invalid') return $t('header.filterStatus.invalid');
    if (statusCode === 'applied') return $t('header.filterStatus.applied');
    return $t('header.filterStatus.idle');
  }

  function getFilterRuntimeStats(runtime) {
    const count = Number(runtime?.count || 0);
    const elapsedMs = Number(runtime?.elapsedMs || 0);
    return `${$t('header.filterStatus.count')}: ${count}  ${$t('header.filterStatus.elapsed')}: ${elapsedMs}ms`;
  }

  function getFilterOpLabel(op) {
    const normalized = String(op || 'contains');
    if (normalized === 'equals') return translateNow('header.op.equals');
    if (normalized === 'not_equals') return translateNow('header.op.not_equals');
    if (normalized === 'starts_with') return translateNow('header.op.starts_with');
    if (normalized === 'greater_than') return translateNow('header.op.greater_than');
    if (normalized === 'greater_or_equals') return translateNow('header.op.greater_or_equals');
    if (normalized === 'less_than') return translateNow('header.op.less_than');
    if (normalized === 'less_or_equals') return translateNow('header.op.less_or_equals');
    if (normalized === 'exists') return translateNow('header.op.exists');
    if (normalized === 'not_exists') return translateNow('header.op.not_exists');
    return translateNow('header.op.contains');
  }

  function getFilterModeLabel(mode) {
    return translateNow(`header.filterLayerMode.${String(mode || 'and')}`);
  }

  function getPresetLabel(preset) {
    const currentLocale = String($locale || 'en').trim().toLowerCase();
    const localized = String(preset?.nameI18n?.[currentLocale] || '').trim();
    return localized || String(preset?.name || preset?.key || '').trim();
  }

  function describeRule(rule) {
    const keyLabel = String(rule?.key || '').trim() || translateNow('header.tagKey');
    const opLabel = getFilterOpLabel(rule?.op);
    const value = String(rule?.value || '').trim();
    if (VALUELESS_FILTER_OPS.has(String(rule?.op || ''))) {
      return `${keyLabel} · ${opLabel}`;
    }
    return `${keyLabel} · ${opLabel}${value ? ` · ${value}` : ''}`;
  }

  function describeLayer(layer) {
    const modeLabel = getFilterModeLabel(layer?.mode);
    const activeRules = Array.isArray(layer?.rules)
      ? layer.rules.filter((rule) => String(rule?.key || '').trim().length > 0)
      : [];
    const rules = activeRules.slice(0, 2);
    if (rules.length === 0) return modeLabel;
    if (rules.length === 1 && layer.mode === 'layer') return describeRule(rules[0]);
    const suffix = activeRules.length > rules.length ? ` +${activeRules.length - rules.length}` : '';
    return `${modeLabel} · ${rules.map((rule) => describeRule(rule)).join(' · ')}${suffix}`;
  }

  function scheduleFilterTagKeysRetry(delayMs = 1500) {
    if (destroyed) return;
    if (filterTagKeysRetryTimer) {
      clearTimeout(filterTagKeysRetryTimer);
    }
    filterTagKeysRetryTimer = setTimeout(() => {
      filterTagKeysRetryTimer = null;
      loadFilterTagKeys();
    }, delayMs);
  }

  async function loadFilterTagKeys() {
    filterTagKeysLoading = true;
    filterTagKeysError = '';
    try {
      const payload = await apiJsonCached('/api/filter-tag-keys', { ttlMs: 5000, signal: loadController.signal });
      const keys = Array.isArray(payload?.keys) ? payload.keys : [];
      const warmingUp = Boolean(payload?.warmingUp);
      filterTagKeys = keys;
      if (warmingUp && filterTagKeys.length === 0) {
        scheduleFilterTagKeysRetry(1500);
      }
    } catch {
      filterTagKeysError = $t('header.filterTagKeysLoadFailed');
      scheduleFilterTagKeysRetry(2500);
    } finally {
      filterTagKeysLoading = false;
    }
  }

  function scheduleFilterPresetsRetry(delayMs = 2500) {
    if (destroyed) return;
    if (filterPresetsRetryTimer) {
      clearTimeout(filterPresetsRetryTimer);
    }
    filterPresetsRetryTimer = setTimeout(() => {
      filterPresetsRetryTimer = null;
      loadFilterPresets();
    }, delayMs);
  }

  async function loadFilterPresets() {
    filterPresetsLoading = true;
    filterPresetsError = '';
    try {
      const payload = await apiJsonCached('/api/filter-presets', { ttlMs: 30_000, signal: loadController.signal });
      filterPresets = Array.isArray(payload?.items) ? payload.items : [];
    } catch {
      filterPresetsError = $t('header.presets.loadFailed');
      scheduleFilterPresetsRetry(3000);
    } finally {
      filterPresetsLoading = false;
    }
  }

  function handleFilterTagKeysChanged() {
    loadFilterTagKeys();
  }

  function handleFilterPresetsChanged() {
    loadFilterPresets();
  }

  onMount(() => {
    if (typeof window !== 'undefined') {
      window.addEventListener('archimap:filter-tag-keys-changed', handleFilterTagKeysChanged);
      window.addEventListener('archimap:filter-presets-changed', handleFilterPresetsChanged);
    }
    loadFilterTagKeys();
    loadFilterPresets();
  });

  onDestroy(() => {
    destroyed = true;
    loadController.abort();
    if (filterTagKeysRetryTimer) {
      clearTimeout(filterTagKeysRetryTimer);
      filterTagKeysRetryTimer = null;
    }
    if (filterPresetsRetryTimer) {
      clearTimeout(filterPresetsRetryTimer);
      filterPresetsRetryTimer = null;
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('archimap:filter-tag-keys-changed', handleFilterTagKeysChanged);
      window.removeEventListener('archimap:filter-presets-changed', handleFilterPresetsChanged);
    }
  });
  $effect.pre(() => {
    if (open && !panelWasOpen) {
      draftLayers = buildDraftLayers($buildingFilterLayers);
      panelWasOpen = true;
    }
  });
  $effect.pre(() => {
    if (!open && panelWasOpen) {
      panelWasOpen = false;
    }
  });
  let activeFilterCount = $derived(Array.isArray($buildingFilterLayers) ? $buildingFilterLayers.length : 0);
  let draftFilterCount = $derived(draftLayers.filter((layer) => hasActiveLayerRules(layer)).length);
  $effect.pre(() => {
    visibleCount = open ? draftFilterCount : activeFilterCount;
  });
  let filterPreviewLayers = $derived(Array.isArray($buildingFilterLayers) ? $buildingFilterLayers.slice(0, 3) : []);
</script>

{#if open}
  <div
    id="filter-shell"
    data-testid="filter-panel"
    class="filter-panel"
    out:fly={{ x: -10, y: -8, duration: prefersReducedMotion.current ? 0 : 170, opacity: 0.2 }}
  >
    <div class="panel-head">
      <div>
        <h4>{$t('header.filterTitle')}</h4>
      </div>
      <UiButton
        type="button"
        variant="secondary"
        size="close"
        aria-label={$t('header.closeFilter')}
        onclick={closePanel}
      >
        <CloseIcon class="ui-close-icon" />
      </UiButton>
    </div>

    <div class="filter-body">
      {#if activeFilterCount || $buildingFilterRuntime.statusCode !== 'idle'}
        <div role="status" class="filter-runtime" data-filter-runtime-status={$buildingFilterRuntime.statusCode}>
          <strong>{$t('header.filterStatus.label')}: {getFilterRuntimeLabel($buildingFilterRuntime)}</strong>
          <span>{getFilterRuntimeStats($buildingFilterRuntime)}</span>
          {#if activeFilterCount > 0}
            <div class="filter-preview-list">
              {#each filterPreviewLayers as layer (layer.id)}
                <span class="ui-chip layer-pill layer-preview" style:--layer-color={layer.color}>
                  {describeLayer(layer)}
                </span>
              {/each}
              {#if activeFilterCount > filterPreviewLayers.length}
                <span class="ui-chip layer-pill">+{activeFilterCount - filterPreviewLayers.length}</span>
              {/if}
            </div>
          {/if}
        </div>
      {/if}

      <div class="preset-section">
        <div class="preset-head">
          <span class="section-label">{$t('header.presets.title')}</span>
        </div>
        {#if filterPresetsError}
          <p class="text-xs text-red-600">{filterPresetsError}</p>
        {/if}
        {#if filterPresetsLoading && filterPresets.length === 0}
          <p class="text-xs ui-text-subtle">{$t('header.presets.loading')}</p>
        {:else if filterPresets.length === 0}
          <p class="text-xs ui-text-subtle">{$t('header.presets.empty')}</p>
        {:else}
          <div class="preset-list">
            {#each filterPresets as preset (preset.id)}
              <UiButton
                type="button"
                variant="secondary"
                size="xs"
                onclick={() => applyPreset(preset)}
              >
                {getPresetLabel(preset)}
              </UiButton>
            {/each}
          </div>
        {/if}
      </div>

      <FilterLayersEditor
        layers={draftLayers}
        {filterTagKeys}
        {filterTagKeysLoading}
        {filterTagKeysError}
        selectContentClassName="ui-floating-layer-map-filter max-h-72"
        colorPickerContentClassName="ui-floating-layer-map-filter"
        addLayerButtonLabel={$t('header.addLayer')}
        addLayerButtonTestId="filter-add-layer-button"
        loadingTagKeysLabel={$t('header.filterTagKeysLoading')}
        emptyTagKeysLabel={$t('header.filterTagKeysEmpty')}
        onchange={handleEditorChange}
      />
    </div>

    <div class="filter-actions">
      <UiButton
        type="button"
        data-testid="filter-reset-button"
        variant="secondary"
        size="sm"
        onclick={resetFilters}
      >
        {$t('header.resetRules')}
      </UiButton>
      <UiButton
        type="button"
        data-testid="filter-apply-button"
        size="sm"
        onclick={applyFilters}
      >
        {$t('header.applyRules')}
      </UiButton>
    </div>

  </div>
{/if}

<style>
  .filter-panel {
    position: absolute;
    top: calc(100% + 0.5rem);
    right: 0.75rem;
    width: min(39rem, calc(100vw - 1.5rem));
    max-height: min(42rem, calc(100vh - 7rem));
    max-height: min(42rem, calc(100dvh - 7rem - env(safe-area-inset-bottom, 0px)));
    overflow: hidden;
    grid-template-rows: auto minmax(0, 1fr) auto;
    overscroll-behavior: contain;
    -webkit-overflow-scrolling: touch;
    padding: 1rem;
    display: grid;
    gap: 0.8rem;
    border: 1px solid var(--panel-border);
    border-radius: var(--radius-lg);
    background: var(--panel-solid);
    box-shadow: var(--shadow-panel);
    pointer-events: auto;
    z-index: 2;
  }

  .panel-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;
  }

  .panel-head h4 {
    margin: 0.18rem 0 0;
    font-weight: 700;
    color: var(--fg-strong);
    font-size: 1.15rem;
  }

  .filter-runtime {
    display: grid;
    gap: 0.35rem;
    padding-bottom: 0.75rem;
    border-bottom: 1px solid var(--panel-border);
    color: var(--muted-strong);
    font-size: 0.78rem;
    line-height: 1.35;
  }

  .filter-runtime strong {
    font-size: 0.84rem;
  }

  .filter-runtime[data-filter-runtime-status='too_many_matches'],
  .filter-runtime[data-filter-runtime-status='truncated'] {
    padding: 0.6rem;
    border-radius: var(--control-radius);
    border: 1px solid var(--ui-map-filter-warning-border);
    background: var(--ui-map-filter-warning-bg);
    color: var(--ui-map-filter-warning-text);
  }

  .filter-runtime[data-filter-runtime-status='invalid'] {
    padding: 0.6rem;
    border-radius: var(--control-radius);
    border: 1px solid var(--ui-map-filter-danger-border);
    background: var(--ui-map-filter-danger-bg);
    color: var(--ui-map-filter-danger-text);
  }

  .filter-body {
    display: grid;
    gap: 1rem;
    overflow: auto;
    overscroll-behavior: contain;
    padding: 0.2rem;
    margin: -0.2rem;
  }

  .preset-list, .filter-preview-list {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  .filter-actions {
    padding-top: 0.8rem;
    border-top: 1px solid var(--panel-border);
    justify-content: flex-end;
    display: flex;
    flex-wrap: wrap;
    gap: 0.45rem;
  }

  .layer-pill {
    min-width: 0;
    overflow-wrap: anywhere;
    padding: 0.32rem 0.4rem;
    gap: 0.25rem;
  }

  .layer-preview {
    background: color-mix(in srgb, var(--layer-color) 10%, var(--panel-solid));
    border-color: color-mix(in srgb, var(--layer-color) 35%, var(--panel-border));
    color: var(--fg-strong);
  }

  .layer-preview::before {
    content: '';
    flex: none;
    width: 0.55rem;
    height: 0.55rem;
    background: var(--layer-color);
    border-radius: 50%;
    box-shadow: inset 0 0 0 1px rgb(0 0 0 / 15%);
  }

  .preset-section {
    display: grid;
    gap: 0.65rem;
  }

  .preset-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
  }

  .section-label {
    font-size: 0.78rem;
    font-weight: 700;
    color: var(--muted);
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  @media (max-width: 720px) {
    .filter-panel {
      right: auto;
      left: 0.5rem;
      width: calc(100vw - 1rem);
      max-height: min(42rem, calc(100dvh - var(--nav-clearance) - 1.25rem - env(safe-area-inset-bottom, 0px)));
      margin-bottom: calc(0.75rem + env(safe-area-inset-bottom, 0px));
    }

    .filter-actions :global(.ui-button) {
      flex: 1;
    }

    .preset-head {
      align-items: flex-start;
      flex-direction: column;
    }
  }
</style>
