<script>
  import { prefersReducedMotion } from 'svelte/motion';
  import { locale, t } from '$lib/i18n/index';
  import { UiButton, UiCard } from '$lib/components/base';
  import CloseIcon from '$lib/components/icons/CloseIcon.svelte';
  import RefreshIcon from '$lib/components/icons/RefreshIcon.svelte';
  import TrashIcon from '$lib/components/icons/TrashIcon.svelte';
  import { resolveUiLocaleTag } from '$lib/utils/edit-ui.js';
  import { quintOut } from 'svelte/easing';
  import { fade, scale } from 'svelte/transition';

  let {
    visible = false,
    loading = false,
    canLoad = false,
    hasCachedData = false,
    messageKey = 'idle',
    message = '',
    error = '',
    progressDone = 0,
    progressTotal = 0,
    lastSyncedAt = 0,
    onLoad = () => {},
    onRefresh = () => {},
    onClearCache = () => {}
  } = $props();
  let collapsed = $state(false);

  let normalizedDone = $derived(Math.max(0, Math.trunc(Number(progressDone) || 0)));
  let normalizedTotal = $derived(Math.max(0, Math.trunc(Number(progressTotal) || 0)));
  let normalizedProgress = $derived(normalizedTotal > 0
    ? Math.max(0, Math.min(100, Math.round((normalizedDone / normalizedTotal) * 100)))
    : 0);
  let normalizedLastSyncedAt = $derived(Math.max(0, Math.trunc(Number(lastSyncedAt) || 0)));
  let messageText = $derived(String(message || '').trim());
  let title = $derived($t('mapPage.overpassFallback.title'));
  let body = $derived($t('mapPage.overpassFallback.description'));
  let loadButtonLabel = $derived($t('mapPage.overpassFallback.loadAction'));
  let refreshButtonLabel = $derived($t('mapPage.overpassFallback.refreshAction'));
  let clearCacheButtonLabel = $derived($t('mapPage.overpassFallback.clearCache'));
  let lastSyncLabel = $derived($t('mapPage.overpassFallback.lastSync'));
  let zoomHintLabel = $derived($t('mapPage.overpassFallback.zoomIn'));
  let cacheReadyLabel = $derived($t('mapPage.overpassFallback.cacheReady'));
  let collapseButtonLabel = $derived($t('mapPage.overpassFallback.collapse'));
  let expandButtonLabel = $derived($t('mapPage.overpassFallback.expand'));
  let isZoomTooLow = $derived(Boolean(!loading && !error && messageKey === 'zoomIn'));
  let isCacheReady = $derived(Boolean(!loading && !error && messageKey === 'cacheReady'));
  let zoomHint = $derived(isZoomTooLow ? zoomHintLabel : (isCacheReady ? cacheReadyLabel : messageText || cacheReadyLabel));
  let showZoomHint = $derived(Boolean(!loading && !error && (isZoomTooLow || isCacheReady)));
  let showLoadAction = $derived(Boolean(!loading && !error && canLoad));
  let showRefreshAction = $derived(Boolean(hasCachedData && !loading && !error && (isCacheReady || canLoad)));
  let showClearCacheAction = $derived(Boolean(hasCachedData && !loading));
  let hasLastSyncInfo = $derived(normalizedLastSyncedAt > 0);
  let showHeaderSyncMeta = $derived(Boolean(showLoadAction && hasLastSyncInfo));
  let showActionSyncMeta = $derived(Boolean(!showLoadAction && hasLastSyncInfo));
  $effect.pre(() => {
    if (!visible) {
      collapsed = false;
    }
  });
  let actionsLayoutClass = $derived(showLoadAction || showActionSyncMeta
    ? 'overpass-fallback-actions--split'
    : 'overpass-fallback-actions--icons');
  let lastSyncedLabel = $derived(normalizedLastSyncedAt > 0
    ? new Intl.DateTimeFormat(resolveUiLocaleTag($locale), {
        dateStyle: 'medium',
        timeStyle: 'short'
      }).format(new Date(normalizedLastSyncedAt))
    : '');
  let showOverlay = $derived(Boolean(visible));

  function handleLoad(event) {
    event.preventDefault();
    onLoad?.();
  }

  function handleRefresh(event) {
    event.preventDefault();
    onRefresh?.();
  }

  function handleClearCache(event) {
    event.preventDefault();
    onClearCache?.();
  }

  function handleCollapse(event) {
    event.preventDefault();
    collapsed = true;
  }

  function handleExpand(event) {
    event.preventDefault();
    collapsed = false;
  }
