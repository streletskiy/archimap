<script>
  import { BookMarked, Plus } from '@lucide/svelte';
  import { UiButton, UiPressableCard } from '$lib/components/base';
  import { t } from '$lib/i18n/index';
  import { session } from '$lib/stores/auth';
  import { buildingKey, listLabel, resultColor, resultLabel } from '$lib/services/building-lists';
  import {
    catalog, loadCollections, collectionScope, collectionEditor, collectionError, showCollections, hasPublishedBuildingLists
  } from '$lib/stores/building-lists';

  let { building, disabled, onclose } = $props();
  let admin = $derived(Boolean($session.user?.isAdmin));
  let entries = $derived($catalog.entries.filter(e => buildingKey(e) === buildingKey(building)));
  let lists = $derived($catalog.lists.filter(list => !entries.some(entry => entry.listId === list.id)));
  $effect(() => {
    if (!$session.loading && (admin || $hasPublishedBuildingLists !== false)) {
      $session.user;
      void loadCollections();
    }
  });

  function open(entry) {
    onclose();
    showCollections({ listId: entry.listId, entryId: entry.id });
  }

  function add() {
    const list = lists.find(item => item.id === $collectionScope.listId) ?? (lists.length === 1 ? lists[0] : null);
    // Closing the modal synchronously clears the selected building.
    const snapshot = { ...building };
    onclose();
    showCollections(list ? { listId: list.id } : {}, false);
    collectionEditor.set({ kind: 'entry', building: snapshot, listId: list?.id });
  }
</script>

{#if entries.length || (admin && (lists.length || $collectionError))}
  <section class="memberships" aria-label={$t('collections.title')}>
    {#each entries as entry (entry.id)}
      {const list = $derived($catalog.lists.find(l => l.id === entry.listId))}
      {#if list}
        <UiPressableCard disabled={disabled || Boolean($collectionEditor)} onclick={() => open(entry)}>
          <span class="membership">
            <BookMarked size={18} />
            <span>
              <strong>{listLabel(list)}</strong>
              <span class="detail">
                <i style:background={resultColor(entry)}></i>
                {[resultLabel(entry, $t), entry.nomination, !list.published && $t('collections.draft')].filter(Boolean).join(' · ')}
              </span>
            </span>
            {#if entry.photos.length}
              <img src={entry.photos[0].url + '?size=thumb'} alt="" loading="lazy" />
            {/if}
          </span>
        </UiPressableCard>
      {/if}
    {/each}
    {#if admin && lists.length}
      <UiButton variant="secondary" disabled={disabled || Boolean($collectionEditor)} onclick={add}>
        <Plus size={16} /> {$t('collections.addHere')}
      </UiButton>
    {:else if admin && $collectionError}
      <UiButton variant="secondary" onclick={() => loadCollections(true)}>{$t('collections.retry')}</UiButton>
    {/if}
    {#if disabled}<small>{$t('collections.saveFirst')}</small>{/if}
  </section>
{/if}

<style>
  .memberships { display: grid; gap: .45rem; color: var(--muted); font-size: .88rem; }
  .membership { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: .7rem; overflow-wrap: anywhere; color: var(--fg-strong); }
  .detail { display: block; color: var(--muted); font-size: .82rem; }
  i { display: inline-block; width: .68rem; height: .68rem; border-radius: 50%; }
  img { width: 3rem; height: 3rem; border-radius: .5rem; object-fit: cover; }
</style>
