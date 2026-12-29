<script>
  import { browser } from '$app/env';
  import { onDestroy, onMount, tick } from 'svelte';
  import { UiButton, UiInput, UiScrollArea } from '$lib/components/base';
  import MapPin from '@lucide/svelte/icons/map-pin';
  import { prefersReducedMotion } from 'svelte/motion';
  import { fly } from 'svelte/transition';
  import CloseIcon from '$lib/components/icons/CloseIcon.svelte';
  import SearchIcon from '$lib/components/icons/SearchIcon.svelte';
  import {
    closeSearchModal,
    requestSearch,
    resetSearchState,
    searchMapState,
    searchState,
    setSearchQuery
  } from '$lib/stores/search';
  import { locale, t } from '$lib/i18n/index';
  import { toHumanArchitectureStyle } from '$lib/utils/architecture-style';

  let { onSelectResult = undefined } = $props();
  const DESKTOP_INTERACTIVE_MEDIA_QUERY = '(min-width: 768px)';
  const SEARCH_VISIBLE_PRIORITY_LIMIT = 120;
  const SEARCH_RENDER_LIMIT = 200;

  let debounceTimer = null;
  let searchInputEl = $state(null);
  let hadOpenState = $state();
  let isDesktopInteractive = $state(false);
  let removeDesktopMediaListener = null;
  let displayedResults = $derived(buildDisplayedResults($searchMapState.items, $searchState.items));
  let visibleResultsTotal = $derived(Math.max(0, Number($searchMapState.total || 0)));
  let queryIsActive = $derived(Boolean($searchState.mapActive) && String($searchState.query || '').trim().length >= 2);
  let searchStatusVisible = $derived(String($searchState.query || '').trim().length < 2
    || Boolean($searchState.mapActive)
    || Boolean($searchState.loading)
    || Boolean($searchState.loadingMore)
    || Boolean($searchState.error)
    || ($searchState.items?.length || 0) > 0);
  let showVisibleMapStatus = $derived(queryIsActive && ($searchMapState.loading || visibleResultsTotal > 0 || $searchMapState.truncated));
  let visibleListLimited = $derived(Boolean($searchMapState.truncated || visibleResultsTotal > SEARCH_VISIBLE_PRIORITY_LIMIT));

  function onDialogKeydown(event) {
    if (event.key === 'Escape') {
      closeSearchModal();
    }
  }

  function onSearchSubmit(event) {
    event.preventDefault();
    clearTimeout(debounceTimer);
    const text = String($searchState.query || '').trim();
    requestSearch({ query: text, append: false });
  }

  function onSearchInput(event) {
    const text = String(event.currentTarget.value || '').slice(0, 120);
    setSearchQuery(text);
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      const normalized = String(text || '').trim();
      if (normalized.length === 0) {
        resetSearchState($t('search.minChars'));
        return;
      }
      requestSearch({ query: normalized, append: false });
    }, 320);
  }

  function loadMore() {
    requestSearch({ query: $searchState.query, append: true });
  }

  function selectResult(item) {
    onSelectResult?.(item);
  }

  function getItemKey(item) {
    const osmType = String(item?.osmType || '').trim();
    const osmId = Number(item?.osmId);
    if (!osmType || !Number.isInteger(osmId) || osmId <= 0) return '';
    return `${osmType}/${osmId}`;
  }

  function buildDisplayedResults(visibleItems, searchItems) {
    const entries = [];
    const seen = new Set();
    let visibleCount = 0;

    for (const item of Array.isArray(visibleItems) ? visibleItems : []) {
      const key = getItemKey(item);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      entries.push({
        key,
        item,
        visibleOnMap: true
      });
      visibleCount += 1;
      if (visibleCount >= SEARCH_VISIBLE_PRIORITY_LIMIT || entries.length >= SEARCH_RENDER_LIMIT) {
        break;
      }
    }

    for (const item of Array.isArray(searchItems) ? searchItems : []) {
      if (entries.length >= SEARCH_RENDER_LIMIT) break;
      const key = getItemKey(item);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      entries.push({
        key,
        item,
        visibleOnMap: false
      });
    }

    return entries;
  }

  function updateDesktopInteractiveState(matches = false) {
    isDesktopInteractive = Boolean(matches);
  }

  onMount(() => {
    if (!browser || typeof window.matchMedia !== 'function') return undefined;
    const mediaQuery = window.matchMedia(DESKTOP_INTERACTIVE_MEDIA_QUERY);
    const handleChange = (event) => {
      updateDesktopInteractiveState(event.matches);
    };
    updateDesktopInteractiveState(mediaQuery.matches);

    if (typeof mediaQuery.addEventListener === 'function') {
      mediaQuery.addEventListener('change', handleChange);
      removeDesktopMediaListener = () => mediaQuery.removeEventListener('change', handleChange);
    } else if (typeof mediaQuery.addListener === 'function') {
      mediaQuery.addListener(handleChange);
      removeDesktopMediaListener = () => mediaQuery.removeListener(handleChange);
    }

    return () => {
      removeDesktopMediaListener?.();
      removeDesktopMediaListener = null;
    };
  });

  onDestroy(() => {
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    removeDesktopMediaListener?.();
    removeDesktopMediaListener = null;
  });

  $effect.pre(() => {
    if ($searchState.modalOpen && !hadOpenState) {
      hadOpenState = true;
      tick().then(() => searchInputEl?.focus());
    } else if (!$searchState.modalOpen && hadOpenState) {
      hadOpenState = false;
    }
  });