</script>

{#if showOverlay}
  <div
    class={`overpass-fallback-overlay ${collapsed ? 'overpass-fallback-overlay--collapsed' : ''}`}
    role="dialog"
    aria-label={collapsed ? title : undefined}
    aria-labelledby={collapsed ? undefined : 'overpass-fallback-title'}
    aria-live="polite"
    aria-busy={loading ? 'true' : 'false'}
    transition:fade={{ duration: prefersReducedMotion.current ? 0 : 120 }}
  >
    {#if collapsed}
      <div class="overpass-fallback-expand-shell" transition:scale={{ start: 0.9, duration: prefersReducedMotion.current ? 0 : 140, easing: quintOut }}>
        <UiButton
          type="button"
          variant="secondary"
          size="square-sm"
          className="overpass-fallback-expand-button"
          aria-label={expandButtonLabel}
          title={expandButtonLabel}
          onclick={handleExpand}
        >
          <RefreshIcon size={16} />
        </UiButton>
      </div>
    {:else}
      <div class="overpass-fallback-card-shell" transition:scale={{ start: 0.96, duration: prefersReducedMotion.current ? 0 : 180, easing: quintOut }}>
        <UiCard padded className="overpass-fallback-card">
          <div class="overpass-fallback-header">
            <div class="overpass-fallback-titlewrap">
              <div class="overpass-fallback-title" id="overpass-fallback-title">{title}</div>
              <p class="overpass-fallback-body">{body}</p>
              {#if showZoomHint}
                <p class="overpass-fallback-note">{zoomHint}</p>
              {/if}
              {#if showHeaderSyncMeta}
                <p class="overpass-fallback-meta">
                  <span class="overpass-fallback-meta-label">{lastSyncLabel}</span>
                  <span class="overpass-fallback-meta-value">{lastSyncedLabel}</span>
                </p>
              {/if}
            </div>
          <UiButton
            type="button"
            variant="secondary"
            size="close"
            className="shrink-0"
            aria-label={collapseButtonLabel}
            title={collapseButtonLabel}
            onclick={handleCollapse}
          >
            <CloseIcon class="ui-close-icon" />
          </UiButton>
          </div>

          <div class="overpass-fallback-copy">
            {#if loading && normalizedTotal > 0}
              <div
                class="overpass-fallback-progress-track"
                role="progressbar"
                aria-valuemin="0"
                aria-valuemax="100"
                aria-valuenow={normalizedProgress}
              >
                <div
                  class="overpass-fallback-progress-fill"
                  style={`width: ${normalizedProgress}%`}
                ></div>
              </div>
            {/if}
          </div>

          <div class={`overpass-fallback-actions ${actionsLayoutClass}`}>
            {#if error}
              <UiButton
                type="button"
                variant="primary"
                className="overpass-fallback-load-button"
                onclick={handleLoad}
              >
                {$t('mapPage.overpassFallback.retry')}
              </UiButton>
              {#if showClearCacheAction}
                <UiButton
                  type="button"
                  variant="danger"
                  size="square-sm"
                  className="overpass-fallback-icon-button"
                  aria-label={clearCacheButtonLabel}
                  title={clearCacheButtonLabel}
                  onclick={handleClearCache}
                >
                  <TrashIcon size={16} />
                </UiButton>
              {/if}
            {:else if !loading}
              {#if showLoadAction}
                <UiButton
                  type="button"
                  variant="primary"
                  className="overpass-fallback-load-button"
                  onclick={handleLoad}
                >
                  {loadButtonLabel}
                </UiButton>
              {:else if showActionSyncMeta}
                <p class="overpass-fallback-meta">
                  <span class="overpass-fallback-meta-label">{lastSyncLabel}</span>
                  <span class="overpass-fallback-meta-value">{lastSyncedLabel}</span>
                </p>
              {/if}
              {#if showRefreshAction}
                <UiButton
                  type="button"
                  variant="secondary"
                  size="square-sm"
                  className="overpass-fallback-icon-button"
                  aria-label={refreshButtonLabel}
                  title={refreshButtonLabel}
                  onclick={handleRefresh}
                >
                  <RefreshIcon size={16} />
                </UiButton>
              {/if}
              {#if showClearCacheAction}
                <UiButton
                  type="button"
                  variant="danger"
                  size="square-sm"
                  className="overpass-fallback-icon-button"
                  aria-label={clearCacheButtonLabel}
                  title={clearCacheButtonLabel}
                  onclick={handleClearCache}
                >
                  <TrashIcon size={16} />
                </UiButton>
              {/if}
            {/if}
          </div>
        </UiCard>
      </div>
    {/if}
  </div>
{/if}

<style>
  .overpass-fallback-overlay {
    position: fixed;
    left: 0.75rem;
    bottom: 0.75rem;
    z-index: 12;
    width: min(24rem, calc(100vw - 1.5rem));
    pointer-events: none;
  }

  .overpass-fallback-overlay--collapsed {
    width: fit-content;
    display: inline-flex;
    align-items: flex-end;
  }

  :global(.overpass-fallback-card) {
    position: relative;
    display: grid;
    gap: 0.9rem;
    pointer-events: auto;
    transform-origin: left bottom;
    border: 1px solid color-mix(in srgb, var(--color-border) 72%, transparent);
    background:
      linear-gradient(180deg, color-mix(in srgb, var(--color-card) 95%, white) 0%, color-mix(in srgb, var(--color-card) 88%, transparent) 100%);
    box-shadow: 0 24px 60px rgba(6, 12, 24, 0.28);
    backdrop-filter: blur(16px);
    overflow: hidden;
  }

  .overpass-fallback-card-shell {
    display: inline-flex;
    width: min(24rem, calc(100vw - 1.5rem));
    pointer-events: auto;
    transform-origin: left bottom;
  }

  .overpass-fallback-header,
  .overpass-fallback-copy,
  .overpass-fallback-actions {
    position: relative;
    z-index: 1;
  }

  .overpass-fallback-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;
  }

  .overpass-fallback-titlewrap {
    display: grid;
    gap: 0.4rem;
    min-width: 0;
  }

  .overpass-fallback-body {
    margin: 0;
    color: var(--color-muted-foreground);
    font-size: 0.88rem;
    line-height: 1.45;
  }

  .overpass-fallback-note,
  .overpass-fallback-meta {
    margin: 0;
    color: color-mix(in srgb, var(--color-muted-foreground) 82%, var(--color-card-foreground));
    font-size: 0.78rem;
    line-height: 1.35;
  }

  .overpass-fallback-meta {
    display: grid;
    gap: 0.18rem;
  }

  .overpass-fallback-meta-label {
    font-weight: 600;
  }

  .overpass-fallback-meta-value {
    word-break: break-word;
  }

  .overpass-fallback-copy {
    display: grid;
    gap: 0.45rem;
  }

  .overpass-fallback-title {
    color: var(--color-card-foreground);
    font-size: 1rem;
    font-weight: 700;
    line-height: 1.2;
  }

  .overpass-fallback-progress-track {
    width: 100%;
    height: 0.45rem;
    overflow: hidden;
    border-radius: 999px;
    background: color-mix(in srgb, var(--color-muted) 82%, transparent);
  }

  .overpass-fallback-progress-fill {
    height: 100%;
    border-radius: inherit;
    background: linear-gradient(90deg, var(--color-primary), color-mix(in srgb, var(--color-primary) 62%, white));
    transition: width 180ms ease;
  }

  .overpass-fallback-actions {
    display: grid;
    gap: 0.5rem;
    width: 100%;
    align-items: center;
  }

  .overpass-fallback-actions--split {
    grid-template-columns: minmax(0, 1fr) auto auto;
  }

  .overpass-fallback-actions--icons {
    grid-template-columns: auto auto;
    justify-content: end;
  }

  :global(.overpass-fallback-load-button) {
    width: 100%;
    min-width: 0;
  }

  :global(.overpass-fallback-icon-button) {
    width: 2.5rem;
    min-width: 2.5rem;
    height: 2.5rem;
    min-height: 2.5rem;
    padding: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }

  :global(.overpass-fallback-icon-button svg) {
    width: 1rem;
    height: 1rem;
  }

  :global(.overpass-fallback-expand-button) {
    pointer-events: auto;
  }

  .overpass-fallback-expand-shell {
    display: inline-flex;
    width: fit-content;
    pointer-events: auto;
    transform-origin: left bottom;
  }
</style>
