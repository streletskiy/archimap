<script>
  import { ChevronRight, MapPinPlus, Pencil, Plus } from '@lucide/svelte';
  import { UiButton, UiPressableCard, UiInput } from '$lib/components/base';
  import EditionPicker from './EditionPicker.svelte';
  import { t } from '$lib/i18n/index';
  import { buildingKey, entryTitle, hasPosition, listLabel, resultColor, resultKey, resultLabel } from '$lib/services/building-lists';
  import {
    catalog, collectionGroups, collectionEditor, collectionScope, scopedEntries, showCollections, showEntry,
    collectionsCollapsed, collectionPicking
  } from '$lib/stores/building-lists';
  import EntryGallery from './EntryGallery.svelte';

  let { admin, category, list, onbuilding } = $props();
  let query = $state('');
  let limit = $state(35);
  let expanded = $state(false);
  let editions = $derived(category ? $catalog.lists.filter(l => l.categoryId === category.id) : []);
  let active = $derived($scopedEntries.find(e => e.id === $collectionScope.entryId));
  let activeList = $derived(active && $catalog.lists.find(l => l.id === active.listId));
  let related = $derived(active ? $catalog.entries.filter(e => e.id !== active.id && buildingKey(e) === buildingKey(active)) : []);
  let description = $derived((list || category).description);
  let results = $derived([...new Map($scopedEntries.map(e => [resultKey(e), e])).values()]);
  let unmapped = $derived($collectionGroups.filter(([e]) => !hasPosition(e)).length);
  let matches = $derived.by(() => {
    const term = query.toLowerCase().trim();
    if (!term) return $collectionGroups;
    return $collectionGroups.filter(group => group.some(e =>
      [e.title, e.buildingName, e.nomination, buildingKey(e)].join(' ').toLowerCase().includes(term)));
  });

  function selectResult(result) {
    query = '';
    limit = 35;
    showCollections({...$collectionScope, result, entryId:''});
  }
</script>