</script>

{#if $searchState.modalOpen}
  <div id="search-modal" class="search-backdrop">
    {#if !isDesktopInteractive}
      <button
        type="button"
        class="search-dismiss-layer"
        tabindex="-1"
        aria-label={$t('common.close')}
        onclick={closeSearchModal}
      ></button>
    {/if}

    <div
      class="search-modal"
      in:fly={{ x: isDesktopInteractive ? -12 : 0, y: isDesktopInteractive ? 0 : 10, duration: prefersReducedMotion.current ? 0 : 180 }}
      role="dialog"
      tabindex="-1"
      aria-modal={isDesktopInteractive ? 'false' : 'true'}
      aria-label={$t('search.modalAriaLabel')}
      onkeydown={onDialogKeydown}
    >

      <header class="search-head">
        <div class="search-head-copy">
          <h3>{$t('search.modalTitle')}</h3>
        </div>
        <UiButton
          type="button"
          variant="secondary"
          size="close"
          className="shrink-0"
          onclick={closeSearchModal}
          aria-label={$t('common.close')}
        >
          <CloseIcon class="ui-close-icon" />
        </UiButton>
      </header>

      <form class="search-form" onsubmit={onSearchSubmit}>
        <div class="search-field-shell">
          <SearchIcon width="16" height="16" />
          <UiInput
            id="search-modal-input"
            maxlength="120"
            aria-label={$t('search.modalTitle')}
            bind:this={searchInputEl}
            type="search"
            placeholder={$t('search.inputPlaceholder')}
            value={$searchState.query}
            className="border-0 bg-transparent px-0 shadow-none hover:bg-transparent focus:bg-transparent focus-visible:ring-0 focus-visible:ring-offset-0"
            oninput={onSearchInput}
          />
        </div>
      </form>

      <div class="search-meta" role="status">
        <div class="search-meta-copy">
          {#if searchStatusVisible && displayedResults.length > 0 && !$searchState.loading}
            <p id="search-results-status" class="search-status">{$searchState.status}</p>
          {/if}
          {#if showVisibleMapStatus}
            <p class="search-viewport-status" data-loading={$searchMapState.loading ? 'true' : 'false'}>
              {#if $searchMapState.loading}
                {$t('search.visibleLoading')}
              {:else}
                {$t('search.visibleNow', { count: visibleResultsTotal })}
                {#if visibleListLimited}
                  <span class="search-viewport-status-note">{$t('search.visibleTruncated')}</span>
                {/if}
              {/if}
            </p>
          {/if}
        </div>
      </div>

      <UiScrollArea
        id="search-results-list"
        className="min-h-0 [overscroll-behavior:contain]"
        contentClassName="grid content-start pr-1"
      >
        {#if $searchState.loading}
          <div class="search-empty" role="status">{$t('search.loading')}</div>
        {:else if displayedResults.length === 0}
          <div class="search-empty" role="status">
            <SearchIcon width="24" height="24" />
            <span>{$searchState.status || $t('search.minChars')}</span>
          </div>
        {:else}
          {#each displayedResults as entry (entry.key)}
            <button type="button" class="search-item" onclick={() => selectResult(entry.item)}>
              <span class="search-item-title">{entry.item.name || entry.item.address || $t('search.untitled')}</span>
              {#if entry.item.address && entry.item.name}
                <span class="search-address">{entry.item.address}</span>
              {/if}
              {#if entry.item.style || entry.item.architect || entry.item.designRef}
                <span class="search-facts">
                  {#if entry.item.style}
                    <span><span class="sr-only">{$t('search.style')} </span>{toHumanArchitectureStyle(entry.item.style, $locale) || entry.item.style}</span>
                  {/if}
                  {#if entry.item.architect}
                    <span><span class="sr-only">{$t('search.architect')} </span>{entry.item.architect}</span>
                  {/if}
                  {#if entry.item.designRef}
                    <span>{$t('buildingModal.designRef')} {entry.item.designRef}</span>
                  {/if}
                </span>
              {/if}
              <span class="search-item-meta">
                {#if entry.visibleOnMap}
                  <span class="search-location"><MapPin size={14} aria-hidden="true" />{$t('search.visibleOnMap')}</span>
                {/if}
                <span>{entry.item.osmType}/{entry.item.osmId}</span>
                <span class="sr-only">{$t('search.toBuilding')}</span>
              </span>
            </button>
          {/each}
        {/if}
      </UiScrollArea>

      {#if $searchState.hasMore}
        <UiButton
          id="search-load-more-btn"
          type="button"
          variant="secondary"
          className="w-full justify-center"
          onclick={loadMore}
          disabled={$searchState.loadingMore}
        >
          {$searchState.loadingMore ? $t('search.loadingMore') : $t('search.loadMore')}
        </UiButton>
      {/if}
    </div>
  </div>
{/if}

<style>
  .search-backdrop {
    --search-modal-top-gap: calc(var(--nav-clearance) + 0.55rem);
    --search-modal-side-gap: 0.75rem;
    --search-modal-bottom-gap: calc(0.75rem + env(safe-area-inset-bottom, 0px));
    position: fixed;
    inset: 0;
    z-index: 980;
    display: flex;
    align-items: flex-start;
    justify-content: flex-start;
    padding: var(--search-modal-top-gap) var(--search-modal-side-gap) var(--search-modal-bottom-gap);
    background: transparent;
  }

  .search-dismiss-layer {
    position: absolute;
    inset: 0;
    border: 0;
    padding: 0;
    background: transparent;
  }

  .search-modal {
    position: relative;
    z-index: 1;
    width: 100%;
    height: calc(100vh - var(--search-modal-top-gap) - var(--search-modal-bottom-gap));
    height: calc(100dvh - var(--search-modal-top-gap) - var(--search-modal-bottom-gap));
    max-height: calc(100vh - var(--search-modal-top-gap) - var(--search-modal-bottom-gap));
    max-height: calc(100dvh - var(--search-modal-top-gap) - var(--search-modal-bottom-gap));
    overflow: hidden;
    display: grid;
    grid-template-rows: auto auto auto minmax(0, 1fr) auto;
    gap: 0.8rem;
    padding: 0.95rem 1rem 1rem;
    border: 1px solid var(--panel-border);
    border-radius: var(--radius-lg);
    background: var(--panel-solid);
    box-shadow: var(--shadow-panel);
    overscroll-behavior: contain;
  }

  .search-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;
  }

  .search-head-copy {
    display: grid;
    gap: 0.2rem;
  }

  .search-head h3 {
    margin: 0;
    font-size: 1.2rem;
    font-weight: 700;
    color: var(--fg-strong);
  }

  .search-form {
    margin: 0;
  }

  .search-field-shell {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    padding-inline: 0.8rem;
    border-radius: var(--control-radius);
    border: 1px solid var(--panel-border);
    background: var(--ui-surface-soft);
    color: var(--muted);
  }

  .search-field-shell:focus-within {
    border-color: hsl(var(--ring));
    background: var(--panel-solid);
    box-shadow: 0 0 0 3px var(--accent-soft);
  }

  .search-meta-copy, .search-item-meta, .search-facts, .search-location {
    display: flex;
    align-items: center;
    gap: 0.35rem 0.6rem;
    flex-wrap: wrap;
  }

  .search-meta-copy, .search-item-meta {
    justify-content: space-between;
    color: var(--muted);
    font-size: 0.825rem;
    font-variant-numeric: tabular-nums;
  }

  .search-viewport-status, .search-location {
    color: var(--accent-ink);
    font-weight: 600;
  }

  .search-item {
    display: grid;
    gap: 0.35rem;
    width: 100%;
    padding: 1rem 0.65rem;
    text-align: left;
    overflow-wrap: anywhere;
    border-top: 1px solid var(--panel-border);
    transition: background-color 140ms ease;
  }

  .search-item:hover, .search-item:focus-visible {
    background: var(--ui-surface-soft);
    outline-offset: -2px;
  }

  .search-item-title {
    color: var(--fg-strong);
    font-size: 1rem;
    font-weight: 650;
    line-height: 1.35;
  }

  .search-address, .search-facts {
    font-size: 0.9rem;
    color: var(--muted-strong);
  }

  .search-facts {
    color: var(--muted);
  }

  .search-facts > span + span::before {
    content: '·';
    margin-right: 0.6rem;
  }

  .search-item-meta {
    margin-top: 0.25rem;
  }

  .search-empty {
    display: grid;
    justify-items: center;
    padding: 2rem 1rem;
    gap: 0.85rem;
    color: var(--muted);
    text-align: center;
  }

  @media (min-width: 768px) {
    .search-backdrop {
      --search-modal-top-gap: calc(var(--nav-clearance) + var(--desktop-surface-gap));
      --search-modal-side-gap: 0.85rem;
      --search-modal-bottom-gap: 0.85rem;
      background: transparent;
      pointer-events: none;
    }

    .search-modal {
      width: clamp(25rem, 32vw, 31rem);
      pointer-events: auto;
    }

    .search-dismiss-layer {
      display: none;
    }
  }

</style>
