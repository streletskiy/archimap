<script>
  import { tick } from 'svelte';
  import { Check, ChevronsUpDown } from '@lucide/svelte';
  import { UiButton, UiInput, UiPressableCard, UiSelect } from '$lib/components/base';
  import { t } from '$lib/i18n/index';
  import { matchesEdition, sortEditions } from '$lib/services/collection-editions';
  import { listLabel } from '$lib/services/building-lists';

  let {
    lists, categoryNames = new Map(), occupied = new Set(), disabled = false,
    value = $bindable(''), all = false, onselect = undefined
  } = $props();
  const id = $props.id();
  let root = $state();
  let search = $state();
  let expanded = $state(false);
  let query = $state('');
  const label = $derived(all ? $t('collections.choose') : $t('collectionEditor.chooseList'));
  const options = $derived(sortEditions(lists).map(list => {
    const category = categoryNames.get(list.categoryId);
    const title = [listLabel(list), category, !list.published && $t('collections.draft')].filter(Boolean).join(' · ');
    return { list, category, label: title, value: list.id, disabled: occupied.has(list.id) };
  }));
  const allLabel = $derived($t('collections.all'));
  const sharedTitle = $derived(all && lists.every(list => list.title === lists[0]?.title));
  const selected = $derived(options.find(item => item.value === value));
  const summary = $derived(selected?.label || (all ? allLabel : label));
  const matches = $derived(query.trim() ? options.filter(item => matchesEdition(item.list, query, item.category)) : options);

  async function toggle(open) {
    expanded = open;
    query = '';
    await tick();
    if (!root) return;
    if (!open) {
      root.querySelector('[aria-expanded]')?.focus({preventScroll:true});
      return;
    }
    if (window.matchMedia('(pointer: fine)').matches) search?.focus();
    const rows = root.querySelector('.rows');
    const active = rows?.querySelector('[aria-pressed=true]');
    if (active) rows.scrollTop = active.offsetTop - (rows.clientHeight - active.offsetHeight) / 2;
    root.scrollIntoView({block:'nearest'});
  }

  function choose(next) {
    if (expanded) void toggle(false);
    if (value === next) return;
    value = next;
    onselect?.(next);
  }

  function keydown(event) {
    if (!expanded || event.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      void toggle(false);
    } else if (event.key === 'Enter' && event.target instanceof HTMLInputElement) {
      event.preventDefault();
      const first = matches.find(item => !item.disabled);
      if (first) choose(first.value);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const buttons = [...root.querySelectorAll('.rows button:enabled')];
      const index = buttons.indexOf(event.target);
      if (event.key === 'ArrowDown') buttons[Math.min(index + 1, buttons.length - 1)]?.focus();
      else if (index > 0) buttons[index - 1].focus();
      else search?.focus();
    }
  }
</script>

{#if lists.length < 8}
  <UiSelect {value} {disabled} placeholder={label} aria-label={label}
    items={all ? [{value:'all',label:allLabel}, ...options] : options}
    contentClassName="ui-floating-layer-building-modal max-w-[90vw] [overflow-wrap:anywhere]"
    onchange={event => choose(event.detail.value)} />
{:else}
  <div class="picker" bind:this={root} role="group" aria-label={label}>
    <UiButton variant="secondary" className="picker-trigger" {disabled} aria-expanded={expanded}
      aria-controls={expanded ? id : undefined} aria-label={label + ' · ' + summary} title={summary}
      onkeydown={keydown} onclick={() => toggle(!expanded)}>
      <span class="summary">{#if selected && (selected.list.edition || selected.list.period)}
        <strong>{[selected.list.edition,selected.list.period].filter(Boolean).join(' · ')}</strong>
        {#if !all}<span>{[selected.list.title, selected.category].filter(Boolean).join(' · ')}</span>{/if}
      {:else}{summary}{/if}</span>
      <span class="count">{lists.length}</span><ChevronsUpDown size={16} />
    </UiButton>
    {#if expanded && !disabled}
      <div {id} class="archive">
        <UiInput bind:this={search} bind:value={query} onkeydown={keydown} aria-label={$t('collections.searchEditions')}
          placeholder={$t('collections.searchEditions')} oninput={() => { root.querySelector('.rows').scrollTop = 0; }} />
        {#if all}
          <UiPressableCard selected={!selected} aria-pressed={!selected} onkeydown={keydown} onclick={() => choose('all')}>
            <strong>{allLabel}</strong>{#if !selected}<Check size={16} />{/if}
          </UiPressableCard>
        {/if}
        <div class="rows">
          {#each matches as item (item.value)}
            {const current = $derived(value === item.value)}
            {const period = $derived([item.list.edition, item.list.period].filter(Boolean).join(' · '))}
            <UiPressableCard selected={current} disabled={item.disabled} aria-pressed={current}
              onkeydown={keydown} onclick={() => choose(item.value)}>
              <span class="details">
                <strong>{period || item.list.title}</strong>
                {#if (period && !sharedTitle) || item.category}<span>{[period && item.list.title, item.category].filter(Boolean).join(' · ')}</span>{/if}
                {#if !item.list.published}<span>{$t('collections.draft')}</span>{/if}
                {#if item.disabled}<span>{$t('collectionEditor.alreadyAdded')}</span>{/if}
              </span>
              {#if current}<Check size={16} />{/if}
            </UiPressableCard>
          {:else}
            <p role="status">{$t('collections.noMatches')}</p>
          {/each}
        </div>
      </div>
    {/if}
  </div>
{/if}

<style>
  .picker { display:grid; grid-template-columns:minmax(0,1fr); gap:.4rem; min-width:0; scroll-margin-block:3.4rem .8rem; }
  .picker :global(.picker-trigger) { width:100%; min-height:2.6rem; height:auto; text-align:left; padding-inline:.8rem; }
  .summary { flex:1; min-width:0; display:grid; overflow:hidden; }
  .summary strong, .summary span { overflow:hidden; text-overflow:ellipsis; }
  .count { background:var(--accent-soft); color:var(--accent-ink); padding:.08rem .46rem; border-radius:1rem; font-size:.8rem; }
  .archive { display:grid; grid-template-columns:minmax(0,1fr); padding:.45rem; gap:.3rem; border:1px solid var(--panel-border); border-radius:.85rem; }
  .rows { position:relative; overflow:auto; max-height:min(32dvh,18rem); overscroll-behavior:contain; }
  .archive :global(button) { display:flex; align-items:center; justify-content:space-between; text-align:left; width:100%; gap:.6rem; padding:.62rem; border:0; box-shadow:none; }
  .archive :global(button[aria-pressed=true]) { background:var(--accent-soft); color:var(--accent-ink); }
  .archive :global(button:focus-visible) { outline:2px solid var(--accent-ink); outline-offset:-2px; }
  .archive :global(svg) { flex-shrink:0; }
  .details { display:grid; gap:.12rem; overflow-wrap:anywhere; }
  .details span, .summary span, p { font-size:.8rem; color:var(--muted); line-height:1.35; }
  p { padding:.65rem; }
  strong { font-size:.91rem; font-weight:690; }
</style>
