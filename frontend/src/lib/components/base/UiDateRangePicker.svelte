<script>
  import { onMount } from 'svelte';
  import CalendarRangeIcon from '@lucide/svelte/icons/calendar-range';
  import { RangeCalendar } from '$lib/components/ui/range-calendar';
  import { cn } from '$lib/utils/ui.js';
  import { formatUiDateRangeLabel, resolveUiLocaleTag } from '$lib/utils/edit-ui';
  import UiButton from './UiButton.svelte';

  let {
    value = $bindable(undefined),
    placeholder = '',
    calendarLabel = '',
    clearLabel = '',
    className = '',
    triggerClassName = '',
    panelClassName = '',
    locale = 'en',
    disabled = false,
    numberOfMonths = 1,
    onchange = undefined
  } = $props();

  let open = $state(false);
  let rootEl = $state(null);

  let localeTag = $derived(resolveUiLocaleTag(locale));
  let weekStartsOn = $derived(localeTag.startsWith('ru') ? 1 : 0);
  let displayLabel = $derived(formatUiDateRangeLabel(value, localeTag) || placeholder);

  function emitChange(nextValue) {
    const normalizedValue = nextValue?.start ? nextValue : undefined;
    const detail = { value: normalizedValue };
    onchange?.({ detail });
  }

  function handleValueChange(nextValue) {
    value = nextValue?.start ? nextValue : undefined;
    emitChange(value);
    if (value?.start && value?.end) {
      open = false;
    }
  }

  function clearValue() {
    value = undefined;
    emitChange(undefined);
  }

  function togglePanel() {
    if (disabled) return;
    open = !open;
  }

  function handleDocumentPointerDown(event) {
    if (!open || !rootEl) return;
    if (event.target instanceof Node && rootEl.contains(event.target)) return;
    open = false;
  }

  function handleDocumentKeydown(event) {
    if (event.key === 'Escape') {
      open = false;
    }
  }

  onMount(() => {
    document.addEventListener('pointerdown', handleDocumentPointerDown, true);
    document.addEventListener('keydown', handleDocumentKeydown);
    return () => {
      document.removeEventListener('pointerdown', handleDocumentPointerDown, true);
      document.removeEventListener('keydown', handleDocumentKeydown);
    };
  });
</script>

<div class={cn('relative', className)} bind:this={rootEl}>
  <button
    type="button"
    class={cn('ui-date-trigger', triggerClassName)}
    aria-expanded={open}
    aria-haspopup="dialog"
    {disabled}
    onclick={togglePanel}
  >
    <span class={cn('truncate', value?.start ? 'ui-text-body' : 'ui-text-muted')}>{displayLabel}</span>
    <CalendarRangeIcon class="size-4 shrink-0 opacity-70" />
  </button>

  {#if open}
    <div
      class={cn(
        'ui-date-panel ui-date-panel-dropdown ui-floating-layer-date-panel',
        panelClassName
      )}
    >
      <div class="mb-3 flex items-center justify-between gap-3">
        <p class="text-xs font-semibold uppercase tracking-[0.12em] ui-text-muted">
          {calendarLabel || placeholder}
        </p>
        {#if value?.start}
          <UiButton type="button" variant="secondary" size="xs" onclick={clearValue}>
            {clearLabel}
          </UiButton>
        {/if}
      </div>

      <RangeCalendar
        {value}
        onValueChange={handleValueChange}
        {numberOfMonths}
        {weekStartsOn}
        locale={localeTag}
        calendarLabel={calendarLabel || placeholder}
        weekdayFormat="short"
        fixedWeeks
        class="rounded-[0.95rem] border p-2 shadow-none [border-color:var(--panel-border)] [background:var(--panel-solid)]"
      />
    </div>
  {/if}
</div>
