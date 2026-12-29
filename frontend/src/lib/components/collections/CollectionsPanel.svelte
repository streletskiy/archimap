<script>
  import { tick, onDestroy, untrack } from 'svelte';
  import { beforeNavigate } from '$app/navigation';
  import { ArrowLeft, BookMarked, ChevronDown, ChevronUp, Crosshair, Plus, X, Link2, Check } from '@lucide/svelte';
  import { UiButton, UiPressableCard } from '$lib/components/base';
  import { t } from '$lib/i18n/index';
  import { session } from '$lib/stores/auth';
  import { buildingModalOpen } from '$lib/stores/ui';
  import { listLabel } from '$lib/services/building-lists';
  import { collectionLocation } from '$lib/services/collection-location';
  import {
    collectionScope, collectionsCollapsed, catalog, collectionLoading, collectionError, collectionEditor, collectionFit,
    loadCollections, showCollections, closeCollections, collectionGroups, collectionPicking
  } from '$lib/stores/building-lists';
  import CollectionResults from './CollectionResults.svelte';
  import CollectionEditor from './CollectionEditor.svelte';

  let { onbuilding } = $props();
  let panel;
  let editor = $state();
  let copied = $state('');
  let copyTimer;
  let admin = $derived(Boolean($session.user?.isAdmin));
  let list = $derived($catalog.lists.find(l => l.id === $collectionScope.listId));
  let category = $derived($catalog.categories.find(c => c.id === (list?.categoryId || $collectionScope.categoryId)));
  let isHome = $derived(!$collectionScope.listId && !$collectionScope.categoryId);
  let title = $derived(isHome ? $t('collections.title') : list?.title || category?.title || $t('collections.title'));

  $effect(() => {
    if (!$session.loading) {
      $session.user;
      void loadCollections();
    }
  });

  $effect(() => {
    $collectionScope;
    $collectionEditor;
    if (!$collectionsCollapsed) {
      void tick().then(() => {
        if (!panel) return;
        panel.scrollTop = 0;
        if (!untrack(() => $collectionEditor)) panel.focus({preventScroll: true});
      });
    }
  });

  onDestroy(() => clearTimeout(copyTimer));
  beforeNavigate(event => {
    if (!event.willUnload && editor && !editor.canClose()) event.cancel();
  });

  function back() {
    if ($collectionEditor) editor?.close();
    else if ($collectionScope.entryId) showCollections({ ...$collectionScope, entryId: '' });
    else if (list && category) showCollections({ categoryId: category.id });
    else if (!isHome) showCollections();
    else dismiss();
  }

  function dismiss() {
    closeCollections();
    document.querySelector('[data-testid="collections-trigger"]')?.focus();
  }

  function escape(event) {
    if (event.key !== 'Escape' || event.defaultPrevented || $buildingModalOpen) return;
    if (document.querySelector('dialog[open], [data-slot="select-content"], .nav-backdrop, [role="dialog"]')) return;
    if ($collectionPicking) {
      collectionPicking.set(false);
      collectionsCollapsed.set(false);
    } else if (!$collectionsCollapsed) back();
  }

  async function copyLink() {
    const url = collectionLocation(new URL(window.location.href), $collectionScope, true);
    try {
      await navigator.clipboard.writeText(url.toString());
      copied = $t('collections.copied');
    } catch { copied = $t('collections.copyFailed'); }
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => copied = '', 2400);
  }

  async function saved(kind, id, deleted) {
    const previous = $collectionScope;
    const categoryId = category?.id;
    const data = await loadCollections(true);
    collectionEditor.set(null);
    if (!data) return;
    if (kind === 'category') showCollections(deleted ? {} : { categoryId: id });
    if (kind === 'list') showCollections(deleted ? (categoryId ? {categoryId} : {}) : {listId: id});
    if (kind === 'entry') {
      const item = data.entries.find(e => e.id === id);
      showCollections(item ? {listId: item.listId, entryId: id} : { ...previous, result: '', entryId: '' });
    }
  }
</script>

