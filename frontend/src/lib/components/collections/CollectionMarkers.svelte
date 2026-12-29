<script>
  import { prefersReducedMotion } from 'svelte/motion';
  import { Star, Trophy, Landmark } from '@lucide/svelte';
  import { UiButton } from '$lib/components/base';
  import { t } from '$lib/i18n/index';
  import { mapReady } from '$lib/stores/map';
  import { collectionFit, collectionGroups, collectionScope, collectionEditor, showEntry } from '$lib/stores/building-lists';
  import { entryTitle, resultColor, resultLabel } from '$lib/services/building-lists';
  import { fitCollection, projectCollection } from '$lib/services/map/collection-markers';

  let { map, styleReady } = $props();
  let pins = $state.raw([]);
  let lastFit = 0;
  let entries = $derived($collectionGroups.map(group => group[0]));
  let selected = $derived($collectionGroups.find(group => group.some(item => item.id === $collectionScope.entryId))?.[0]);
  const mobile = () => window.matchMedia('(max-width: 760px)').matches;

  $effect(() => {
    const current = map;
    const items = entries;
    if (!current) return;
    const project = () => { pins = projectCollection(current, items); };
    project();
    current.on('move', project);
    current.on('resize', project);
    return () => {
      current.off('move', project);
      current.off('resize', project);
    };
  });

  $effect(() => {
    if (!map || !styleReady || !entries.length || lastFit === $collectionFit) return;
    // Camera moves trigger source updates, which require the initial style.
    // Replay once after the map shell has applied any deferred URL camera.
    if ($mapReady) lastFit = $collectionFit;
    fitCollection(map, selected ? [selected] : entries, mobile(), prefersReducedMotion.current);
  });

  function selectPin(items) {
    const [first] = items;
    if (items.length === 1) return showEntry(first);
    // Stacked buildings can share exactly the same coordinates.
    if (map.getZoom() >= map.getMaxZoom() - 0.01 || items.every(e => e.lon === first.lon && e.lat === first.lat)) {
      const index = items.indexOf(selected);
      showEntry(items[(index + 1) % items.length]);
      return;
    }
    map.easeTo({center: [first.lon, first.lat], zoom: Math.min(map.getZoom() + 2, map.getMaxZoom()),
      offset: mobile() ? [0, -window.innerHeight * 0.18] : [190, 0], duration: prefersReducedMotion.current ? 0 : 350});
  }
</script>

<div class="collection-markers">
  {#each pins as pin (pin.items[0].id)}
    {const clustered = $derived(pin.items.length > 1)}
    {const active = $derived(pin.items.includes(selected))}
    {const item = $derived(active ? selected : pin.items[0])}
    {const label = $derived(clustered ? $t('collections.cluster', { count: pin.items.length }) : entryTitle(item) + ' · ' + resultLabel(item, $t))}
    <div class={["pin", {active, clustered}]} style:left={pin.x + 'px'} style:top={pin.y + 'px'} style:--pin-color={resultColor(item)}>
      <UiButton variant="ghost" size="icon" aria-label={label} title={label} disabled={Boolean($collectionEditor)}
        onclick={() => selectPin(pin.items)}>
        {#if clustered}{pin.items.length}
        {:else if item.rank}{item.rank}
        {:else if item.status === 'winner'}<Trophy size={17} />
        {:else if item.status === 'nominee'}<Star size={17} />
        {:else}<Landmark size={17} />{/if}
      </UiButton>
    </div>
  {/each}
</div>

<style>
  .collection-markers { position: fixed; inset: 0; pointer-events: none; overflow: hidden; z-index: 6; }
  .pin { position: absolute; transform: translate(-50%, -97%); pointer-events: auto; }
  .pin::after { content: ''; position:absolute; bottom:-2px; left:calc(50% - 5px); width:10px; height:10px; background:var(--pin-color); transform:rotate(45deg); border: solid white; border-width: 0 2px 2px 0; pointer-events: none; }
  .pin :global(button) { background: var(--pin-color); color: #172235; border: 2px solid white; border-radius: 50%; width: 36px; height: 36px; font-size: .88rem; font-weight: 850; padding: 0; box-shadow:0 2px 7px #12223e59, 0 0 0 1px #19233535; }
  .pin.clustered :global(button) { background: #273448; color: white; width: 40px; height: 40px; }
  .pin.clustered::after { display:none; }
  .pin.active, .pin:hover, .pin:focus-within { z-index: 1; }
  .pin.active :global(button), .pin:hover :global(button), .pin :global(button:focus-visible) { outline: 3px solid #263348; box-shadow: 0 4px 14px #22314973; }
</style>