{#snippet badge(item)}
  <span class="rank"><i style:background={resultColor(item)}></i>{resultLabel(item,$t)}</span>
{/snippet}

{#if active}
  <div class="context">{listLabel(activeList)}{!activeList.published ? ' · ' + $t('collections.draft') : ''}</div>
  <div class="heading">
    <h3>{entryTitle(active)}</h3>
    {#if admin}
      <UiButton variant="secondary" size="icon" aria-label={$t('collections.editEntry')} title={$t('collections.editEntry')} onclick={() => collectionEditor.set({kind:'entry',item:active})}><Pencil size={17} /></UiButton>
    {/if}
  </div>
  <div class="meta">
    {@render badge(active)}
    {#if active.rank && active.status !== 'participant'}
      <span>{active.status === 'winner' ? $t('collections.winner') : $t('collections.nominee')}</span>
    {/if}
    {#if active.nomination}<span>{active.nomination}</span>{/if}
  </div>
  {#if active.photos.length}
    {#key active.id}<EntryGallery photos={active.photos} title={entryTitle(active)} />{/key}
  {/if}
  {#if active.description}<p class="description">{active.description}</p>{/if}
  {#if active.available}
    {#if !hasPosition(active)}<p>{$t('collections.noLocation')}</p>{/if}
    <UiButton variant="secondary" onclick={() => onbuilding(active)}>{$t('collections.viewBuilding')}<ChevronRight size={17} /></UiButton>
  {:else}
    <p>{$t('collections.unavailable')}</p>
  {/if}
  {#if related.length}
    <h4>{$t('collections.other')}</h4>
    {#each related as item (item.id)}
      {const other = $derived($catalog.lists.find(l => l.id === item.listId))}
      {#if other}
        <UiPressableCard onclick={() => showCollections({listId:item.listId, entryId:item.id})}>
          <span class="copy">
            <strong>{listLabel(other)}{other.published ? '' : ' · ' + $t('collections.draft')}</strong>
            <span class="meta">{@render badge(item)} {item.nomination}</span>
          </span>
        </UiPressableCard>
      {/if}
    {/each}
  {/if}
{:else}
  {#if list && category}<div class="context">{category.title}</div>{/if}
  <div class="heading">
    <h3>{list?.title ?? category.title}</h3>
    {#if admin}
      {const edit = $derived(list ? $t('collections.editList') : $t('collections.editCategory'))}
      <UiButton variant="secondary" size="icon" aria-label={edit} title={edit}
        onclick={() => collectionEditor.set(list ? {kind:'list',item:list} : {kind:'category',item:category})}><Pencil size={17} /></UiButton>
    {/if}
  </div>
  {#if list && !list.published}<span class="draft">{$t('collections.draft')} · {$t('collections.draftHint')}</span>{/if}
  {#if description}
    <p class="description">{expanded || description.length <= 195 ? description : description.slice(0,195) + '…'}
      {#if description.length > 195}
        <UiButton size="xs" variant="link" onclick={() => expanded = !expanded}>{expanded ? $t('collections.readLess') : $t('collections.readMore')}</UiButton>
      {/if}
    </p>
  {/if}
  {#if category && editions.length}
    <div class="edition">
      <EditionPicker all lists={editions} value={list?.id ?? 'all'}
        onselect={id => showCollections(id === 'all' ? {categoryId:category.id} : {listId:id})} />
    </div>
  {:else if list && (list.edition || list.period)}
    <div class="context">{[list.edition,list.period].filter(Boolean).join(' · ')}</div>
  {/if}
  {#if admin}
    {#if list}
      <UiButton size="sm" onclick={() => { collectionPicking.set(!$collectionPicking); if ($collectionPicking && window.innerWidth <= 760) collectionsCollapsed.set(true); }}>
        <MapPinPlus size={17} /> {$collectionPicking ? $t('common.cancel') : $t('collections.addBuilding')}
      </UiButton>
      {#if $collectionPicking || !$scopedEntries.length}<p role="status">{$t('collections.addHint')}</p>{/if}
    {:else}
      <UiButton size="sm" onclick={() => collectionEditor.set({kind:'list',categoryId:category.id})}><Plus size={17} /> {$t('collections.newEdition')}</UiButton>
    {/if}
  {/if}
  {#if !$scopedEntries.length}
    <p>{!list && !editions.length ? $t('collections.emptyCategory') : $t('collections.empty')}</p>
  {:else}
    {#if results.length > 1 || $collectionScope.result}
      <div role="group" aria-label={$t('collections.filter')} class="legend">
        <UiButton variant="secondary" size="sm" aria-pressed={!$collectionScope.result} onclick={() => selectResult('')}>{$t('collections.allResults')}</UiButton>
        {#each results as item (resultKey(item))}
          {const key = $derived(resultKey(item))}
          <UiButton size="sm" variant="secondary" aria-pressed={$collectionScope.result === key}
            onclick={() => selectResult($collectionScope.result === key ? '' : key)}>
            {@render badge(item)}
          </UiButton>
        {/each}
      </div>
    {/if}
    {#if $collectionScope.entryId || !$collectionGroups.length}<p role="alert">{$t('collections.missingResult')}</p>{/if}
    {#if !$collectionScope.result && $scopedEntries.length > $collectionGroups.length}
      <p class="note">{$t('collections.best')}</p>
    {/if}
    {#if unmapped}<p class="note">{$t('collections.unmapped', {count:unmapped})}</p>{/if}
    {#if $collectionGroups.length > 10}
      <UiInput type="search" bind:value={query} aria-label={$t('collections.search')} placeholder={$t('collections.search')} />
    {/if}
    <h4>{$t('collections.count', {count:matches.length})}</h4>
    {#if query && !matches.length}<p>{$t('collections.noMatches')}</p>{/if}
    <div class="entries">
      {#each matches.slice(0, limit) as group (group[0].id)}
        {const entry = $derived(group[0])}
        {const edition = $derived($catalog.lists.find(l => l.id === entry.listId))}
        <UiPressableCard className="entry" onclick={() => showEntry(entry)}>
          {#if entry.photos.length}
            <img src={entry.photos[0].url + '?size=thumb'} loading="lazy" alt="" />
          {:else}
            <span class="placeholder" style:--tone={resultColor(entry)}>{entry.rank || '•'}</span>
          {/if}
          <span class="copy">
            <strong>{entryTitle(entry)}</strong>
            <span class="meta">{@render badge(entry)}{#if entry.nomination}<span>{entry.nomination}</span>{/if}</span>
            {#if !list && edition}
              <span class="sub">{[edition.edition || edition.title, edition.period, !edition.published && $t('collections.draft'), group.length>1 && $t('collections.appearances',{count:group.length})].filter(Boolean).join(' · ')}</span>
            {/if}
            {#if !hasPosition(entry)}<span class="sub">{$t('collections.noLocation')}</span>{/if}
          </span>
          <ChevronRight size={17} />
        </UiPressableCard>
      {/each}
    </div>
    {#if matches.length > limit}
      <UiButton variant="secondary" onclick={() => limit += 35}>{$t('collections.more',{count: Math.min(35, matches.length-limit)})}</UiButton>
    {/if}
  {/if}
{/if}

<style>
  .heading { display:flex; gap:.6rem; align-items:flex-start; justify-content:space-between; }
  h3 { font-size:1.32rem; font-weight:780; letter-spacing:-.03em; line-height:1.18; }
  h4, .context { color:var(--muted-strong); font-size:.84rem; font-weight:680; }
  h4 { border-top: 1px solid var(--panel-border); padding-top: .8rem; }
  .context { color:var(--muted); line-height:1.35; }
  .draft { background:var(--accent-soft); color:var(--accent-ink); padding:.48rem .7rem; border-radius:.6rem; font-size:.85rem; }
  p { color:var(--muted); font-size:.9rem; line-height:1.5; margin:0; }
  .description { white-space: pre-wrap; color: var(--muted-strong); }
  .edition { min-width:0; }
  .edition :global(button) { width:100%; }
  .legend, .meta { display:flex; flex-wrap:wrap; align-items:center; gap:.38rem .48rem; }
  .legend { max-height: 9.5rem; overflow:auto; padding:2px; margin:-2px; }
  .legend :global(button) { border-radius:1.25rem; padding:.4rem .67rem; font-size:.82rem; min-height:2.12rem; }
  .legend :global(button[aria-pressed=true]) { background: var(--fg-strong); color: var(--panel-solid); border-color:var(--fg-strong); }
  .meta, .sub { font-size:.8rem; color:var(--muted); line-height:1.4; }
  .meta { row-gap:.18rem; }
  .rank { display:inline-flex; align-items:center; gap:.38rem; font-weight:650; }
  .rank i { width:.68rem; height:.68rem; border-radius:50%; box-shadow:inset 0 0 0 1px #17223520; }
  .note { font-size:.82rem; }
  .entries { display:grid; gap:.5rem; grid-template-columns:minmax(0,1fr); }
  .entries :global(.entry) { display:grid; grid-template-columns:auto minmax(0,1fr) auto; align-items:center; gap:.72rem; padding:.58rem; box-shadow:none; }
  .entries :global(svg) { color:var(--muted); }
  img, .placeholder { display:grid; place-items:center; width:4.15rem; height:4.15rem; border-radius:.55rem; object-fit:cover; }
  .placeholder { background: color-mix(in srgb,var(--tone) 28%,var(--panel-solid)); color:var(--fg-strong); font-weight:800; font-size:1.4rem; }
  .copy { display:grid; gap:.22rem; min-width:0; }
  strong { font-size:.94rem; line-height:1.27; color:var(--fg-strong); font-weight:700; letter-spacing:-.01em; }
</style>
