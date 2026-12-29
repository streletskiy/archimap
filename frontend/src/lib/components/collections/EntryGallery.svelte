<script>
  import { ChevronLeft, ChevronRight, Expand, X } from '@lucide/svelte';
  import { UiButton } from '$lib/components/base';
  import { t } from '$lib/i18n/index';

  let { photos, title } = $props();
  let position = $state(0);
  let current = $derived(photos[position] ?? photos[0]);
  let dialog;
  let expanded = $state(false);
  let failed = $state(false);

  function step(delta) {
    failed = false;
    position = (position + photos.length + delta) % photos.length;
  }

  function keydown(event) {
    if (event.key === 'ArrowLeft') step(-1);
    if (event.key === 'ArrowRight') step(1);
  }
</script>

{#snippet navigation()}
  {#if photos.length > 1}
    <div class="navigation">
      <UiButton variant="secondary" size="icon" aria-label={$t('collections.prev')} onclick={() => step(-1)}><ChevronLeft /></UiButton>
      <span>{position + 1} / {photos.length}</span>
      <UiButton variant="secondary" size="icon" aria-label={$t('collections.next')} onclick={() => step(1)}><ChevronRight /></UiButton>
    </div>
  {/if}
{/snippet}

<figure>
  <div class="frame">
    {#if failed}
      <p role="status">{$t('collections.photoError')}</p>
    {:else}
      <UiButton variant="ghost" className="photo-open" aria-label={$t('collections.photo')} onclick={() => { expanded = true; dialog.showModal(); }}>
        {#key current.id}
          <img src={current.url} alt={current.caption || title} onerror={() => failed = true} />
        {/key}
        <span class="enlarge"><Expand size={18} /></span>
      </UiButton>
    {/if}
    {@render navigation()}
  </div>
  {#if current.caption}<figcaption aria-live="polite">{current.caption}</figcaption>{/if}
</figure>

<dialog bind:this={dialog} onclose={() => expanded = false} onkeydown={keydown} aria-label={title}>
  {#if expanded}
    <div class="lightbox">
      <div class="dismiss"><UiButton variant="secondary" size="icon" aria-label={$t('common.close')} onclick={() => dialog.close()}><X /></UiButton></div>
      {#if failed}<p>{$t('collections.photoError')}</p>
      {:else}<img src={current.url} alt={current.caption || title} onerror={() => failed = true} />{/if}
      <p>{current.caption || title}</p>
      {@render navigation()}
    </div>
  {/if}
</dialog>

<style>
  .frame { position: relative; border-radius: var(--radius-md); background: var(--ui-surface-hover); overflow: hidden; }
  .frame :global(.photo-open) { width: 100%; padding: 0; height: auto; display: block; cursor: zoom-in; }
  .frame img { display: block; width: 100%; aspect-ratio: 1.6; object-fit: cover; }
  .frame p { text-align: center; padding: 4rem 1rem; }
  .enlarge, .navigation span { background: #101725d4; color: white; border-radius: .6rem; padding: .5rem; display: flex; }
  .enlarge { position: absolute; top: .6rem; right: .6rem; }
  .navigation { display: flex; align-items: center; justify-content: center; gap: .5rem; position: absolute; bottom: .6rem; inset-inline: .5rem; }
  .navigation span { font-size: .83rem; font-weight: 650; }
  figcaption { margin-top: .45rem; color: var(--muted); font-size: .82rem; }
  dialog { margin: auto; border: 0; max-width: 100%; max-height: 100%; background: transparent; color: white; }
  dialog::backdrop { background: #060910f2; }
  .lightbox { width: 100vw; height: 100dvh; display: grid; align-content: center; justify-items: center; gap: .8rem; padding: 4rem 1rem 5rem; }
  .lightbox img { max-width: 100%; max-height: calc(100dvh - 14rem); object-fit: contain; }
  .lightbox p { max-height: 4rem; overflow-y: auto; text-align: center; }
  .lightbox .navigation { bottom: max(1rem, env(safe-area-inset-bottom)); }
  .dismiss { position: absolute; right: 1rem; top: max(1rem, env(safe-area-inset-top)); }
</style>
