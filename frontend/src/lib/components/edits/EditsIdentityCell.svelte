<script>
  import { cn } from '$lib/utils/ui.js';

  let {
    idLabel = 'ID',
    osmType = '',
    osmId = '',
    address = '',
    markerText = '',
    markerTitle = '',
    markerClassName = '',
    showBadgesRow = false,
    className = '',
    badges
  } = $props();

  let normalizedAddress = $derived(String(address || '').trim() || '-');
  let normalizedMarkerText = $derived(String(markerText || '').trim());
  let normalizedOsmType = $derived(String(osmType || '').trim());
  let normalizedOsmId = $derived(String(osmId || '').trim());
</script>

<div
  class={cn(
    'edits-identity-cell min-w-0',
    className
  )}
>
  <div class="edits-identity-cell__main flex min-w-0 flex-col items-start gap-1">
    <span class="order-1 text-xs ui-text-subtle">{idLabel}: {normalizedOsmType}/{normalizedOsmId}</span>
    <p class="font-semibold ui-text-strong [overflow-wrap:anywhere]">{normalizedAddress}</p>
    {#if normalizedMarkerText}
      <span
        class={cn('shrink-0 rounded-md ui-surface-soft px-2 py-1 text-[11px] font-semibold ui-text-muted', markerClassName)}
        title={markerTitle || undefined}
      >
        {normalizedMarkerText}
      </span>
    {/if}
  </div>
  {#if showBadgesRow}
    <div class="edits-identity-cell__badges">
      {@render badges?.()}
    </div>
  {/if}
</div>

<style>
  .edits-identity-cell {
    display: grid;
    gap: 0.25rem;
    min-width: 0;
  }

  .edits-identity-cell__main {
    min-width: 0;
  }

  .edits-identity-cell__badges {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem;
    min-width: 0;
  }

</style>