<svelte:window onkeydown={escape} />

<aside bind:this={panel} data-testid="collections-panel" aria-label={$t('collections.title')} tabindex="-1"
  class={{collapsed:$collectionsCollapsed, editing:Boolean($collectionEditor), home:isHome, obscured:$buildingModalOpen}}>
  {#if !$collectionEditor || $collectionsCollapsed}
    <div class="topline">
      {#if !isHome && !$collectionsCollapsed}
        <UiButton variant="ghost" size="icon" aria-label={$t('collections.back')} onclick={back}><ArrowLeft size={19} /></UiButton>
      {:else}
        <span class="book"><BookMarked size={19} /></span>
      {/if}
      <h2>{$collectionPicking ? $t('collections.pickBuilding') : isHome || $collectionsCollapsed ? title : $t('collections.title')}</h2>
      {#if !isHome && !$collectionsCollapsed && (list || category)}
        <UiButton size="icon" variant="ghost" aria-label={$t('collections.share')} title={$t('collections.share')} onclick={copyLink}>
          {#if copied}<Check size={18}/>{:else}<Link2 size={18} />{/if}
        </UiButton>
        {#if $collectionGroups.length}
          <UiButton size="icon" variant="ghost" title={$t('collections.locate')} aria-label={$t('collections.locate')} onclick={() => collectionFit.update(n => n+1)}><Crosshair size={18} /></UiButton>
        {/if}
      {/if}
      <UiButton size="icon" variant="ghost" aria-label={$collectionsCollapsed ? $t('collections.expand') : $t('collections.collapse')} onclick={() => collectionsCollapsed.set(!$collectionsCollapsed)}>
        {#if $collectionsCollapsed}<ChevronUp size={19} />{:else}<ChevronDown size={19} />{/if}
      </UiButton>
      {#if !$collectionEditor}
        <UiButton size="icon" variant="ghost" title={$t('collections.close')} aria-label={$t('collections.close')} onclick={dismiss}><X size={19} /></UiButton>
      {/if}
    </div>
    {#if copied}<span class="message" role="status">{copied}</span>{/if}
  {/if}
  <div class="body" hidden={$collectionsCollapsed}>
    {#if $collectionEditor && admin}
      {#key $collectionEditor}
        <CollectionEditor bind:this={editor} target={$collectionEditor} data={$catalog}
          onclose={() => { collectionEditor.set(null); void loadCollections(true); }} onsaved={saved} />
      {/key}
    {:else if $collectionLoading || $session.loading}
      <p role="status">{$t('collections.loading')}</p>
    {:else if $collectionError}
      <p role="alert">{$t('collections.error')}</p>
      <UiButton variant="secondary" onclick={() => loadCollections(true)}>{$t('collections.retry')}</UiButton>
    {:else if isHome}
      {#if admin}
        <div class="tools">
          <UiButton size="sm" data-testid="collection-new-list" onclick={() => collectionEditor.set({kind:'list'})}><Plus size={16} /> {$t('collections.addList')}</UiButton>
          <UiButton size="sm" variant="secondary" onclick={() => collectionEditor.set({kind:'category'})}>{$t('collections.addCategory')}</UiButton>
        </div>
      {/if}
      {#if !$catalog.categories.length && !$catalog.lists.length}
        <p>{admin ? $t('collections.start') : $t('collections.noData')}</p>
      {/if}
      {#if $catalog.categories.length}
        <h3>{$t('collections.category')}</h3>
        {#each $catalog.categories as group (group.id)}
          {const editions = $derived($catalog.lists.filter(l => l.categoryId === group.id))}
          {const ids = $derived(new Set(editions.map(l => l.id)))}
          {const cover = $derived($catalog.entries.find(e => ids.has(e.listId) && e.photos.length)?.photos[0])}
          <UiPressableCard className="collection-card" onclick={() => showCollections({categoryId:group.id})}>
            {#if cover}<img src={cover.url + '?size=thumb'} alt="" loading="lazy" />{/if}
            <span class="card-copy">
              <strong>{group.title}</strong>
              <span>{$t('collections.listsCount', {count:editions.length})}</span>
            </span>
          </UiPressableCard>
        {/each}
      {/if}
      {#if $catalog.lists.some(l => !l.categoryId)}
        <h3>{$t('collections.standalone')}</h3>
        {#each $catalog.lists.filter(l => !l.categoryId) as item (item.id)}
          {const entries = $derived($catalog.entries.filter(e => e.listId === item.id))}
          {const cover = $derived(entries.find(e => e.photos.length)?.photos[0])}
          <UiPressableCard className="collection-card" onclick={() => showCollections({listId:item.id})}>
            {#if cover}<img src={cover.url + '?size=thumb'} alt="" loading="lazy" />{/if}
            <span class="card-copy">
              <strong>{listLabel(item)}</strong>
              <span>{!item.published ? $t('collections.draft') + ' · ' : ''}{$t('collections.count', {count:entries.length})}</span>
            </span>
          </UiPressableCard>
        {/each}
      {/if}
    {:else if !list && !category}
      <p role="alert">{$t('collections.missing')}</p>
      <UiButton variant="secondary" onclick={() => showCollections()}>{$t('collections.backToLists')}</UiButton>
    {:else}
      {#key list?.id ?? category?.id}
        <CollectionResults {admin} {category} {list} {onbuilding} />
      {/key}
    {/if}
  </div>
</aside>

<style>
  aside {
    position: fixed; left: .75rem; top: calc(var(--nav-clearance) + .55rem); z-index: 980;
    width: min(25rem, 45vw); max-height: calc(100dvh - var(--nav-clearance) - 2.3rem);
    background: var(--panel-solid); color: var(--fg-strong); border: 1px solid var(--panel-border);
    border-radius: var(--radius-lg); box-shadow: var(--shadow-soft), 0 12px 32px rgb(15 23 42 / 12%);
    overflow: auto; overscroll-behavior: contain; outline: none; overflow-wrap: anywhere;
  }
  .topline { display:flex; align-items:center; gap:.1rem; padding:.46rem .6rem; border-bottom:1px solid var(--panel-border); background:var(--panel-solid); position: sticky; top:0; z-index:2; }
  .collapsed .topline { border:0; }
  .book { width: 2rem; color: var(--accent-ink); display:grid; place-items:center; }
  h2 { font-size: 1rem; font-weight:750; letter-spacing:-.02em; flex:1; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .body:not([hidden]) { display:grid; grid-template-columns:minmax(0,1fr); gap:.68rem; padding: 1rem; }
  .tools {display:flex;flex-wrap:wrap;gap:.45rem;}
  h3 { font-size:.82rem; font-weight:700; color:var(--muted); margin-top:.32rem; }
  .body :global(.collection-card) { display:flex; flex-direction:column; gap:0; padding:0; overflow:hidden; }
  .card-copy { padding:.85rem 1rem; display:grid; gap:.25rem; width:100%; }
  strong { font-size:1.04rem; line-height:1.3; letter-spacing:-.018em; }
  .card-copy span, p, .message { color:var(--muted); line-height:1.45; font-size:.88rem; }
  .message { padding:.55rem 1rem 0; display:block; }
  img { width:100%; height:7.25rem; object-fit:cover; }
  @media(max-width:760px) {
    /* Limit the scroll layer's paint bounds above the WebGL canvas. */
    aside { left:.5rem; right:.5rem; top:auto; bottom:calc(.65rem + env(safe-area-inset-bottom,0px)); width:auto; max-height:50dvh; clip-path:inset(-3rem round var(--radius-lg)); }
    aside.home, aside.editing, aside:has(:global(.picker [aria-expanded=true])) { max-height:calc(100dvh - 5.2rem - env(safe-area-inset-top,0px) - env(safe-area-inset-bottom,0px)); }
    aside.obscured { visibility:hidden; }
    .topline { padding:.22rem .45rem; }
    .body:not([hidden]) { padding:.85rem; }
  }
</style>
