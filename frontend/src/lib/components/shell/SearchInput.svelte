<script>
  import SearchIcon from '$lib/components/icons/SearchIcon.svelte';
  import { t, translateNow } from '$lib/i18n/index';
  import { openSearchModal, requestSearch, resetSearchState, searchState, setSearchQuery } from '$lib/stores/search';

  let activeSearchText = $derived(String($searchState.query || '').trim());
  let searchReady = $derived(activeSearchText.length >= 2);

  function submitSearch(event) {
    event.preventDefault();
    const text = String($searchState.query || '').trim().slice(0, 120);
    setSearchQuery(text);
    openSearchModal(text);
    requestSearch({ query: text, append: false });
  }

  function onSearchInput(event) {
    const text = String(event.currentTarget.value || '').slice(0, 120);
    setSearchQuery(text);
    if (String(text).trim().length === 0) {
      resetSearchState(translateNow('search.minChars'));
    }
  }
</script>

<form class="search" onsubmit={submitSearch}>
  <SearchIcon width="16" height="16" />
  <input
    type="search"
    aria-label={$t('header.openSearch')}
    placeholder={$t('header.searchPlaceholder')}
    value={$searchState.query}
    maxlength="120"
    oninput={onSearchInput}
  />
  {#if searchReady}
    <button type="submit" class="search-submit">{$t('common.search')}</button>
  {/if}
</form>

<style>
  .search {
    display: flex;
    align-items: center;
    gap: 0.65rem;
    min-width: 0;
    width: 100%;
    height: 2.75rem;
    padding: 0.25rem 0.35rem 0.25rem 0.95rem;
    border: 1px solid var(--panel-border);
    border-radius: var(--control-radius);
    background: var(--ui-surface-soft);
    transition: background-color 140ms, border-color 140ms, box-shadow 140ms;
    color: var(--muted);
  }

  .search:focus-within {
    border-color: hsl(var(--ring));
    background: var(--panel-solid);
    box-shadow: 0 0 0 3px var(--accent-soft);
  }

  .search input {
    min-width: 0;
    width: 100%;
    border: 0;
    outline: 0;
    background: transparent;
    color: var(--fg-strong);
    font-size: 0.92rem;
  }

  .search input::placeholder {
    color: var(--muted);
  }

  .search-submit {
    border: 0;
    padding: 0.42rem 0.85rem;
    border-radius: var(--control-radius);
    background: var(--accent);
    color: var(--accent-contrast);
    font-size: 0.8rem;
    font-weight: 700;
    cursor: pointer;
  }

  @media (max-width: 768px) {
    .search {
      display: none;
    }
  }
</style>
